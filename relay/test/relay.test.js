import assert from "node:assert/strict"
import crypto from "node:crypto"
import { mkdtempSync, readdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { signingKey } from "../src/webhook.js"
import { createRelay } from "../src/server.js"

const SECRET = "test-webhook-secret"
const ACCESS = "memos-access-token-should-never-be-stored"
const PRIVATE = "private-sentence-do-not-store-or-send"

function sign(raw) {
  const id = `msg_${crypto.randomBytes(4).toString("hex")}`
  const timestamp = String(Math.floor(Date.now() / 1000))
  const mac = crypto.createHmac("sha256", signingKey(SECRET)).update(`${id}.${timestamp}.`).update(raw).digest("base64")
  return { id, timestamp, signature: `v1,${mac}` }
}

function dumpDir(dir) {
  return Buffer.concat(
    readdirSync(dir)
      .filter((name) => name.startsWith("relay.sqlite"))
      .map((name) => readFileSync(path.join(dir, name))),
  )
}

function mockMemos(users, pages) {
  return {
    async me(token) {
      if (token !== ACCESS) return null
      return users.ada
    },
    async listShareable() {
      const page = pages.shift()
      return page || { memos: [], nextPageToken: "" }
    },
    async batchGet(_token, names) {
      return names
        .map((name) => Object.values(users).find((user) => user.name === name))
        .filter(Boolean)
    },
    async getUser(_token, name) {
      const user = Object.values(users).find((item) => item.name === name)
      if (!user || user.state === "DELETED") return { found: false, state: "DELETED" }
      return { found: true, name: user.name, username: user.username, displayName: user.displayName, state: user.state || "NORMAL" }
    },
  }
}

async function post(port, pathname, body, headers = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

test("registration stores the username and FCM token, never the Memos token", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "relay-"))
  const dbPath = path.join(dir, "relay.sqlite")
  const sent = []
  const relay = createRelay({
    memosBaseUrl: "https://memos.example.com",
    dbPath,
    webhookSecret: SECRET,
    pollToken: "poll-token",
    memos: mockMemos(
      {
        ada: { name: "users/ada", username: "ada", displayName: "Ada" },
        bea: { name: "users/bea", username: "bea", displayName: "Bea" },
        cy: { name: "users/cy", username: "cy", displayName: "Cy", state: "NORMAL" },
      },
      [],
    ),
    fcm: {
      async send(token, push) {
        sent.push({ token, push })
        if (token === "dead-token") return { ok: false, status: 404, errorCode: "UNREGISTERED", unregistered: true, retryable: false }
        return { ok: true, status: 200, errorCode: "", unregistered: false, retryable: false }
      },
    },
  })
  await new Promise((resolve) => relay.server.listen(0, "127.0.0.1", resolve))
  const port = relay.server.address().port
  try {
    const denied = await post(port, "/v1/devices", { accessToken: "nope", fcmToken: "tok", serverUrl: "https://memos.example.com" })
    assert.equal(denied.status, 401)

    const other = await post(port, "/v1/devices", { accessToken: ACCESS, fcmToken: "tok", serverUrl: "https://example.com" })
    assert.equal(other.status, 400)

    const registered = await post(port, "/v1/devices", {
      accessToken: ACCESS,
      fcmToken: "ada-phone",
      serverUrl: "https://memos.example.com",
    })
    assert.equal(registered.status, 200)
    assert.equal(relay.store.listDevices().some((device) => device.fcmToken === "ada-phone" && device.username === "ada"), true)

    const dumped = dumpDir(dir)
    assert.equal(dumped.includes(Buffer.from(ACCESS)), false)
    assert.equal(dumped.includes(Buffer.from("ada-phone")), true)

    const removed = await fetch(`http://127.0.0.1:${port}/v1/devices`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessToken: ACCESS, fcmToken: "ada-phone" }),
    })
    assert.equal(removed.status, 200)
    assert.equal(relay.store.listDevices().some((device) => device.fcmToken === "ada-phone"), false)

    relay.store.upsertDevice({ fcmToken: "bea-token", username: "bea", userName: "users/bea", displayName: "Bea" })
    relay.store.upsertDevice({ fcmToken: "author-token", username: "ada", userName: "users/ada", displayName: "Ada" })
    relay.store.upsertDevice({ fcmToken: "dead-token", username: "cy", userName: "users/cy", displayName: "Cy" })

    const rawPrivate = Buffer.from(
      JSON.stringify({
        activityType: "memos.memo.created",
        creator: "users/ada",
        memo: { name: "memos/private", creator: "users/ada", visibility: "PRIVATE", content: PRIVATE, createTime: "2026-11-08T00:00:00Z" },
      }),
    )
    const privateHeaders = sign(rawPrivate)
    const dropped = await post(port, "/v1/webhook", rawPrivate, {
      "webhook-id": privateHeaders.id,
      "webhook-timestamp": privateHeaders.timestamp,
      "webhook-signature": privateHeaders.signature,
    })
    assert.equal(dropped.status, 200)
    assert.equal(sent.length, 0)
    assert.equal(dumpDir(dir).includes(Buffer.from(PRIVATE)), false)

    const rawPublic = Buffer.from(
      JSON.stringify({
        activityType: "memos.memo.created",
        creator: "users/ada",
        memo: { name: "memos/public", creator: "users/ada", visibility: "PUBLIC", content: "Hello from Ada", createTime: "2026-11-08T01:00:00Z" },
      }),
    )
    const publicHeaders = sign(rawPublic)
    const delivered = await post(port, "/v1/webhook", rawPublic, {
      "webhook-id": publicHeaders.id,
      "webhook-timestamp": publicHeaders.timestamp,
      "webhook-signature": publicHeaders.signature,
    })
    assert.equal(delivered.status, 200)
    assert.deepEqual(
      sent.map((item) => item.token).sort(),
      ["bea-token", "dead-token"].sort(),
    )
    assert.equal(sent.some((item) => item.token === "author-token"), false)
    assert.equal(sent.every((item) => item.push.body === "Hello from Ada"), true)
    assert.equal(relay.store.listDevices().some((device) => device.fcmToken === "dead-token"), false)
    assert.equal(dumpDir(dir).includes(Buffer.from(ACCESS)), false)
    assert.equal(dumpDir(dir).includes(Buffer.from(PRIVATE)), false)
  } finally {
    await new Promise((resolve) => relay.server.close(resolve))
    relay.store.close()
  }
})

