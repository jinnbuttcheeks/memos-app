import { afterEach, describe, expect, it, vi } from "vitest"
import { MemosClient } from "./client.ts"

const server = "https://memo.example.com"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("create memo date", () => {
  it("sends createTime and does not send displayTime", async () => {
    const createTime = "2026-11-05T05:30:00Z"
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          name: "memos/9",
          creator: "users/ada",
          content: "Held day",
          visibility: "PRIVATE",
          state: "NORMAL",
          pinned: false,
          createTime,
          updateTime: createTime,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    )
    vi.stubGlobal("fetch", fetchMock)
    const saved = await new MemosClient(server, "token").createMemo({
      content: "Held day",
      visibility: "PRIVATE",
      createTime,
    })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(String(url)).toBe(`${server}/api/memos`)
    expect(init.method).toBe("POST")
    expect(body).toEqual({ content: "Held day", visibility: "PRIVATE", createTime })
    expect(body.displayTime).toBeUndefined()
    expect(body.display_time).toBeUndefined()
    expect(saved.createTime).toBe(createTime)
  })
})
