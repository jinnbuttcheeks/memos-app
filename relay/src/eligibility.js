/** States Memos returns for a user who can still sign in. An omitted state is treated as active. */
const ACTIVE_STATES = new Set(["", "NORMAL", "STATE_NORMAL", "ACTIVE", "STATE_UNSPECIFIED"])

export function isActiveState(state) {
  return ACTIVE_STATES.has(String(state ?? "").trim().toUpperCase())
}

export function registrationFresh(updatedAt, now, ttlMs) {
  const stamp = Date.parse(String(updatedAt || ""))
  if (!Number.isFinite(stamp)) return false
  return now - stamp <= ttlMs
}

/**
 * Decide who may receive this memo right now.
 * Stale registrations are deleted. Archived and missing users are deleted.
 * A failed lookup is not treated as permission to send.
 */
export async function selectRecipients(ctx, devices, visibility) {
  const now = ctx.now()
  const fresh = []
  for (const device of devices) {
    if (!registrationFresh(device.updatedAt, now, ctx.registrationTtlMs)) {
      ctx.store.pruneToken(device.fcmToken)
      console.log(JSON.stringify({ event: "prune", reason: "stale", username: device.username }))
      continue
    }
    fresh.push(device)
  }
  if (!ctx.pollToken) {
    if (visibility === "PROTECTED") {
      return { devices: [], retryable: false, skipped: "no-poll-token" }
    }
    return { devices: fresh, retryable: false, skipped: null }
  }

  const names = [...new Set(fresh.map((device) => device.userName))]
  const allowed = new Set()
  let unverified = false
  for (const name of names) {
    const verdict = await userVerdict(ctx, name, now)
    if (verdict === "allow") {
      allowed.add(name)
      continue
    }
    if (verdict === "deny") {
      ctx.store.pruneUser(name)
      ctx.eligibilityCache.delete(name)
      const username = fresh.find((device) => device.userName === name)?.username
      console.log(JSON.stringify({ event: "prune", reason: "ineligible", username: username || name }))
      continue
    }
    unverified = true
  }
  return {
    devices: fresh.filter((device) => allowed.has(device.userName)),
    retryable: unverified,
    skipped: null,
  }
}

async function userVerdict(ctx, name, now) {
  const cached = ctx.eligibilityCache.get(name)
  if (cached && now - cached.checkedAt < ctx.eligibilityTtlMs) return cached.eligible ? "allow" : "deny"
  let user
  try {
    user = await ctx.memos.getUser(ctx.pollToken, name)
  } catch {
    return "unverified"
  }
  const eligible = Boolean(user?.found) && isActiveState(user.state)
  ctx.eligibilityCache.set(name, { eligible, checkedAt: now })
  return eligible ? "allow" : "deny"
}
