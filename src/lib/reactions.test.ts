import { describe, expect, it } from "vitest"
import type { Memo, Reaction } from "../api/types.ts"
import { canReactTo, commitReactionToggle, isEmojiReaction, optimisticReactions, reactionRows } from "./reactions.ts"

const me = "users/ada"
const other = "users/bea"

function reaction(partial: Partial<Reaction> & { creator: string; reactionType: string }): Reaction {
  return {
    name: partial.name ?? `${partial.creator === me ? "memos/m/reactions/1" : "memos/m/reactions/2"}`,
    creator: partial.creator,
    reactionType: partial.reactionType,
    createTime: partial.createTime ?? "2026-11-09T00:00:00Z",
  }
}

function memo(partial: Partial<Memo> = {}): Memo {
  return {
    name: partial.name ?? "memos/m",
    creator: partial.creator ?? other,
    content: "",
    visibility: "PUBLIC",
    state: partial.state ?? "NORMAL",
    pinned: false,
    attachments: [],
    tags: [],
    snippet: "",
    createTime: "2026-11-09T00:00:00Z",
    updateTime: "2026-11-09T00:00:00Z",
    reactions: partial.reactions ?? [],
    pending: partial.pending,
  }
}

describe("reaction rows", () => {
  it("counts reactions and marks only the signed-in user's selection", () => {
    const rows = reactionRows(
      [
        reaction({ creator: other, reactionType: "👍", name: "memos/m/reactions/2" }),
        reaction({ creator: me, reactionType: "👍", name: "memos/m/reactions/1" }),
        reaction({ creator: other, reactionType: "👀", name: "memos/m/reactions/3" }),
      ],
      me,
      true,
    )
    const thumb = rows.find((row) => row.type === "👍")
    const eyes = rows.find((row) => row.type === "👀")
    expect(thumb).toEqual({ type: "👍", count: 2, mine: true })
    expect(eyes).toEqual({ type: "👀", count: 1, mine: false })
    expect(rows.find((row) => row.type === "❤️")?.count).toBe(0)
  })

  it("hides the add set on a memo the user cannot react to", () => {
    expect(reactionRows([], me, false)).toEqual([])
    expect(reactionRows([reaction({ creator: other, reactionType: "👍" })], me, false)).toEqual([
      { type: "👍", count: 1, mine: false },
    ])
  })
})

describe("who can react", () => {
  it("allows another person's readable memo and refuses own, archived, and unsaved memos", () => {
    expect(canReactTo(memo(), me)).toBe(true)
    expect(canReactTo(memo({ creator: me }), me)).toBe(false)
    expect(canReactTo(memo({ state: "ARCHIVED" }), me)).toBe(false)
    expect(canReactTo(memo({ pending: true }), me)).toBe(false)
    expect(canReactTo(memo({ name: "local/1" }), me)).toBe(false)
  })
})

describe("keycap reactions", () => {
  it("accepts keycaps and the information mark, and still refuses plain text", () => {
    for (const emoji of ["#️⃣", "*️⃣", "0️⃣", "1️⃣", "9️⃣", "ℹ️"]) {
      expect(isEmojiReaction(emoji)).toBe(true)
    }
    expect(isEmojiReaction("wow")).toBe(false)
    expect(isEmojiReaction("1")).toBe(false)
    expect(isEmojiReaction("#")).toBe(false)
  })

  it("adds and removes a keycap the web client already stored", async () => {
    const calls: string[] = []
    const client = {
      upsertReaction: async (name: string, type: string) => {
        calls.push(`upsert ${name} ${type}`)
        return reaction({ creator: me, reactionType: type, name: "memos/m/reactions/8" })
      },
      deleteReaction: async (name: string) => {
        calls.push(`delete ${name}`)
      },
    }
    const added = await commitReactionToggle(client, memo(), me, "1️⃣")
    expect(added[0]?.reactionType).toBe("1️⃣")
    const mine = reaction({ creator: me, reactionType: "1️⃣", name: "memos/m/reactions/8" })
    const removed = await commitReactionToggle(client, memo({ reactions: [mine] }), me, "1️⃣")
    expect(removed).toEqual([])
    expect(calls).toEqual(["upsert memos/m 1️⃣", "delete memos/m/reactions/8"])
  })
})

