import { describe, expect, it } from "vitest"
import { previewText } from "./preview.ts"

describe("previewText", () => {
  it("keeps readable text and drops markdown chrome", () => {
    expect(previewText("Hello **world**")).toBe("Hello world")
    expect(previewText("# Title\n\nBody")).toBe("Title Body")
    expect(previewText("See [docs](https://example.com/secret)")).toBe("See docs")
    expect(previewText("Pic ![x](https://example.com/a.png) after")).toBe("Pic after")
    expect(previewText("")).toBe("New memo")
    expect(previewText("   ")).toBe("New memo")
  })

  it("truncates long text", () => {
    const text = previewText("a".repeat(400))
    expect(text).toHaveLength(140)
    expect(text.endsWith("…")).toBe(true)
  })
})
