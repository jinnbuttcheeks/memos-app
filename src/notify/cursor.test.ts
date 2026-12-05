import { describe, expect, it } from "vitest"
import { nextCursor } from "./cursor.ts"

describe("nextCursor", () => {
  it("picks the newest memo and does not move backward", () => {
    const first = nextCursor(null, [
      { name: "memos/a", createTime: "2026-11-08T00:00:00Z" },
      { name: "memos/b", createTime: "2026-11-08T02:00:00Z" },
    ])
    expect(first).toEqual({ name: "memos/b", createTime: "2026-11-08T02:00:00Z" })
    const stuck = nextCursor(first, [{ name: "memos/a", createTime: "2026-11-07T00:00:00Z" }])
    expect(stuck).toEqual(first)
  })
})
