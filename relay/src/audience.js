import { previewText } from "./preview.js"

const SHAREABLE = new Set(["PUBLIC", "PROTECTED"])

function normalizeVisibility(value) {
  const raw = String(value ?? "")
    .trim()
    .toUpperCase()
  if (raw === "VISIBILITY_PUBLIC") return "PUBLIC"
  if (raw === "VISIBILITY_PROTECTED") return "PROTECTED"
  if (raw === "VISIBILITY_PRIVATE") return "PRIVATE"
  if (raw === "VISIBILITY_SPACE") return "SPACE"
  return raw
}

/** PUBLIC and PROTECTED are visible to every signed-in user. PRIVATE and SPACE are not. */
export function isShareable(visibility) {
  return SHAREABLE.has(normalizeVisibility(visibility))
}

/** A comment memo is linked to a parent. Those are not new posts. */
export function isCommentMemo(raw) {
  if (!raw || typeof raw !== "object") return false
  if (String(raw.parent || "").startsWith("memos/")) return true
  const name = String(raw.name || "")
  if (!name.startsWith("memos/")) return false
  const relations = Array.isArray(raw.relations) ? raw.relations : []
  return relations.some((relation) => {
    if (String(relation?.type || "").trim().toUpperCase() !== "COMMENT") return false
    return String(relation?.memo?.name || "") === name
  })
}

export function normalizeMemo(raw) {
  const visibility = normalizeVisibility(raw?.visibility)
  const shareable = isShareable(visibility)
  return {
    name: String(raw?.name || ""),
    creator: String(raw?.creator || raw?.creatorName || ""),
    visibility,
    createTime: String(raw?.createTime || raw?.create_time || ""),
    content: shareable ? String(raw?.content || "") : "",
  }
}

/**
 * Registered devices that may hear about this memo.
 * The author is excluded. Non-shareable memos match nobody.
 */
export function audience(devices, memo) {
  if (!memo || !isShareable(memo.visibility)) return []
  const author = String(memo.creator || "")
  return devices.filter((device) => device.userName && device.userName !== author && device.fcmToken)
}

export function notificationFor(memo, authorLabel) {
  if (!memo || !isShareable(memo.visibility)) return null
  const title = String(authorLabel || "").trim() || "New memo"
  const body = previewText(memo.content)
  const visibility = normalizeVisibility(memo.visibility)
  return {
    title,
    body,
    data: {
      title,
      body,
      memo: String(memo.name || ""),
      creator: String(memo.creator || ""),
      visibility,
    },
  }
}

export function timeOf(value) {
  const parsed = Date.parse(String(value || ""))
  return Number.isFinite(parsed) ? parsed : 0
}

export function isNewer(memo, cursor) {
  if (!cursor) return true
  const memoTime = timeOf(memo?.createTime)
  const cursorTime = timeOf(cursor.createTime)
  if (memoTime > cursorTime) return true
  if (memoTime < cursorTime) return false
  return Boolean(memo?.name) && memo.name !== cursor.name
}

export function newestMemo(memos) {
  let best = null
  for (const memo of memos) {
    if (!memo?.name || !memo.createTime) continue
    if (!best || isNewer(memo, best)) best = { createTime: memo.createTime, name: memo.name }
  }
  return best
}
