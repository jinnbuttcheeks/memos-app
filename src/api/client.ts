import { Capacitor, CapacitorHttp } from "@capacitor/core"
import type {
  Attachment,
  InstanceProfile,
  Memo,
  PersonalAccessToken,
  Reaction,
  User,
  UserStats,
  Visibility,
} from "./types.ts"
import { resolveRequestUrl } from "./url.ts"

export class ApiError extends Error {
  readonly status: number
  readonly code: number | null
  readonly kind: "unauthorized" | "forbidden" | "unreachable" | "invalid" | "server"

  constructor(kind: ApiError["kind"], message: string, status = 0, code: number | null = null) {
    super(message)
    this.name = "ApiError"
    this.kind = kind
    this.status = status
    this.code = code
  }
}

type Query = Record<string, string | number | boolean | undefined | null>

function kindFor(status: number, code: number | null): ApiError["kind"] {
  if (status === 401 || code === 16) return "unauthorized"
  if (status === 403 || code === 7) return "forbidden"
  if (status === 400 || code === 3) return "invalid"
  return "server"
}

export function friendlyError(error: unknown, context: "signin" | "load" | "save"): string {
  if (error instanceof ApiError) {
    if (error.kind === "unreachable") {
      return "Can't reach the server. Check the address and your connection."
    }
    if (error.kind === "unauthorized") {
      return context === "signin"
        ? "That sign-in was rejected. Check the username, password, or access token."
        : "This sign-in is no longer valid."
    }
    if (error.kind === "forbidden" && context !== "signin") {
      return "You don't have permission to do that."
    }
    const msg = error.message
    if (msg && msg.length < 180 && !/ERROR:|exception|stack|\n\s*\|/i.test(msg)) {
      return msg
    }
  }
  if (context === "save") return "The server didn't accept that change."
  if (context === "signin") return "Couldn't sign in."
  return "Couldn't load memos."
}

export class MemosClient {
  readonly server: string
  readonly #token: string | null

  constructor(server: string, token: string | null) {
    this.server = server
    this.#token = token
  }

  withToken(token: string): MemosClient {
    return new MemosClient(this.server, token)
  }

  profile(): Promise<InstanceProfile> {
    return this.request("GET", "/api/instance/profile")
  }

  generalSetting(): Promise<{ generalSetting?: { weekStartDayOffset?: number; disallowUserRegistration?: boolean } }> {
    return this.request("GET", "/api/instance/settings/GENERAL")
  }

  getMemo(name: string): Promise<Memo> {
    return this.request("GET", `/api/${name}`)
  }

  signIn(username: string, password: string): Promise<{ user: User; accessToken: string; accessTokenExpireTime?: string }> {
    return this.request("POST", "/api/auth/signin", {
      body: { passwordCredentials: { username, password } },
    })
  }

  me(): Promise<{ user: User }> {
    return this.request("GET", "/api/auth/me")
  }

  signOut(): Promise<void> {
    return this.request("POST", "/api/auth/signout", { body: {} })
  }

  createPersonalAccessToken(parent: string, description: string): Promise<{ personalAccessToken: PersonalAccessToken; token: string }> {
    return this.request("POST", `/api/${parent}/personalAccessTokens`, {
      body: { parent, description, expiresInDays: 0 },
    })
  }

  deletePersonalAccessToken(name: string): Promise<void> {
    return this.request("DELETE", `/api/${name}`)
  }

  listMemos(opts: { pageSize: number; pageToken?: string; filter?: string; orderBy?: string }): Promise<{ memos: Memo[]; nextPageToken: string }> {
    return this.request("GET", "/api/memos", {
      query: {
        pageSize: opts.pageSize,
        pageToken: opts.pageToken || undefined,
        filter: opts.filter || undefined,
        orderBy: opts.orderBy || "pinned desc, create_time desc",
      },
    })
  }

  createMemo(memo: { content: string; visibility: Visibility; createTime?: string; attachments?: Attachment[] }): Promise<Memo> {
    return this.request("POST", "/api/memos", { body: memo })
  }

  updateMemo(name: string, memo: Partial<Memo> & { name: string }, updateMask: string): Promise<Memo> {
    const id = name.slice("memos/".length)
    return this.request("PATCH", `/api/memos/${encodeURIComponent(id)}`, {
      query: { updateMask },
      body: memo,
    })
  }

  deleteMemo(name: string): Promise<void> {
    const id = name.slice("memos/".length)
    return this.request("DELETE", `/api/memos/${encodeURIComponent(id)}`)
  }

  listMemoComments(memoName: string, opts: { pageSize?: number; pageToken?: string } = {}): Promise<{ comments?: Memo[]; nextPageToken?: string }> {
    const id = memoName.slice("memos/".length)
    return this.request("GET", `/api/memos/${encodeURIComponent(id)}/comments`, {
      query: { pageSize: opts.pageSize, pageToken: opts.pageToken || undefined },
    })
  }

