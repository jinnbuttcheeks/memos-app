import { describe, expect, it } from "vitest"
import { buildMemoFilter, celString } from "./filters.ts"

describe("memo filters", () => {
  it("escapes quotes in tag names", () => {
    expect(celString('say "hi"')).toBe('"say \\"hi\\""')
    expect(buildMemoFilter({ tag: 'say "hi"' })).toBe('"say \\"hi\\"" in tags')
  })

  it("combines author, tag, and a day range", () => {
    expect(
      buildMemoFilter({
        creator: "users/ada",
        tag: "garden",
        start: "2026-03-15T00:00:00Z",
        end: "2026-03-16T00:00:00Z",
      }),
    ).toBe(
      'creator == "users/ada" && "garden" in tags && created_ts >= timestamp("2026-03-15T00:00:00Z") && created_ts < timestamp("2026-03-16T00:00:00Z")',
    )
  })

  it("rejects a creator that is not a user resource", () => {
    expect(() => buildMemoFilter({ creator: "ada" })).toThrow(/author/i)
  })
})
