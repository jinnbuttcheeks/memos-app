import assert from "node:assert/strict"
import crypto from "node:crypto"
import test from "node:test"
import { classifyFcmResult, createFcm } from "../src/fcm.js"

test("classifies dead tokens separately from retryable failures", () => {
  assert.equal(classifyFcmResult(404, { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }).unregistered, true)
  assert.equal(
    classifyFcmResult(400, { error: { status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" } })
      .unregistered,
    true,
  )
  assert.equal(classifyFcmResult(400, { error: { status: "INVALID_ARGUMENT", message: "Invalid JSON payload" } }).unregistered, false)
  assert.equal(classifyFcmResult(503, { error: { status: "UNAVAILABLE" } }).retryable, true)
  assert.equal(classifyFcmResult(200, { name: "projects/your-firebase-project/messages/1" }).ok, true)
})

test("signs a service-account JWT for the FCM v1 scope", async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
  const pem = privateKey.export({ type: "pkcs8", format: "pem" })
  let assertion = ""
  const fetchImpl = async (url, options) => {
    if (String(url).includes("oauth2.googleapis.com")) {
      assertion = new URLSearchParams(options.body).get("assertion") || ""
      return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }) }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ name: "projects/your-firebase-project/messages/1" }) }
  }
  const fcm = createFcm({
    projectId: "your-firebase-project",
    serviceAccount: { client_email: "push@your-firebase-project.iam.gserviceaccount.com", private_key: pem },
    fetchImpl,
    now: () => 1_700_000_000_000,
  })
  const result = await fcm.send("device-token", {
    data: { title: "Ada", body: "Hello", memo: "memos/1", creator: "users/1", visibility: "PUBLIC" },
  })
  assert.equal(result.ok, true)
  const [header, claim, signature] = assertion.split(".")
  const payload = JSON.parse(Buffer.from(claim, "base64url").toString("utf8"))
  assert.equal(payload.iss, "push@your-firebase-project.iam.gserviceaccount.com")
  assert.equal(payload.scope, "https://www.googleapis.com/auth/firebase.messaging")
  assert.equal(payload.aud, "https://oauth2.googleapis.com/token")
  const verified = crypto.createVerify("RSA-SHA256")
  verified.update(`${header}.${claim}`)
  verified.end()
  assert.equal(verified.verify(publicKey, Buffer.from(signature, "base64url")), true)
})
