import { describe, expect, it } from "vitest"
import { beginPress, cancelPress, movePress, pressOutcome, releasePress, selectionLocked, tickPress } from "./press.ts"

describe("long press", () => {
  it("fires after the delay and not before", () => {
    const press = beginPress(0, 0, 0)
    expect(tickPress(press, 449).phase).toBe("pending")
    expect(tickPress(press, 450).phase).toBe("fired")
  })

  it("cancels when the finger moves more than 10px", () => {
    const press = beginPress(0, 0, 0)
    expect(movePress(press, 6, 8).phase).toBe("pending")
    const moved = movePress(press, 0, 11)
    expect(moved.phase).toBe("cancelled")
    expect(tickPress(moved, 800).phase).toBe("cancelled")
  })

  it("opens the composer on a hold, selects on a tap, and ignores a swipe", () => {
    const held = tickPress(beginPress(0, 0, 0), 450)
    expect(pressOutcome(held)).toBe("compose")
    const tap = releasePress(beginPress(0, 0, 0))
    expect(pressOutcome(tap)).toBe("select")
    const swipe = movePress(beginPress(0, 0, 0), 24, 2)
    expect(swipe.reason).toBe("move")
    expect(pressOutcome(swipe)).toBe("ignore")
    expect(pressOutcome(tickPress(swipe, 450))).toBe("ignore")
    expect(pressOutcome(tickPress(cancelPress(beginPress(0, 0, 0)), 450))).toBe("ignore")
  })

  it("locks selection only until the finger lifts after a hold", () => {
    expect(selectionLocked(false, false)).toBe(false)
    expect(selectionLocked(true, false)).toBe(true)
    expect(selectionLocked(true, true)).toBe(false)
  })

  it("cancels when released early", () => {
    const press = beginPress(20, 20, 100)
    const released = releasePress(press)
    expect(released.phase).toBe("cancelled")
    expect(tickPress(released, 900).phase).toBe("cancelled")
  })
})
