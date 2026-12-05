import { audience, isNewer, isShareable, newestMemo, notificationFor, timeOf } from "./audience.js"
import { selectRecipients } from "./eligibility.js"

async function authorLabel(ctx, creator) {
  const known = ctx.store.profile(creator)
  if (known?.displayName) return known.displayName
  if (known?.username) return known.username
  if (!ctx.pollToken) return ""
  try {
    const users = await ctx.memos.batchGet(ctx.pollToken, [creator])
    const user = users[0]
    if (!user) return ""
    ctx.store.upsertProfile(user)
    return user.displayName || user.username || ""
  } catch {
    return ""
  }
}

/**
 * Send one shareable memo to every registered device except the author.
 * Returns without a payload when the memo must stay quiet.
 */
export async function deliver(ctx, memo) {
  if (!memo?.name || !isShareable(memo.visibility)) {
    return { sent: 0, retryable: false, dropped: true }
  }
  if (ctx.store.wasHandled(memo.name)) return { sent: 0, retryable: false, dropped: false }
  const push = notificationFor(memo, await authorLabel(ctx, memo.creator))
  if (!push) return { sent: 0, retryable: false, dropped: true }
  const gated = await selectRecipients(ctx, audience(ctx.store.listDevices(), memo), memo.visibility)
  if (gated.skipped === "no-poll-token") {
    console.log(JSON.stringify({ event: "protected-skipped", memo: memo.name, reason: "no-poll-token" }))
    ctx.store.markHandled(memo.name)
    return { sent: 0, retryable: false, dropped: true }
  }
  const devices = gated.devices
  if (!ctx.fcm) {
    console.log(JSON.stringify({ event: "deliver-paused", memo: memo.name, visibility: memo.visibility, recipients: devices.length }))
    return { sent: 0, retryable: devices.length > 0 || gated.retryable, dropped: false }
  }
  let retryable = gated.retryable
  let sent = 0
  for (const device of devices) {
    if (ctx.store.wasDelivered(memo.name, device.fcmToken)) continue
    let result
    try {
      result = await ctx.fcm.send(device.fcmToken, push)
    } catch {
      retryable = true
      continue
    }
    if (result.unregistered) {
      ctx.store.pruneToken(device.fcmToken)
      continue
    }
    if (result.retryable) {
      retryable = true
      continue
    }
    ctx.store.markDelivered(memo.name, device.fcmToken)
    if (result.ok) sent += 1
  }
  if (!retryable) ctx.store.markHandled(memo.name)
  console.log(
    JSON.stringify({
      event: "deliver",
      memo: memo.name,
      visibility: memo.visibility,
      recipients: devices.length,
      sent,
      retryable,
    }),
  )
  return { sent, retryable, dropped: false }
}

export async function pollOnce(ctx) {
  if (ctx.pollToken) await selectRecipients(ctx, ctx.store.listDevices(), "PROTECTED")
  if (!ctx.pollToken) return { skipped: true }
  const cursor = ctx.store.getCursor()
  const memos = []
  let pageToken = ""
  for (let page = 0; page < 4; page += 1) {
    const result = await ctx.memos.listShareable(ctx.pollToken, pageToken)
    memos.push(...result.memos)
    if (!cursor || !result.nextPageToken) break
    const oldest = result.memos.reduce((low, memo) => {
      if (!low) return memo
      return timeOf(memo.createTime) < timeOf(low.createTime) ? memo : low
    }, null)
    if (!oldest || !isNewer(oldest, cursor)) break
    pageToken = result.nextPageToken
  }
  const shareable = memos.filter((memo) => isShareable(memo.visibility) && memo.name)
  if (!cursor) {
    const newest = newestMemo(shareable)
    if (newest) ctx.store.setCursor(newest)
    console.log(JSON.stringify({ event: "poll-seed", count: shareable.length }))
    return { seeded: true, count: shareable.length }
  }
  const fresh = shareable.filter((memo) => isNewer(memo, cursor) && !ctx.store.wasHandled(memo.name))
  fresh.sort((a, b) => timeOf(a.createTime) - timeOf(b.createTime))
  let retryable = false
  for (const memo of fresh) {
    const result = await deliver(ctx, memo)
    if (result.retryable) retryable = true
  }
  if (!retryable) {
    const newest = newestMemo(shareable)
    if (newest && isNewer(newest, cursor)) ctx.store.setCursor(newest)
  }
  return { seeded: false, fresh: fresh.length, retryable }
}
