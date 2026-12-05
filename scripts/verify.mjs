import { readFileSync } from "node:fs"
import { memoPlan, visibleTo } from "./plan.mjs"

const creds = JSON.parse(readFileSync("/tmp/memos-lab/credentials.json", "utf8"))
const BASE = creds.base

async function api(path, { method = "GET", token, body, query } = {}) {
  const url = new URL(path, BASE)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") url.searchParams.set(key, value)
    }
  }
  const response = await fetch(url, {
    method,
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let parsed = {}
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { message: text }
    }
  }
  return { status: response.status, body: parsed }
}

async function signIn(username) {
  const result = await api("/api/auth/signin", {
    method: "POST",
    body: { passwordCredentials: { username, password: creds.passwords[username] } },
  })
  if (result.status !== 200) throw new Error(`signin ${username} ${result.status} ${result.body.message}`)
  return result.body.accessToken
}

async function listAll(token, { pageSize = 20, filter } = {}) {
  const memos = []
  const tokens = []
  let pageToken = ""
  for (let page = 0; page < 40; page += 1) {
    const result = await api("/api/memos", {
      token,
      query: {
        pageSize: String(pageSize),
        pageToken,
        filter,
        orderBy: "pinned desc, create_time desc",
      },
    })
    if (result.status !== 200) throw new Error(`list ${result.status} ${result.body.message}`)
    const batch = result.body.memos ?? []
    memos.push(...batch)
    const next = result.body.nextPageToken ?? ""
    tokens.push(next)
    if (!next) return { memos, pages: page + 1, tokens }
    if (tokens.indexOf(next) !== tokens.length - 1) throw new Error("page token repeated")
    pageToken = next
  }
  throw new Error("pagination did not end")
}

function utcDay(iso) {
  return iso.slice(0, 10)
}

const failures = []
function check(name, ok, detail = "") {
  if (ok) console.log(`ok  ${name}`)
  else {
    console.log(`FAIL ${name} ${detail}`)
    failures.push(name)
  }
}

const closed = await api("/api/users", { method: "POST", body: { username: "nobody", password: "not-a-real-password", displayName: "Nobody" } })
check("signup disabled", closed.status === 403, String(closed.body.message))

const ada = await signIn("ada")
const bea = await signIn("bea")
const plan = memoPlan()
const beaAll = await listAll(bea, { pageSize: 20 })
const names = new Set(beaAll.memos.map((memo) => memo.name))
check("pages cover a few hundred memos", beaAll.pages >= 10 && beaAll.memos.length > 200, `${beaAll.pages} pages, ${beaAll.memos.length} memos`)
check("no duplicate memos across pages", names.size === beaAll.memos.length)
check(
  "private memos of other people stay hidden",
  beaAll.memos.every((memo) => memo.creator === "users/bea" || memo.visibility !== "PRIVATE"),
)

const expectedBea = plan.filter((memo) => visibleTo("bea", memo)).length
check("Bea sees exactly the shared set", beaAll.memos.length === expectedBea, `got ${beaAll.memos.length} expected ${expectedBea}`)

const adaPrivate = plan.filter((memo) => memo.username === "ada" && memo.visibility === "PRIVATE").length
const beaFromAda = beaAll.memos.filter((memo) => memo.creator === "users/ada")
const adaShared = plan.filter((memo) => memo.username === "ada" && memo.visibility !== "PRIVATE").length
check("Bea sees Ada's workspace and public memos", beaFromAda.length === adaShared, `got ${beaFromAda.length} expected ${adaShared}, hidden private ${adaPrivate}`)

const stats = await api("/api/users/-/stats", { token: bea })
const stamps = (stats.body.userStats ?? []).flatMap((item) => item.memoCreatedTimestamps ?? [])
check("calendar timestamps match the visible feed", stamps.length === beaAll.memos.length, `${stamps.length} vs ${beaAll.memos.length}`)

const day = "2026-11-08"
const dayCount = stamps.filter((iso) => utcDay(iso) === day).length
const dayList = await listAll(bea, {
  pageSize: 50,
  filter: `created_ts >= timestamp("${day}T00:00:00Z") && created_ts < timestamp("2026-11-09T00:00:00Z")`,
})
check("a day's list matches the calendar timestamps", dayList.memos.length === dayCount, `${dayList.memos.length} vs ${dayCount}`)

const probe = await api("/api/memos", {
  method: "POST",
  token: ada,
  body: { content: "visibility probe zebra-lantern", visibility: "PRIVATE" },
})
check("Ada can create a private memo", probe.status === 200, probe.body.message)
const probeName = probe.body.name
const hidden = await api("/api/memos", { token: bea, query: { filter: 'content.contains("zebra-lantern")', pageSize: "10" } })
check("Bea cannot see it while private", (hidden.body.memos ?? []).length === 0)

const id = probeName.slice("memos/".length)
const flipped = await api(`/api/memos/${id}?updateMask=visibility`, {
  method: "PATCH",
  token: ada,
  body: { name: probeName, visibility: "PROTECTED" },
})
check("Ada can mark it workspace", flipped.status === 200 && flipped.body.visibility === "PROTECTED")
const shown = await api("/api/memos", { token: bea, query: { filter: 'content.contains("zebra-lantern")', pageSize: "10" } })
check("Bea sees it immediately after the visibility change", (shown.body.memos ?? []).length === 1 && shown.body.memos[0].visibility === "PROTECTED")

const denied = await api(`/api/memos/${id}?updateMask=visibility`, {
  method: "PATCH",
  token: bea,
  body: { name: probeName, visibility: "PUBLIC" },
})
check("Bea cannot edit Ada's memo", denied.status === 403)

const edited = await api(`/api/memos/${id}?updateMask=content,pinned`, {
  method: "PATCH",
  token: ada,
  body: { name: probeName, content: "visibility probe zebra-lantern #kitchen", pinned: true },
})
check("Ada can edit content, tags, and pin", edited.status === 200 && edited.body.pinned === true && (edited.body.tags ?? []).includes("kitchen"))

const dot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
const attachment = await api("/api/attachments", {
  method: "POST",
  token: ada,
  body: { filename: "probe.png", type: "image/png", content: dot.toString("base64") },
})
const bound = await api(`/api/${probeName}/attachments`, {
  method: "PATCH",
  token: ada,
  body: { name: probeName, attachments: [{ name: attachment.body.name, filename: "probe.png", type: "image/png" }] },
})
const reread = await api(`/api/${probeName}`, { token: ada })
check("attachment binds to the memo", bound.status === 200 && (reread.body.attachments ?? []).length === 1, `${bound.status} ${bound.body.message || ""}`)

const file = await fetch(`${BASE}/file/attachments/${attachment.body.name.split("/")[1]}/probe.png`, {
  headers: { Authorization: `Bearer ${ada}` },
})
const anon = await fetch(`${BASE}/file/attachments/${attachment.body.name.split("/")[1]}/probe.png`)
check("attachment bytes require the bearer token", file.status === 200 && anon.status === 401, `auth ${file.status} anon ${anon.status}`)

await api(`/api/memos/${id}`, { method: "DELETE", token: ada })
const gone = await api(`/api/${probeName}`, { token: ada })
check("Ada can delete her memo", gone.status === 404 || gone.status === 403 || gone.body?.code, String(gone.status))

const bad = await api("/api/memos", { token: "memos_pat_not-a-real-token" })
check("a bad token is unauthorized", bad.status === 401)

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log("\nAll server checks passed")
