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

describe("comment requests", () => {
  it("lists comments for a memo and reads the comments field", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        comments: [
          {
            name: "memos/c",
            creator: "users/ada",
            content: "Nice",
            visibility: "PUBLIC",
            parent: "memos/abc",
          },
        ],
        nextPageToken: "",
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    const client = new MemosClient(server, token)
    const page = await client.listMemoComments("memos/abc", { pageSize: 100 })
    expect(page.comments?.[0]?.name).toBe("memos/c")
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(url)).toBe(`${server}/api/memos/abc/comments?pageSize=100`)
    expect(init.method).toBe("GET")
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${token}`)
    expect(init.body).toBeUndefined()
  })

  it("posts the comment memo itself, with visibility, and no parent in the body", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        name: "memos/c",
        creator: "users/ada",
        content: "Nice",
        visibility: "PROTECTED",
        parent: "memos/abc",
        relations: [
          {
            memo: { name: "memos/c" },
            relatedMemo: { name: "memos/abc" },
            type: "COMMENT",
          },
        ],
      }),
    )
    vi.stubGlobal("fetch", fetchMock)
    const client = new MemosClient(server, token)
    const saved = await client.createMemoComment("memos/abc", { content: "Nice", visibility: "PROTECTED" })
    expect(saved.name).toBe("memos/c")
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(url)).toBe(`${server}/api/memos/abc/comments`)
    expect(init.method).toBe("POST")
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${token}`)
    expect(JSON.parse(String(init.body))).toEqual({ content: "Nice", visibility: "PROTECTED" })
  })

  it("reports a forbidden comment as an API error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(403, { code: 7, message: "permission denied" })))
    const client = new MemosClient(server, token)
    await expect(client.createMemoComment("memos/abc", { content: "Nice", visibility: "PUBLIC" })).rejects.toMatchObject({
      name: "ApiError",
      kind: "forbidden",
      status: 403,
    } satisfies Partial<ApiError>)
  })
})
