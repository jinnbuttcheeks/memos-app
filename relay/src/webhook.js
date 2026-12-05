import crypto from "node:crypto"
import { isCommentMemo, normalizeMemo } from "./audience.js"

export function signingKey(secret) {
  const value = String(secret || "")
  if (value.startsWith("whsec_")) return Buffer.from(value.slice("whsec_".length), "base64")
  return Buffer.from(value, "utf8")
}

function header(headers, name) {
  const value = headers[name] ?? headers[name.toLowerCase()]
  if (Array.isArray(value)) return String(value[0] || "")
  return value == null ? "" : String(value)
}

/**
 * Standard Webhooks signature, which is what Memos sends when a webhook has a signing secret.
 * signed content is `${id}.${timestamp}.${rawBody}`.
 */
export function verifyWebhook(rawBody, headers, secret, nowSeconds = () => Math.floor(Date.now() / 1000)) {
  if (!secret) return { ok: false, reason: "unconfigured" }
  const id = header(headers, "webhook-id")
  const timestamp = header(headers, "webhook-timestamp")
  const signature = header(headers, "webhook-signature")
  if (!id || !timestamp || !signature) return { ok: false, reason: "missing" }
  const ts = Number(timestamp)
  const now = nowSeconds()
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 5 * 60) return { ok: false, reason: "stale" }
  const key = signingKey(secret)
  if (key.length === 0) return { ok: false, reason: "unconfigured" }
  const mac = crypto.createHmac("sha256", key).update(`${id}.${timestamp}.`).update(rawBody).digest("base64")
  const expected = Buffer.from(`v1,${mac}`)
  const candidates = signature
    .split(" ")
    .map((part) => part.trim())
    .filter(Boolean)
  const match = candidates.some((candidate) => {
    const got = Buffer.from(candidate)
    if (got.length !== expected.length) return false
    return crypto.timingSafeEqual(got, expected)
  })
  if (!match) return { ok: false, reason: "signature" }
  return { ok: true, id }
}

/** Only brand-new memos. Updates, deletes, and comments are ignored. Content is kept only when shareable. */
export function parseCreatedMemo(payload) {
  const activity = String(payload?.activityType || "")
  if (activity !== "memos.memo.created") return null
  const memo = payload?.memo
  if (!memo || typeof memo !== "object" || isCommentMemo(memo)) return null
  const normalized = normalizeMemo(memo)
  if (!normalized.creator) normalized.creator = String(payload.creator || "")
  if (!normalized.name) return null
  return normalized
}
