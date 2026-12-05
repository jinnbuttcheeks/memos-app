import http from "node:http"
import { readFileSync, mkdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { normalizeMemo } from "./audience.js"
import { isActiveState } from "./eligibility.js"
import { createFcm } from "./fcm.js"
import { deliver, pollOnce } from "./fanout.js"
import { createMemos } from "./memos.js"
import { openStore } from "./store.js"
import { parseCreatedMemo, verifyWebhook } from "./webhook.js"

const MAX_BODY = 1_000_000

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("too large"), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks)))
    req.on("error", reject)
  })
}

function send(res, status, body) {
  const payload = body === undefined ? "" : JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
  })
  res.end(payload)
}

function parseJson(raw) {
  try {
    return JSON.parse(raw.toString("utf8") || "{}")
  } catch {
    const error = new Error("bad json")
    error.status = 400
    throw error
  }
}

function originsMatch(left, right) {
  try {
    return new URL(left).origin === new URL(right).origin
  } catch {
    return false
  }
}

function loadServiceAccount(file) {
  if (!file) return null
  const parsed = JSON.parse(readFileSync(file, "utf8"))
  if (!parsed.client_email || !parsed.private_key) throw new Error("FCM service account is missing client_email or private_key")
  return { client_email: parsed.client_email, private_key: parsed.private_key }
}

export function createRelay(options) {
  const baseUrl = String(options.memosBaseUrl || "").replace(/\/+$/, "")
  const store = openStore(options.dbPath)
  const memos = options.memos || createMemos({ baseUrl, fetchImpl: options.fetchImpl })
  const fcm =
    options.fcm === undefined
      ? createFcm({
          projectId: options.fcmProjectId,
          serviceAccount: options.serviceAccount,
          fetchImpl: options.fetchImpl,
        })
      : options.fcm
  const ctx = {
    store,
    memos,
    fcm,
    pollToken: options.pollToken || "",
    registrationTtlMs: options.registrationTtlMs ?? 24 * 60 * 60 * 1000,
    eligibilityTtlMs: options.eligibilityTtlMs ?? 10 * 60 * 1000,
    eligibilityCache: new Map(),
    now: options.now || (() => Date.now()),
  }
  const basePath = String(options.basePath || "").replace(/\/+$/, "")
  const hits = new Map()

  function limited(ip) {
    const now = Date.now()
    const slot = hits.get(ip) || { reset: now + 60_000, count: 0 }
    if (slot.reset < now) {
      slot.reset = now + 60_000
      slot.count = 0
    }
    slot.count += 1
    hits.set(ip, slot)
    return slot.count > 60
  }

  async function handle(req, res) {
    const url = new URL(req.url || "/", "http://relay.local")
    let pathname = url.pathname
    if (basePath && (pathname === basePath || pathname.startsWith(`${basePath}/`))) {
      pathname = pathname.slice(basePath.length) || "/"
    }
    if (req.method === "GET" && pathname === "/health") {
      send(res, 200, { ok: true, fcm: Boolean(fcm), polling: Boolean(ctx.pollToken) })
      return
    }
    try {
      if (req.method === "POST" && pathname === "/v1/devices") {
        if (limited(req.socket.remoteAddress || "local")) {
          send(res, 429, { error: "Too many registration attempts. Try again in a minute." })
          return
        }
        await register(req, res)
        return
      }
      if (req.method === "DELETE" && pathname === "/v1/devices") {
        if (limited(req.socket.remoteAddress || "local")) {
          send(res, 429, { error: "Too many registration attempts. Try again in a minute." })
          return
        }
        await unregister(req, res)
        return
      }
      if (req.method === "POST" && pathname === "/v1/webhook") {
        await webhook(req, res)
        return
      }
      send(res, 404, { error: "Not found" })
    } catch (error) {
      const status = error?.status || 500
      if (status >= 500) console.log(JSON.stringify({ event: "error", status, message: "request failed" }))
      const message = status === 413 ? "Request is too large." : status === 400 ? "The request body wasn't valid JSON." : "The relay couldn't finish that."
      send(res, status, { error: message })
    }
  }

  async function register(req, res) {
    const body = parseJson(await readBody(req))
    const accessToken = String(body.accessToken || "")
    const fcmToken = String(body.fcmToken || "").trim()
    if (!accessToken || !fcmToken || fcmToken.length > 4096) {
      send(res, 400, { error: "A sign-in and a push token are both required." })
      return
    }
    if (body.serverUrl && !originsMatch(body.serverUrl, baseUrl)) {
      send(res, 400, { error: "This relay only serves its configured Memos server." })
      return
    }
    const user = await memos.me(accessToken)
    if (!user) {
      send(res, 401, { error: "That sign-in isn't valid for notifications." })
      return
    }
    if (!isActiveState(user.state)) {
      store.pruneUser(user.name)
      ctx.eligibilityCache.delete(user.name)
      send(res, 403, { error: "This account can't receive notifications." })
      return
    }
    store.upsertDevice({ fcmToken, username: user.username, userName: user.name, displayName: user.displayName })
    ctx.eligibilityCache.delete(user.name)
    store.upsertProfile(user)
    console.log(JSON.stringify({ event: "register", username: user.username }))
    send(res, 200, { ok: true, username: user.username })
  }

  async function unregister(req, res) {
    const body = parseJson(await readBody(req))
    const accessToken = String(body.accessToken || "")
    const fcmToken = String(body.fcmToken || "").trim()
    if (!accessToken || !fcmToken || fcmToken.length > 4096) {
      send(res, 400, { error: "A sign-in and a push token are both required." })
      return
    }
    const user = await memos.me(accessToken)
    if (!user) {
      send(res, 401, { error: "That sign-in isn't valid for notifications." })
      return
    }
    store.removeDevice({ userName: user.name, fcmToken })
    console.log(JSON.stringify({ event: "unregister", username: user.username }))
    send(res, 200, { ok: true })
  }

  async function webhook(req, res) {
    const raw = await readBody(req)
    const verified = verifyWebhook(raw, req.headers, options.webhookSecret || "")
    if (!verified.ok) {
      send(res, 401, { error: "Webhook signature was rejected." })
      return
    }
    if (store.hasWebhook(verified.id)) {
      send(res, 200, { code: 0 })
      return
    }
    let payload
    try {
      payload = JSON.parse(raw.toString("utf8"))
    } catch {
      send(res, 400, { error: "Webhook body was not JSON." })
      return
    }
    const memo = parseCreatedMemo(payload)
    if (!memo) {
      store.rememberWebhook(verified.id, Math.floor(Date.now() / 1000))
      send(res, 200, { code: 0 })
      return
    }
    const safe = normalizeMemo(memo)
    const result = await deliver(ctx, safe)
    if (result.retryable) {
      send(res, 503, { error: "Push delivery will be retried." })
      return
    }
    store.rememberWebhook(verified.id, Math.floor(Date.now() / 1000))
    send(res, 200, { code: 0 })
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.log(JSON.stringify({ event: "error", message: "unhandled" }))
      if (!res.headersSent) send(res, error?.status || 500, { error: "The relay couldn't finish that." })
    })
  })

  return {
    server,
    store,
    ctx,
    pollOnce: () => pollOnce(ctx),
    deliver: (memo) => deliver(ctx, memo),
  }
}

