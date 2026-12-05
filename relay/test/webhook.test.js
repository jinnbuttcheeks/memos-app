import assert from "node:assert/strict"
import crypto from "node:crypto"
import test from "node:test"
import { parseCreatedMemo, signingKey, verifyWebhook } from "../src/webhook.js"

function sign(raw, secret, id = "msg_1", timestamp = "1700000000") {
  const mac = crypto.createHmac("sha256", signingKey(secret)).update(`${id}.${timestamp}.`).update(raw).digest("base64")
  return { id, timestamp, signature: `v1,${mac}` }
}

test("accepts a Memos standard-webhooks signature", () => {
  const raw = Buffer.from('{"activityType":"memos.memo.created"}')
  const secret = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`
  const signed = sign(raw, secret)
  const result = verifyWebhook(
    raw,
    { "webhook-id": signed.id, "webhook-timestamp": signed.timestamp, "webhook-signature": signed.signature },
    secret,
    () => 1700000000,
  )
  assert.equal(result.ok, true)
})

test("rejects a missing or stale signature", () => {
  const raw = Buffer.from("{}")
  assert.equal(verifyWebhook(raw, {}, "plain-secret", () => 1700000000).ok, false)
  const signed = sign(raw, "plain-secret", "msg_2", "100")
  assert.equal(
    verifyWebhook(
      raw,
      { "webhook-id": signed.id, "webhook-timestamp": signed.timestamp, "webhook-signature": signed.signature },
      "plain-secret",
      () => 1700000000,
    ).reason,
    "stale",
  )
})

test("created-memo parsing drops private text immediately", () => {
  const secret = "private-body-should-vanish"
  const parsed = parseCreatedMemo({
    activityType: "memos.memo.created",
    creator: "users/1",
    memo: { name: "memos/p", creator: "users/1", visibility: "PRIVATE", content: secret },
  })
  assert.equal(parsed.visibility, "PRIVATE")
  assert.equal(parsed.content, "")
  assert.equal(JSON.stringify(parsed).includes(secret), false)
  assert.equal(parseCreatedMemo({ activityType: "memos.memo.updated", memo: { name: "memos/1" } }), null)
})
