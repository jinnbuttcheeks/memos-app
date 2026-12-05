import { describe, expect, it } from "vitest"
import { lockSwipeAxis, monthSwipe, pullNotice, rubberband, tabSwipeAxis, tabSwipeBlockedByScroll, tabSwipeCommit, tabSwipeOffset, tabSwipePosition, tabSwipeVelocity } from "./motion.ts"

describe("month swipe", () => {
  it("ignores a vertical scroll that drifts sideways", () => {
    expect(lockSwipeAxis(6, 4)).toBe("none")
    expect(lockSwipeAxis(8, 40)).toBe("y")
    expect(lockSwipeAxis(40, 8)).toBe("x")
    expect(monthSwipe(48, 228, 1800, 390)).toBe(0)
    expect(monthSwipe(-18, 240, -900, 390)).toBe(0)
  })

  it("changes month only for a clearly horizontal swipe", () => {
    expect(monthSwipe(-140, 16, -200, 390)).toBe(1)
    expect(monthSwipe(130, 10, 120, 360)).toBe(-1)
    expect(monthSwipe(-20, 4, -1200, 390)).toBe(0)
  })
})

describe("tab swipe", () => {
  it("commits a deliberate horizontal drag of at least 24px", () => {
    expect(tabSwipeCommit(-120, 8, 0, 4)).toBe(1)
    expect(tabSwipeCommit(110, 6, 2, 4)).toBe(-1)
    expect(tabSwipeCommit(-30, 4, 1, 4)).toBe(1)
  })

  it("stays put for a tiny flick, a shallow diagonal, and the ends of the bar", () => {
    expect(tabSwipeCommit(-18, 1, 0, 4)).toBe(0)
    expect(tabSwipeCommit(-48, 30, 1, 4)).toBe(0)
    expect(tabSwipeCommit(-20, 0, 1, 4)).toBe(0)
    expect(tabSwipeCommit(140, 8, 0, 4)).toBe(0)
    expect(tabSwipeCommit(-140, 8, 3, 4)).toBe(0)
  })

  it("engages only after a clearly horizontal drag", () => {
    expect(tabSwipeAxis(14, 2)).toBe("none")
    expect(tabSwipeAxis(20, 16)).toBe("none")
    expect(tabSwipeAxis(24, 8)).toBe("x")
    expect(tabSwipeAxis(8, 30)).toBe("y")
    expect(tabSwipeAxis(40, 40)).toBe("y")
  })

  it("ignores a touch that starts while scrolling or just after it", () => {
    expect(tabSwipeBlockedByScroll(0)).toBe(true)
    expect(tabSwipeBlockedByScroll(100)).toBe(true)
    expect(tabSwipeBlockedByScroll(139)).toBe(true)
    expect(tabSwipeBlockedByScroll(249)).toBe(true)
    expect(tabSwipeBlockedByScroll(250)).toBe(false)
    expect(tabSwipeBlockedByScroll(Number.POSITIVE_INFINITY)).toBe(false)
  })

  it("reads fling velocity only from the horizontal phase", () => {
    expect(tabSwipeVelocity([])).toBe(0)
    expect(tabSwipeVelocity([{ t: 0, x: 0 }])).toBe(0)
    expect(tabSwipeVelocity([{ t: 0, x: 100 }, { t: 16, x: 148 }])).toBeCloseTo(3000)
  })

  it("rubber-bands at the first and last tab instead of wrapping", () => {
    expect(tabSwipeOffset(80, 390, 0, 4)).toBeLessThan(80)
    expect(tabSwipeOffset(80, 390, 0, 4)).toBeGreaterThan(0)
    expect(tabSwipeOffset(-80, 390, 3, 4)).toBeGreaterThan(-80)
    expect(tabSwipeOffset(-80, 390, 1, 4)).toBe(-80)
    expect(tabSwipePosition(-120, -40, 390, 1, 4)).toBe(-160)
    expect(tabSwipePosition(20, 30, 390, 0, 4)).toBeLessThan(50)
  })
})

describe("pull notice", () => {
  it("keeps the refresh banner thresholds", () => {
    expect(pullNotice(8)).toBeNull()
    expect(pullNotice(8.01)).toBe("pull")
    expect(pullNotice(64)).toBe("pull")
    expect(pullNotice(64.01)).toBe("release")
  })

  it("updates the banner only when the notice changes", () => {
    let notice: ReturnType<typeof pullNotice> = null
    let updates = 0
    for (let step = 1; step <= 60; step += 1) {
      const next = pullNotice(rubberband((400 * step) / 60, 180))
      if (next !== notice) {
        notice = next
        updates += 1
      }
    }
    expect(updates).toBe(2)
    expect(notice).toBe("release")
  })
})