export function readRuntimeConfig(env = process.env) {
  const memosBaseUrl = env.MEMOS_BASE_URL || ""
  if (!memosBaseUrl.startsWith("https://")) throw new Error("MEMOS_BASE_URL must be an https URL")
  const dataDir = env.DATA_DIR || "/data"
  mkdirSync(dataDir, { recursive: true })
  let serviceAccount = null
  if (env.FCM_SERVICE_ACCOUNT_FILE) serviceAccount = loadServiceAccount(env.FCM_SERVICE_ACCOUNT_FILE)
  return {
    memosBaseUrl,
    pollToken: env.MEMOS_POLL_TOKEN || "",
    pollInterval: Math.max(10, Number(env.POLL_INTERVAL_SECONDS || 20) || 20),
    fcmProjectId: env.FCM_PROJECT_ID || "",
    serviceAccount,
    webhookSecret: env.WEBHOOK_SECRET || "",
    basePath: env.BASE_PATH || "",
    port: Number(env.PORT || 8787),
    dbPath: path.join(dataDir, "relay.sqlite"),
    fetchImpl: globalThis.fetch,
    registrationTtlMs: Math.max(1, Number(env.REGISTRATION_TTL_HOURS || 24) || 24) * 60 * 60 * 1000,
    eligibilityTtlMs: Math.max(30, Number(env.ELIGIBILITY_TTL_SECONDS || 600) || 600) * 1000,
  }
}

function isMain() {
  const entry = process.argv[1]
  if (!entry) return false
  return path.resolve(entry) === fileURLToPath(import.meta.url)
}

if (isMain()) {
  const config = readRuntimeConfig()
  const relay = createRelay(config)
  relay.server.listen(config.port, "0.0.0.0", () => {
    console.log(JSON.stringify({ event: "listen", port: config.port, fcm: Boolean(config.serviceAccount), polling: Boolean(config.pollToken) }))
  })
  if (config.pollToken) {
    const tick = () => {
      relay.pollOnce().catch(() => {
        console.log(JSON.stringify({ event: "poll-error" }))
      })
    }
    tick()
    const timer = setInterval(tick, config.pollInterval * 1000)
    timer.unref?.()
  }
}
