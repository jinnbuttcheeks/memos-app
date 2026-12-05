import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import { isActiveState, registrationFresh } from "../src/eligibility.js"
import { createRelay } from "../src/server.js"

const ACCESS = "memos-access-token-should-never-be-stored"
const PREVIEW = "workspace-preview-must-not-reach-revoked-users"

function dumpDir(dir) {
  return Buffer.concat(
    readdirSync(dir)
      .filter((name) => name.startsWith("relay.sqlite"))
      .map((name) => readFileSync(path.join(dir, name))),
  )
}

test("only active Memos states stay eligible", () => {
  assert.equal(isActiveState("NORMAL"), true)
  assert.equal(isActiveState(""), true)
  assert.equal(isActiveState("ARCHIVED"), false)
  assert.equal(isActiveState("STATE_ARCHIVED"), false)
  assert.equal(registrationFresh(new Date(Date.now() - 60_000).toISOString(), Date.now(), 60 * 60 * 1000), true)
  assert.equal(registrationFresh(new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(), Date.now(), 24 * 60 * 60 * 1000), false)
  assert.equal(registrationFresh("", Date.now(), 60_000), false)
})

function relayFor(dir, users, sent) {
  return createRelay({
    memosBaseUrl: "https://memos.example.com",
    dbPath: path.join(dir, "relay.sqlite"),
    webhookSecret: "test-webhook-secret",
    pollToken: "poll-token",
    registrationTtlMs: 24 * 60 * 60 * 1000,
    eligibilityTtlMs: 0,
    memos: {
      async me(token) {
        if (token !== ACCESS) return null
        return users.holder
      },
      async listShareable() {
        return { memos: [], nextPageToken: "" }
      },
      async batchGet() {
        return []
      },
      async getUser(_token, name) {
        const user = users.byName[name]
        if (!user || user.state === "DELETED") return { found: false, state: "DELETED" }
        return { found: true, ...user, state: user.state || "NORMAL" }
      },
    },
    fcm: {
      async send(token, push) {
        sent.push({ token, push })
        return { ok: true, status: 200, errorCode: "", unregistered: false, retryable: false }
      },
    },
  })
}

test("a revoked session ages out and does not receive a workspace preview", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "relay-revoked-"))
  const sent = []
  const relay = relayFor(
    dir,
    {
      holder: { name: "users/bea", username: "bea", displayName: "Bea", state: "NORMAL" },
      byName: { "users/bea": { name: "users/bea", username: "bea", displayName: "Bea", state: "NORMAL" } },
    },
    sent,
  )
  relay.store.upsertDevice({ fcmToken: "bea-token", username: "bea", userName: "users/bea", displayName: "Bea" })
  relay.store.setDeviceUpdatedAt("bea-token", new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString())

  const refused = await fetch(`http://127.0.0.1:${await listen(relay)}/v1/devices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessToken: "revoked-token", fcmToken: "bea-token", serverUrl: "https://memos.example.com" }),
  })
  assert.equal(refused.status, 401)
  assert.equal(registrationFresh(relay.store.listDevices()[0].updatedAt, Date.now(), relay.ctx.registrationTtlMs), false)

  const result = await relay.deliver({
    name: "memos/workspace",
    creator: "users/ada",
    visibility: "PROTECTED",
    content: PREVIEW,
    createTime: "2026-11-08T04:00:00Z",
  })
  assert.equal(result.sent, 0)
  assert.equal(sent.length, 0)
  assert.equal(relay.store.listDevices().length, 0)
  assert.equal(dumpDir(dir).includes(Buffer.from(ACCESS)), false)
  assert.equal(dumpDir(dir).includes(Buffer.from(PREVIEW)), false)
  await close(relay)
})

test("archived and deleted accounts are pruned before a workspace preview is sent", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "relay-archived-"))
  const sent = []
  const relay = relayFor(
    dir,
    {
      holder: { name: "users/ada", username: "ada", displayName: "Ada", state: "NORMAL" },
      byName: {
        "users/archived": { name: "users/archived", username: "old", displayName: "Old", state: "ARCHIVED" },
        "users/gone": { name: "users/gone", username: "gone", displayName: "Gone", state: "DELETED" },
        "users/bea": { name: "users/bea", username: "bea", displayName: "Bea", state: "NORMAL" },
      },
    },
    sent,
  )
  relay.store.upsertDevice({ fcmToken: "archived-token", username: "old", userName: "users/archived", displayName: "Old" })
  relay.store.upsertDevice({ fcmToken: "deleted-token", username: "gone", userName: "users/gone", displayName: "Gone" })
  relay.store.upsertDevice({ fcmToken: "bea-token", username: "bea", userName: "users/bea", displayName: "Bea" })

  const archived = await relay.deliver({
    name: "memos/one",
    creator: "users/ada",
    visibility: "PROTECTED",
    content: PREVIEW,
    createTime: "2026-11-08T05:00:00Z",
  })
  assert.equal(archived.sent, 1)
  assert.deepEqual(sent.map((item) => item.token), ["bea-token"])
  assert.equal(sent[0].push.data.visibility, "PROTECTED")
  assert.equal(sent[0].push.body, PREVIEW)
  const left = relay.store.listDevices().map((device) => device.fcmToken)
  assert.deepEqual(left, ["bea-token"])
  assert.equal(dumpDir(dir).includes(Buffer.from(ACCESS)), false)

  relay.ctx.memos.me = async (token) => {
    if (token !== ACCESS) return null
    return { name: "users/archived", username: "old", displayName: "Old", state: "ARCHIVED" }
  }
  const port = await listen(relay)
  const rejected = await fetch(`http://127.0.0.1:${port}/v1/devices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessToken: ACCESS, fcmToken: "revived-token", serverUrl: "https://memos.example.com" }),
  })
  assert.equal(rejected.status, 403)
  assert.equal(relay.store.listDevices().some((device) => device.userName === "users/archived"), false)
  assert.equal(dumpDir(dir).includes(Buffer.from(ACCESS)), false)
  await close(relay)
})

function listen(relay) {
  if (relay.server.listening) return Promise.resolve(relay.server.address().port)
  return new Promise((resolve) => {
    relay.server.listen(0, "127.0.0.1", () => resolve(relay.server.address().port))
  })
}

function close(relay) {
  relay.store.close()
  if (!relay.server.listening) return Promise.resolve()
  return new Promise((resolve) => relay.server.close(resolve))
}
