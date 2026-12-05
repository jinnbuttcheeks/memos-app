import { describe, expect, it } from "vitest"
import { dayKey } from "./calendar.ts"
import { datePillLabel, joinLocal, memoCreateTime, memoTimeOnDay, postingChipLabel, sameMemoDay, splitLocal } from "./datetime.ts"

describe("composer dates", () => {
  it("labels today and keeps the local clock time", () => {
    const now = new Date(2026, 10, 8, 17, 5)
    expect(datePillLabel(now, now)).toBe(
      `Today · ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(now)}`,
    )
    const parts = splitLocal(now)
    expect(joinLocal(parts.date, parts.time).getTime()).toBe(now.getTime())
  })

  it("serializes createTime as UTC RFC3339", () => {
    const local = new Date(2025, 0, 2, 8, 0, 0)
    expect(memoCreateTime(local)).toBe(local.toISOString().replace(/\.\d{3}Z$/, "Z"))
  })

  it("keeps a held day on that Chicago date at both ends of the day", () => {
    const zone = "America/Chicago"
    const late = memoTimeOnDay("2026-11-04", new Date("2026-11-10T05:30:00Z"), zone)
    const early = memoTimeOnDay("2026-11-04", new Date("2026-11-10T06:30:00Z"), zone)
    expect(memoCreateTime(late)).toBe("2026-11-05T05:30:00Z")
    expect(memoCreateTime(early)).toBe("2026-11-04T06:30:00Z")
    expect(dayKey(memoCreateTime(late), zone)).toBe("2026-11-04")
    expect(dayKey(memoCreateTime(early), zone)).toBe("2026-11-04")
    expect(dayKey("2026-11-04T00:00:00Z", zone)).toBe("2026-11-03")
    expect(sameMemoDay(memoCreateTime(late), "2026-11-05T05:30:45Z", zone)).toBe(true)
    expect(sameMemoDay(memoCreateTime(late), "2026-11-10T18:00:00Z", zone)).toBe(false)
    expect(postingChipLabel(new Date(2026, 10, 4, 12, 0, 0))).toBe("Posting to Wed, Nov 4")
  })
})