describe("custom emoji", () => {
  it("uses the saved presets and still shows someone else's emoji", () => {
    const rows = reactionRows(
      [reaction({ creator: other, reactionType: "🌙", name: "memos/m/reactions/9" })],
      me,
      true,
      ["👍", "🔥"],
    )
    expect(rows.map((row) => row.type)).toEqual(["👍", "🔥", "🌙"])
  })

  it("sends a custom emoji and refuses a word", async () => {
    const calls: string[] = []
    const client = {
      upsertReaction: async (name: string, type: string) => {
        calls.push(`${name} ${type}`)
        return reaction({ creator: me, reactionType: type, name: "memos/m/reactions/9" })
      },
      deleteReaction: async () => undefined,
    }
    const saved = await commitReactionToggle(client, memo(), me, "🌙")
    expect(calls).toEqual(["memos/m 🌙"])
    expect(saved[0]?.reactionType).toBe("🌙")
    await expect(commitReactionToggle(client, memo(), me, "wow")).rejects.toThrow(/emoji/i)
  })
})

describe("reaction toggle", () => {
  it("adds a reaction without removing anyone else's", async () => {
    const calls: string[] = []
    const existing = reaction({ creator: other, reactionType: "👍", name: "memos/m/reactions/2" })
    const saved = reaction({ creator: me, reactionType: "❤️", name: "memos/m/reactions/9" })
    const next = await commitReactionToggle(
      {
        upsertReaction: async (name, type) => {
          calls.push(`upsert ${name} ${type}`)
          return saved
        },
        deleteReaction: async (name) => {
          calls.push(`delete ${name}`)
        },
      },
      memo({ reactions: [existing] }),
      me,
      "❤️",
    )
    expect(calls).toEqual(["upsert memos/m ❤️"])
    expect(next).toEqual([existing, saved])
  })

  it("removes only the signed-in user's reaction", async () => {
    const calls: string[] = []
    const theirs = reaction({ creator: other, reactionType: "👍", name: "memos/m/reactions/2" })
    const mine = reaction({ creator: me, reactionType: "👍", name: "memos/m/reactions/1" })
    const next = await commitReactionToggle(
      {
        upsertReaction: async () => {
          throw new Error("upsert")
        },
        deleteReaction: async (name) => {
          calls.push(name)
        },
      },
      memo({ reactions: [theirs, mine] }),
      me,
      "👍",
    )
    expect(calls).toEqual(["memos/m/reactions/1"])
    expect(next).toEqual([theirs])
    expect(optimisticReactions([theirs, mine], me, "👍")).toEqual([theirs])
  })

  it("does not call the server for a memo the user cannot react to", async () => {
    const calls: string[] = []
    const client = {
      upsertReaction: async () => {
        calls.push("upsert")
        return reaction({ creator: me, reactionType: "👍" })
      },
      deleteReaction: async () => {
        calls.push("delete")
      },
    }
    await expect(commitReactionToggle(client, memo({ creator: me }), me, "👍")).rejects.toThrow(/can't react/i)
    await expect(commitReactionToggle(client, memo(), me, "👍")).resolves.toHaveLength(1)
    const nameless = reaction({ creator: me, reactionType: "👍", name: "" })
    await expect(commitReactionToggle(client, memo({ reactions: [nameless] }), me, "👍")).rejects.toThrow(/remove/i)
    expect(calls).toEqual(["upsert"])
  })

  it("leaves the previous reactions in place when the server rejects the change", async () => {
    const current = [reaction({ creator: other, reactionType: "👍", name: "memos/m/reactions/2" })]
    const client = {
      upsertReaction: async () => {
        throw Object.assign(new Error("permission denied"), { status: 403 })
      },
      deleteReaction: async () => {
        throw new Error("delete")
      },
    }
    await expect(commitReactionToggle(client, memo({ reactions: current }), me, "👍")).rejects.toThrow(/permission denied/)
    expect(current).toHaveLength(1)
    expect(current[0]?.creator).toBe(other)
  })
})
