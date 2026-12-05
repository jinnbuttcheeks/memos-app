import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { randomBytes } from "node:crypto"
import zlib from "node:zlib"
import { USERS, memoPlan } from "./plan.mjs"

const BASE = process.env.MEMOS_URL ?? "http://127.0.0.1:5230"
const OUT = "/tmp/memos-lab/credentials.json"

function png(width, height, r, g, b) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1)
    raw[row] = 0
    for (let x = 0; x < width; x += 1) {
      const index = row + 1 + x * 3
      const shade = (x + y) % 17
      raw[index] = Math.min(255, r + shade)
      raw[index + 1] = Math.min(255, g)
      raw[index + 2] = Math.min(255, b)
    }
  }
  const crc = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(zlib.crc32(body) >>> 0)
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    return Buffer.concat([length, body, sum])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    crc("IHDR", ihdr),
    crc("IDAT", zlib.deflateSync(raw)),
    crc("IEND", Buffer.alloc(0)),
  ])
}

async function api(path, { method = "GET", token, body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  const parsed = text ? JSON.parse(text) : {}
  if (!response.ok) {
    throw new Error(`${method} ${path} -> ${response.status} ${parsed.message || text}`)
  }
  return parsed
}

async function waitForServer() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const profile = await api("/api/instance/profile")
      if (profile.version) return profile
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  throw new Error("Memos did not start")
}

async function pool(items, limit, worker) {
  const queue = items.slice()
  const runners = Array.from({ length: limit }, async () => {
    while (queue.length) {
      const item = queue.shift()
      await worker(item)
    }
  })
  await Promise.all(runners)
}

function resetContainer() {
  try {
    execFileSync("sudo", ["docker", "rm", "-f", "memos"], { stdio: "ignore" })
  } catch {
    /* not running */
  }
  execFileSync("sudo", ["rm", "-rf", "/tmp/memos-data"])
  execFileSync(
    "sudo",
    ["docker", "run", "-d", "--name", "memos", "-p", "127.0.0.1:5230:5230", "-v", "/tmp/memos-data:/var/opt/memos", "neosmemo/memos:26.11.0"],
    { stdio: "inherit" },
  )
}

const COLORS = {
  ada: [94, 92, 230],
  bea: [48, 176, 199],
  cam: [255, 107, 74],
}

resetContainer()
const profile = await waitForServer()
if (profile.version !== "26.11.0") throw new Error(`Unexpected version ${profile.version}`)

const passwords = Object.fromEntries(USERS.map((user) => [user.username, randomBytes(18).toString("base64url")]))
const tokens = {}

const ada = await api("/api/users", {
  method: "POST",
  body: { username: "ada", password: passwords.ada, displayName: "Ada", role: "ADMIN" },
})
if (ada.role !== "ADMIN") throw new Error("First user was not an admin")
const adaSign = await api("/api/auth/signin", {
  method: "POST",
  body: { passwordCredentials: { username: "ada", password: passwords.ada } },
})
tokens.ada = adaSign.accessToken

for (const user of USERS.filter((item) => item.username !== "ada")) {
  await api("/api/users", {
    method: "POST",
    token: tokens.ada,
    body: { username: user.username, password: passwords[user.username], displayName: user.displayName, role: "USER" },
  })
  const signed = await api("/api/auth/signin", {
    method: "POST",
    body: { passwordCredentials: { username: user.username, password: passwords[user.username] } },
  })
  tokens[user.username] = signed.accessToken
}

await api("/api/instance/settings/GENERAL?updateMask=generalSetting.disallowUserRegistration", {
  method: "PATCH",
  token: tokens.ada,
  body: { name: "instance/settings/GENERAL", generalSetting: { disallowUserRegistration: true } },
})

for (const user of USERS) {
  const [r, g, b] = COLORS[user.username]
  const avatar = png(32, 32, r, g, b).toString("base64")
  await api(`/api/users/${user.username}?updateMask=avatar_url`, {
    method: "PATCH",
    token: tokens[user.username],
    body: { name: `users/${user.username}`, avatarUrl: `data:image/png;base64,${avatar}` },
  })
}

const plans = memoPlan()
let created = 0
await pool(plans, 8, async (plan) => {
  const token = tokens[plan.username]
  let attachments
  let content = plan.content
  if (plan.image) {
    const [r, g, b] = COLORS[plan.username]
    const file = png(96, 64, r, g, b + (plan.index % 40))
    const attachment = await api("/api/attachments", {
      method: "POST",
      token,
      body: { filename: `${plan.username}-${plan.index}.png`, type: "image/png", content: file.toString("base64") },
    })
    attachments = [{ name: attachment.name, filename: attachment.filename, type: "image/png" }]
    const id = attachment.name.split("/")[1]
    content += `\n\n![](/file/attachments/${id}/${encodeURIComponent(attachment.filename)})`
  }
  const memo = await api("/api/memos", {
    method: "POST",
    token,
    body: { content, visibility: plan.visibility, createTime: plan.createTime, attachments },
  })
  if (plan.pinned) {
    await api(`/api/memos/${memo.name.slice("memos/".length)}?updateMask=pinned`, {
      method: "PATCH",
      token,
      body: { name: memo.name, pinned: true },
    })
  }
  created += 1
  if (created % 40 === 0) process.stdout.write(`seeded ${created}\n`)
})

mkdirSync("/tmp/memos-lab", { recursive: true })
writeFileSync(OUT, JSON.stringify({ base: BASE, passwords }, null, 2), { mode: 0o600 })
console.log(`Seeded ${created} memos for ${USERS.map((user) => user.username).join(", ")}`)
console.log(`Credentials written to ${OUT}`)
