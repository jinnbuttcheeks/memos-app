import { describe, expect, it } from "vitest"
import { bucketTimestamps, dayKey, dayRangeIso, monthCells } from "./calendar.ts"

describe("calendar days", () => {
  it("buckets timestamps in the requested time zone", () => {
    const counts = bucketTimestamps(["2026-03-16T03:30:00Z", "2026-03-15T15:00:00Z"], "America/New_York")
    expect(counts.get("2026-03-15")).toBe(2)
    expect(dayKey("2026-03-16T03:30:00Z", "UTC")).toBe("2026-03-16")
  })

  it("builds a UTC day range the filter can use", () => {
    expect(dayRangeIso("2026-03-15", "UTC")).toEqual({
      start: "2026-03-15T00:00:00Z",
      end: "2026-03-16T00:00:00Z",
    })
  })

  it("pads the month grid to full weeks", () => {
    const cells = monthCells(2026, 10, 0)
    expect(cells).toHaveLength(42)
    expect(cells.filter((cell) => cell.inMonth)).toHaveLength(30)
    expect(cells.find((cell) => cell.key === "2026-11-01")?.inMonth).toBe(true)
  })
})