test("the first poll seeds a cursor and does not notify; a later memo does", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "relay-"))
  const sent = []
  const pages = [
    {
      memos: [{ name: "memos/old", creator: "users/ada", visibility: "PUBLIC", content: "old", createTime: "2026-11-08T00:00:00Z" }],
      nextPageToken: "",
    },
    {
      memos: [
        { name: "memos/new", creator: "users/ada", visibility: "PROTECTED", content: "fresh note", createTime: "2026-11-08T02:00:00Z" },
        { name: "memos/old", creator: "users/ada", visibility: "PUBLIC", content: "old", createTime: "2026-11-08T00:00:00Z" },
        { name: "memos/secret", creator: "users/ada", visibility: "PRIVATE", content: PRIVATE, createTime: "2026-11-08T03:00:00Z" },
      ],
      nextPageToken: "",
    },
  ]
  const relay = createRelay({
    memosBaseUrl: "https://memos.example.com",
    dbPath: path.join(dir, "relay.sqlite"),
    webhookSecret: SECRET,
    pollToken: "poll-token",
    memos: mockMemos({ ada: { name: "users/ada", username: "ada", displayName: "Ada" }, bea: { name: "users/bea", username: "bea", displayName: "Bea" } }, pages),
    fcm: {
      async send(token, push) {
        sent.push({ token, push })
        return { ok: true, status: 200, errorCode: "", unregistered: false, retryable: false }
      },
    },
  })
  relay.store.upsertDevice({ fcmToken: "bea-token", username: "bea", userName: "users/bea", displayName: "Bea" })
  relay.store.upsertProfile({ name: "users/ada", username: "ada", displayName: "Ada" })
  const seeded = await relay.pollOnce()
  assert.equal(seeded.seeded, true)
  assert.equal(sent.length, 0)
  const next = await relay.pollOnce()
  assert.equal(next.fresh, 1)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].token, "bea-token")
  assert.equal(sent[0].push.title, "Ada")
  assert.equal(sent[0].push.body, "fresh note")
  assert.equal(sent[0].push.data.visibility, "PROTECTED")
  assert.equal(JSON.stringify(sent).includes(PRIVATE), false)
  relay.store.close()
})
