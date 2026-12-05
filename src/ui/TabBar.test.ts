import { describe, expect, it } from "vitest"
import { tabPress } from "./TabBar.tsx"

describe("tab re-tap", () => {
  it("scrolls the current page, smoothly unless motion is reduced", () => {
    expect(tabPress("feed", "feed", false)).toEqual({ scroll: "smooth" })
    expect(tabPress("calendar", "calendar", true)).toEqual({ scroll: "auto" })
    expect(tabPress("mine", "mine", false).scroll).toBe("smooth")
    expect(tabPress("settings", "settings", true).scroll).toBe("auto")
  })

  it("switches when the tapped tab is a different one", () => {
    expect(tabPress("feed", "calendar", false)).toEqual({ scroll: null })
    expect(tabPress("settings", "mine", true)).toEqual({ scroll: null })
  })
})
