import { describe, expect, it, vi } from "vitest"
import { measureTabRow, parkVirtualizer, resetStageScroll } from "./tabScroll.ts"

function stage() {
  const scroller = {
    scrollTop: 480,
    clientHeight: 700,
    dataset: {} as Record<string, string>,
    style: {} as Record<string, string>,
    classList: { contains: (name: string) => name === "scroller" },
    events: [] as string[],
    dispatchEvent(event: Event) {
      this.events.push(event.type)
      return true
    },
  }
  const node = {
    hidden: true,
    style: {} as Record<string, string>,
    scroller,
    querySelector(selector: string) {
      return selector === ".scroller" ? scroller : null
    },
  }
  return node
}

describe("tab scroll reset", () => {
  it("parks a tab again after the first reset, for both a later swipe and a later tap", () => {
    const feed = stage()
    resetStageScroll(feed as unknown as HTMLElement)
    expect(feed.scroller.scrollTop).toBe(0)
    feed.scroller.scrollTop = 1413
    resetStageScroll(feed as unknown as HTMLElement)
    expect(feed.scroller.scrollTop).toBe(0)
  })

  it("keeps a measured row height when the stage is hidden and reports 0", () => {
    const instance = {
      options: {
        horizontal: false,
        getItemKey: (index: number) => `memos/${index}`,
        estimateSize: () => 220,
      },
      indexFromElement: () => 3,
      itemSizeCache: new Map<string, number>([["memos/3", 157]]),
    }
    const element = { offsetHeight: 0, offsetWidth: 0 }
    expect(measureTabRow(element, { borderBoxSize: [{ blockSize: 0, inlineSize: 0 }] }, instance)).toBe(157)
    expect(measureTabRow(element, { borderBoxSize: [{ blockSize: 180, inlineSize: 390 }] }, instance)).toBe(180)
  })

  it("scrolls the virtualizer to 0 without clearing its measurements", () => {
    const scroller = {
      scrollTop: 900,
      clientHeight: 700,
      isConnected: true,
      dataset: {} as Record<string, string>,
      ownerDocument: { defaultView: { requestAnimationFrame: () => 0 } },
    }
    const virtualizer = { scrollToOffset: vi.fn(), measure: vi.fn() }
    parkVirtualizer(scroller as unknown as HTMLElement, virtualizer)
    expect(virtualizer.scrollToOffset).toHaveBeenCalledWith(0)
    expect(scroller.scrollTop).toBe(0)
    expect(virtualizer.measure).not.toHaveBeenCalled()
  })
})
