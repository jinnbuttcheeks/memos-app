import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import type { Memo, Reaction } from "../api/types.ts"
import { MemoReactions } from "./Reactions.tsx"

function memo(partial: Partial<Memo> = {}): Memo {
  return {
    name: partial.name ?? "memos/m",
    creator: partial.creator ?? "users/bea",
    content: "Hello",
    visibility: "PUBLIC",
    state: "NORMAL",
    pinned: false,
    attachments: [],
    tags: [],
    snippet: "",
    reactions: partial.reactions ?? [],
    createTime: "2026-11-09T00:00:00Z",
    updateTime: "2026-11-09T00:00:00Z",
  }
}

function reaction(creator: string, reactionType: string, name: string): Reaction {
  return { name, creator, reactionType, createTime: "2026-11-09T00:00:00Z" }
}

function render(node: ReturnType<typeof createElement>) {
  return renderToStaticMarkup(node)
}

describe("reaction controls", () => {
  it("shows the emoji set, count, and the signed-in user's selection", () => {
    const html = render(
      createElement(MemoReactions, {
        memo: memo(),
        me: "users/ada",
        reactions: [
          reaction("users/bea", "👍", "memos/m/reactions/2"),
          reaction("users/ada", "👍", "memos/m/reactions/1"),
        ],
        busy: false,
        onToggle: vi.fn(),
      }),
    )
    expect(html).toContain("React with ❤️")
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain(">2<")
    expect(html).toContain("More")
    expect(html.match(/<button/g)?.length).toBe(5)
  })

  it("renders a custom emoji next to the saved presets", () => {
    const html = render(
      createElement(MemoReactions, {
        memo: memo(),
        me: "users/ada",
        reactions: [reaction("users/bea", "🌙", "memos/m/reactions/8")],
        busy: false,
        presets: ["👍", "🔥"],
        onToggle: vi.fn(),
      }),
    )
    expect(html).toContain("🌙")
    expect(html).toContain("More")
    expect(html).not.toContain("❤️")
    expect(html.match(/<button/g)?.length).toBe(4)
  })

  it("shows counts without buttons on the user's own memo", () => {
    const html = render(
      createElement(MemoReactions, {
        memo: memo({ creator: "users/ada" }),
        me: "users/ada",
        reactions: [reaction("users/bea", "👍", "memos/m/reactions/2")],
        busy: false,
        onToggle: vi.fn(),
      }),
    )
    expect(html).not.toContain("<button")
    expect(html).toContain("👍")
    expect(html).toContain(">1<")
  })

  it("marks the row busy so a second tap is disabled", () => {
    const html = render(
      createElement(MemoReactions, {
        memo: memo(),
        me: "users/ada",
        reactions: [],
        busy: true,
        onToggle: vi.fn(),
      }),
    )
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain("disabled")
  })
})
