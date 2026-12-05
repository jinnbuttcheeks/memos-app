import { describe, expect, it } from "vitest"
import type { KeyValueStore } from "../auth/secure.ts"
import { DEFAULT_PREFS, loadUiPrefs, normalizePrefs, saveUiPrefs } from "./prefs.ts"

function memoryStore(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    async get(key) {
      return map.get(key) ?? null
    },
    async set(key, value) {
      map.set(key, value)
    },
    async remove(key) {
      map.delete(key)
    },
  }
}

describe("settings persistence", () => {
  it("round-trips the choices that settings can change", async () => {
    const store = memoryStore()
    const next = normalizePrefs({
      ...DEFAULT_PREFS,
      theme: "dark",
      text: "large",
      accent: "slate",
      density: "compact",
      visibility: "PUBLIC",
      reactions: ["🌙", "👍"],
      motion: "reduce",
      haptics: false,
      confirmDelete: false,
      previewContent: false,
      startTab: "calendar",
      time: "absolute",
      clock: "24",
    })
    await saveUiPrefs(store, next)
    expect(await loadUiPrefs(store)).toEqual(next)
    const raw = [...store.map.values()][0] ?? ""
    expect(raw).toContain("slate")
    expect(raw).toContain("🌙")
  })

  it("keeps a 1.5 theme and fills the new fields", async () => {
    const store = memoryStore()
    await store.set("ui.v1", JSON.stringify({ theme: "dark", text: "large" }))
    const loaded = await loadUiPrefs(store)
    expect(loaded.theme).toBe("dark")
    expect(loaded.text).toBe("large")
    expect(loaded.accent).toBe("ink")
    expect(loaded.density).toBe("comfortable")
    expect(loaded.reactions).toEqual(["👍", "❤️", "😄", "🎉"])
    expect(loaded.haptics).toBe(true)
    expect(loaded.confirmDelete).toBe(true)
    expect(loaded.previewContent).toBe(true)
    expect(loaded.startTab).toBe("feed")
    expect(loaded.time).toBe("relative")
    expect(loaded.clock).toBe("system")
  })

  it("drops unknown values instead of storing them", () => {
    const prefs = normalizePrefs({
      theme: "neon",
      accent: "teal",
      density: "sparse",
      reactions: ["wow", "🔥", "🔥"],
      haptics: "yes",
      startTab: "inbox",
    })
    expect(prefs.theme).toBe("system")
    expect(prefs.accent).toBe("ink")
    expect(prefs.density).toBe("comfortable")
    expect(prefs.reactions).toEqual(["🔥"])
    expect(prefs.haptics).toBe(true)
    expect(prefs.startTab).toBe("feed")
  })

  it("maps the old lavender accents onto the paper set", () => {
    expect(normalizePrefs({ accent: "steel" }).accent).toBe("ink")
    expect(normalizePrefs({ accent: "navy" }).accent).toBe("slate")
    expect(normalizePrefs({ accent: "cornflower" }).accent).toBe("moss")
    expect(normalizePrefs({ accent: "periwinkle" }).accent).toBe("clay")
  })
})
