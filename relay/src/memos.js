import { isCommentMemo, normalizeMemo } from "./audience.js"

export function createMemos({ baseUrl, fetchImpl }) {
  const root = String(baseUrl || "").replace(/\/+$/, "")

  async function request(path, { token, method = "GET", body } = {}) {
    const response = await fetchImpl(`${root}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const text = await response.text()
    let parsed = null
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = null
      }
    }
    return { ok: response.ok, status: response.status, body: parsed }
  }

  return {
    async me(token) {
      const result = await request("/api/auth/me", { token })
      if (result.status === 401 || result.status === 403) return null
      if (!result.ok) throw new Error(`memos auth failed (${result.status})`)
      const user = result.body?.user
      if (!user?.name || !user?.username) return null
      return {
        name: String(user.name),
        username: String(user.username),
        displayName: String(user.displayName || user.username),
        state: String(user.state || ""),
      }
    },
    /**
     * Public profile lookup. ListUsers is admin-only; GetUser is not.
     * 404 means the account is gone. Archived users come back with state ARCHIVED.
     */
    async getUser(token, name) {
      const id = String(name || "").startsWith("users/") ? String(name).slice("users/".length) : String(name || "")
      if (!id || id.includes("/")) return { found: false, state: "DELETED" }
      const result = await request(`/api/users/${encodeURIComponent(id)}`, { token })
      if (result.status === 404) return { found: false, state: "DELETED" }
      if (!result.ok) throw new Error(`memos user failed (${result.status})`)
      const user = result.body?.user || result.body
      if (!user || (!user.name && !user.username)) return { found: false, state: "DELETED" }
      return {
        found: true,
        name: String(user.name || name),
        username: String(user.username || ""),
        displayName: String(user.displayName || user.username || ""),
        state: String(user.state || ""),
      }
    },
    async listShareable(token, pageToken = "") {
      const params = new URLSearchParams({
        pageSize: "50",
        orderBy: "create_time desc",
        filter: 'visibility == "PUBLIC" || visibility == "PROTECTED"',
      })
      if (pageToken) params.set("pageToken", pageToken)
      const result = await request(`/api/memos?${params}`, { token })
      if (!result.ok) throw new Error(`memos list failed (${result.status})`)
      const memos = Array.isArray(result.body?.memos)
        ? result.body.memos.filter((memo) => !isCommentMemo(memo)).map((memo) => normalizeMemo(memo))
        : []
      return { memos, nextPageToken: String(result.body?.nextPageToken || "") }
    },
    async batchGet(token, names) {
      const unique = [...new Set(names.filter((name) => name.startsWith("users/")))]
      if (unique.length === 0) return []
      const result = await request("/api/users:batchGet", { token, method: "POST", body: { names: unique } })
      if (!result.ok) throw new Error(`memos users failed (${result.status})`)
      const users = Array.isArray(result.body?.users) ? result.body.users : []
      return users
        .filter((user) => user?.name)
        .map((user) => ({
          name: String(user.name),
          username: String(user.username || ""),
          displayName: String(user.displayName || user.username || ""),
        }))
    },
  }
}
