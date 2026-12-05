import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError, MemosClient } from "./client.ts"

const server = "https://memo.example.com"
const token = "test-token"

afterEach(() => {
  vi.unstubAllGlobals()
})

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

describe("reaction requests", () => {
  it("sends the bearer token and only the reaction type when adding", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        name: "memos/abc/reactions/4",
        creator: "users/ada",
        reactionType: "👍",
        createTime: "2026-11-09T00:00:00Z",
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    const client = new MemosClient(server, token)
    const saved = await client.upsertReaction("memos/abc", "👍")
    expect(saved.name).toBe("memos/abc/reactions/4")
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(url)).toBe(`${server}/api/memos/abc/reactions`)
    expect(init.method).toBe("POST")
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${token}`)
    expect(JSON.parse(String(init.body))).toEqual({ parent: "memos/abc", reaction: { reactionType: "👍" } })
  })

  it("deletes by the reaction resource name and does not send a body", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, {}))
    vi.stubGlobal("fetch", fetchMock)
    const client = new MemosClient(server, token)
    await client.deleteReaction("memos/abc/reactions/4")
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(url)).toBe(`${server}/api/memos/abc/reactions/4`)
    expect(init.method).toBe("DELETE")
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${token}`)
    expect(init.body).toBeUndefined()
  })

  it("reports a forbidden reaction change as an API error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(403, { code: 7, message: "permission denied" })))
    const client = new MemosClient(server, token)
    await expect(client.upsertReaction("memos/abc", "👍")).rejects.toMatchObject({
      name: "ApiError",
      kind: "forbidden",
      status: 403,
    } satisfies Partial<ApiError>)
  })
})