  createMemoComment(memoName: string, comment: { content: string; visibility: Visibility }): Promise<Memo> {
    const id = memoName.slice("memos/".length)
    return this.request("POST", `/api/memos/${encodeURIComponent(id)}/comments`, {
      body: { content: comment.content, visibility: comment.visibility },
    })
  }

  upsertReaction(memoName: string, reactionType: string): Promise<Reaction> {
    const id = memoName.slice("memos/".length)
    return this.request("POST", `/api/memos/${encodeURIComponent(id)}/reactions`, {
      body: { parent: memoName, reaction: { reactionType } },
    })
  }

  deleteReaction(name: string): Promise<void> {
    return this.request("DELETE", `/api/${name}`)
  }

  setAttachments(name: string, attachments: Attachment[]): Promise<void> {
    return this.request("PATCH", `/api/${name}/attachments`, {
      body: { name, attachments },
    })
  }

  createAttachment(input: { filename: string; type: string; content: string }): Promise<Attachment> {
    return this.request("POST", "/api/attachments", { body: input })
  }

  listStats(filter?: string): Promise<{ userStats: UserStats[] }> {
    return this.request("GET", "/api/users/-/stats", { query: { filter: filter || undefined } })
  }

  batchGetUsers(names: string[]): Promise<{ users: User[] }> {
    return this.request("POST", "/api/users:batchGet", { body: { names } })
  }

  updateUser(name: string, user: Partial<User> & { name: string }, updateMask: string): Promise<User> {
    const id = name.slice("users/".length)
    return this.request("PATCH", `/api/users/${encodeURIComponent(id)}`, {
      query: { updateMask },
      body: user,
    })
  }

  async fetchBinary(path: string): Promise<{ blob: Blob; type: string }> {
    const url = resolveRequestUrl(this.server, path)
    const headers: Record<string, string> = {}
    if (this.#token) headers.Authorization = `Bearer ${this.#token}`
    if (Capacitor.isNativePlatform() && /^https:\/\//.test(url)) {
      try {
        const response = await CapacitorHttp.get({ url, headers, responseType: "blob" })
        if (response.status >= 400) throw new ApiError(kindFor(response.status, null), "Couldn't load the file.", response.status)
        const headerType = headerValue(response.headers, "content-type") || "application/octet-stream"
        return { blob: base64ToBlob(String(response.data ?? ""), headerType), type: headerType.split(";")[0] || headerType }
      } catch (error) {
        if (error instanceof ApiError) throw error
        throw new ApiError("unreachable", "Can't reach the server.")
      }
    }
    let response: Response
    try {
      response = await fetch(url, { headers, credentials: "omit" })
    } catch {
      throw new ApiError("unreachable", "Can't reach the server.")
    }
    if (!response.ok) {
      throw new ApiError(kindFor(response.status, null), "Couldn't load the file.", response.status)
    }
    const blob = await response.blob()
    const type = blob.type || response.headers.get("content-type") || "application/octet-stream"
    return { blob, type }
  }

  private async request<T>(method: string, path: string, opts: { query?: Query; body?: unknown } = {}): Promise<T> {
    const url = new URL(resolveRequestUrl(this.server, path), windowLocation())
    if (opts.query) {
      for (const [key, value] of Object.entries(opts.query)) {
        if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value))
      }
    }
    const headers: Record<string, string> = { Accept: "application/json" }
    if (this.#token) headers.Authorization = `Bearer ${this.#token}`
    let body: string | undefined
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json"
      body = JSON.stringify(opts.body)
    }
    let response: Response
    try {
      response = await fetch(url.toString(), { method, headers, body, credentials: "omit" })
    } catch {
      throw new ApiError("unreachable", "Can't reach the server.")
    }
    const text = await response.text()
    let parsed: unknown = null
    if (text) {
      try {
        parsed = JSON.parse(text) as unknown
      } catch {
        parsed = text
      }
    }
    if (!response.ok) {
      const record = parsed && typeof parsed === "object" ? (parsed as { code?: number; message?: string }) : {}
      const code = typeof record.code === "number" ? record.code : null
      const message = typeof record.message === "string" && record.message ? record.message : `Request failed (${response.status})`
      throw new ApiError(kindFor(response.status, code), message, response.status, code)
    }
    return (parsed ?? {}) as T
  }
}

function windowLocation(): string {
  if (typeof window === "undefined") return "http://localhost"
  return window.location.origin
}

function headerValue(headers: Record<string, string> | undefined, name: string): string {
  if (!headers) return ""
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name)
  return found?.[1] ?? ""
}

function base64ToBlob(value: string, type: string): Blob {
  const cleaned = value.replace(/\s/g, "")
  const binary = atob(cleaned)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type: type.split(";")[0] || "application/octet-stream" })
}
