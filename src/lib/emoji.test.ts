import { describe, expect, it } from "vitest"
import { EMOJI_GROUPS, readRecent, rememberEmoji, searchEmoji, writeRecent } from "./emoji.ts"

describe("recent emoji", () => {
  it("puts the newest emoji first and drops duplicates", () => {
    expect(rememberEmoji(["👍", "❤️"], "🌙")).toEqual(["🌙", "👍", "❤️"])
    expect(rememberEmoji(["🌙", "👍", "❤️"], "👍")).toEqual(["👍", "🌙", "❤️"])
    const capped = rememberEmoji(["👍", "❤️", "😄"], "🌙", 3)
    expect(capped).toEqual(["🌙", "👍", "❤️"])
    expect(capped).toHaveLength(3)
  })

  it("persists the recent row and drops anything that is not an emoji", () => {
    const memory = new Map<string, string>()
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value)
      },
    }
    writeRecent(["🌙", "👍"], storage)
    expect(readRecent(storage)).toEqual(["🌙", "👍"])
    writeRecent(["not emoji", "🔥"], storage)
    expect(readRecent(storage)).toEqual(["🔥"])
  })
})

describe("emoji search", () => {
  it("finds an emoji by name across categories", () => {
    expect(EMOJI_GROUPS.length).toBeGreaterThan(5)
    expect(EMOJI_GROUPS.some((group) => group.id === "flags")).toBe(true)
    const found = searchEmoji("moon")
    expect(found.some((item) => item.emoji === "🌙")).toBe(true)
    expect(searchEmoji("")).toEqual([])
    expect(searchEmoji("zzzznotanemoji")).toEqual([])
  })
})
