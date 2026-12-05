import { describe, expect, it } from "vitest"
import type { Memo } from "../api/types.ts"
import { addTag, attachmentPixelSize, canEditMemo, cardVisibilityLabel, mergePage, normalizeMemo, removeTag, replaceMemo, sortMemos } from "./memo.ts"

function memo(partial: Partial<Memo> & { name: string }): Memo {
  return {
    name: partial.name,
    creator: partial.creator ?? "users/ada",
    content: partial.content ?? "",
    visibility: partial.visibility ?? "PRIVATE",
    state: "NORMAL",
    pinned: partial.pinned ?? false,
    attachments: [],
    tags: partial.tags ?? [],
    snippet: "",
    reactions: partial.reactions ?? [],
    createTime: partial.createTime ?? "2026-11-01T00:00:00Z",
    updateTime: partial.updateTime ?? "2026-11-01T00:00:00Z",
  }
}

describe("card visibility", () => {
  it("labels only private and public memos", () => {
    expect(cardVisibilityLabel("PRIVATE")).toBe("Private")
    expect(cardVisibilityLabel("PUBLIC")).toBe("Public")
    expect(cardVisibilityLabel("PROTECTED")).toBeNull()
    expect(cardVisibilityLabel("SPACE")).toBeNull()
  })
})

describe("memo list helpers", () => {
  it("keeps pinned memos ahead of newer ones", () => {
    const sorted = sortMemos([
      memo({ name: "memos/new", createTime: "2026-11-08T00:00:00Z" }),
      memo({ name: "memos/pin", pinned: true, createTime: "2026-01-01T00:00:00Z" }),
    ])
    expect(sorted.map((item) => item.name)).toEqual(["memos/pin", "memos/new"])
  })

  it("appends a page without duplicating names", () => {
    const merged = mergePage([memo({ name: "memos/a" })], [memo({ name: "memos/a" }), memo({ name: "memos/b" })])
    expect(merged.map((item) => item.name)).toEqual(["memos/a", "memos/b"])
  })

  it("rolls a memo back to its previous value", () => {
    const original = memo({ name: "memos/a", visibility: "PRIVATE" })
    const changed = replaceMemo([original], "memos/a", { ...original, visibility: "PUBLIC" })
    expect(changed[0]?.visibility).toBe("PUBLIC")
    const rolled = replaceMemo(changed, "memos/a", original)
    expect(rolled[0]?.visibility).toBe("PRIVATE")
  })

  it("only lets the author edit their own saved memo", () => {
    expect(canEditMemo(memo({ name: "memos/a", creator: "users/ada" }), "users/ada")).toBe(true)
    expect(canEditMemo(memo({ name: "memos/a", creator: "users/bea" }), "users/ada")).toBe(false)
    expect(canEditMemo(memo({ name: "local/1", creator: "users/ada" }), "users/ada")).toBe(false)
  })

  it("reads attachment pixel size from the file url", () => {
    const size = attachmentPixelSize("/file/attachments/abc/shot.jpg", [
      { name: "attachments/abc", filename: "shot.jpg", type: "image/jpeg", mediaMetadata: { width: 4000, height: 3000 } },
    ])
    expect(size).toEqual({ width: 4000, height: 3000 })
  })

  it("keeps reactions returned with a memo and drops blank ones", () => {
    const normalized = normalizeMemo({
      name: "memos/a",
      reactions: [
        { name: "memos/a/reactions/1", creator: "users/bea", reactionType: "👍", createTime: "2026-11-09T00:00:00Z" },
        { name: "", creator: "", reactionType: "❤️", createTime: "" },
      ],
    })
    expect(normalized.reactions).toEqual([
      { name: "memos/a/reactions/1", creator: "users/bea", reactionType: "👍", createTime: "2026-11-09T00:00:00Z" },
    ])
  })

  it("adds and removes hashtags without touching other text", () => {
    expect(addTag("Hello", "garden")).toBe("Hello #garden")
    expect(removeTag("Hello #garden today", "garden")).toBe("Hello today")
  })
})
