import { afterEach, describe, expect, it, vi } from "vitest"
import { TAB_IDS, type TabBarHandle, type TabId } from "./TabBar.tsx"
import { bindTabSwipe } from "./bindTabSwipe.ts"

type SpringJob = {
  onUpdate?: (value: number) => void
  onComplete?: () => void
  stopped: boolean
}

const springs: SpringJob[] = []

vi.mock("motion", () => ({
  animate: (_from: number, _to: number, options: { onUpdate?: (value: number) => void; onComplete?: () => void }) => {
    const job: SpringJob = { onUpdate: options.onUpdate, onComplete: options.onComplete, stopped: false }
    springs.push(job)
    return {
      stop() {
        job.stopped = true
      },
    }
  },
}))

class StubElement {
  closest(): StubElement | null {
    return null
  }
}

if (typeof globalThis.Element === "undefined") {
  globalThis.Element = StubElement as unknown as typeof Element
}
if (typeof globalThis.window === "undefined") {
  globalThis.window = { innerWidth: 390 } as Window & typeof globalThis
}

type Listener = (event: Event) => void

class FakeScroller {
  scrollTop = 0
  dataset: Record<string, string> = {}
  style: Record<string, string> = {}
  classList = { contains: (name: string) => name === "scroller" }
  scrollHeight = 900
  clientHeight = 400
  events: string[] = []

  dispatchEvent(event: Event) {
    this.events.push(event.type)
    return true
  }
}

class FakeNode extends StubElement {
  classList = {
    add: (..._names: string[]) => undefined,
    remove: (..._names: string[]) => undefined,
    contains: (name: string) => name === "scroller" && this.scroller !== null,
  }
  style: Record<string, string> = {}
  hidden = false
  dataset: { tab?: string; tabReset?: string } = {}
  clientWidth = 390
  scroller: FakeScroller | null = null
  private listeners = new Map<string, Listener[]>()

  override closest() {
    return null
  }

  addEventListener(type: string, listener: Listener) {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: Listener) {
    const list = this.listeners.get(type) ?? []
    this.listeners.set(type, list.filter((item) => item !== listener))
  }

  querySelector(selector: string) {
    if (selector === ".scroller") return this.scroller
    const id = /data-tab="([^"]+)"/.exec(selector)?.[1]
    return this.stages.find((stage) => stage.dataset.tab === id) ?? null
  }

  stages: FakeNode[] = []

  emit(type: string, event: object) {
    for (const listener of this.listeners.get(type) ?? []) listener(event as Event)
  }
}

function harness(start = 1, reduced = true) {
  const root = new FakeNode()
  let index = start
  root.stages = TAB_IDS.map((id) => {
    const stage = new FakeNode()
    stage.dataset.tab = id
    stage.hidden = id !== TAB_IDS[index]
    stage.scroller = new FakeScroller()
    return stage
  })
  const commits: TabId[] = []
  const follows: number[] = []
  const bar: TabBarHandle = {
    follow: (_from, _to, t) => follows.push(t),
    settle: () => undefined,
  }
  const stop = bindTabSwipe(root as unknown as HTMLElement, {
    reduced: () => reduced,
    blocked: () => false,
    index: () => index,
    reveal: () => undefined,
    commit: (id) => {
      commits.push(id)
      index = TAB_IDS.indexOf(id)
    },
    bar: () => bar,
  })
  const pointer = (type: string, x: number, y: number, timeStamp: number) => {
    root.emit(type, {
      type,
      button: 0,
      clientX: x,
      clientY: y,
      timeStamp,
      pointerId: 1,
      target: root,
      cancelable: true,
      preventDefault: () => undefined,
    })
  }
  return { root, commits, follows, stop, pointer }
}

describe("tab swipe gestures", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("does not engage on a short or shallow diagonal", () => {
    const swipe = harness()
    swipe.pointer("pointerdown", 200, 400, 1000)
    swipe.pointer("pointermove", 215, 402, 1020)
    swipe.pointer("pointerup", 215, 402, 1024)
    expect(swipe.follows).toEqual([])
    swipe.pointer("pointerdown", 200, 400, 2000)
    swipe.pointer("pointermove", 340, 500, 2100)
    swipe.pointer("pointerup", 340, 500, 2110)
    expect(swipe.commits).toEqual([])
    expect(swipe.follows).toEqual([])
    swipe.stop()
  })

  it("commits a deliberate horizontal swipe and a two-sample fling", () => {
    const swipe = harness()
    swipe.pointer("pointerdown", 200, 400, 1000)
    swipe.pointer("pointermove", 80, 408, 1100)
    swipe.pointer("pointerup", 70, 410, 1120)
    expect(swipe.commits).toEqual(["mine"])
    swipe.stop()

    const flung = harness()
    flung.pointer("pointerdown", 200, 400, 1000)
    flung.pointer("pointermove", 184, 402, 1016)
    flung.pointer("pointermove", 140, 404, 1032)
    flung.pointer("pointerup", 140, 404, 1040)
    expect(flung.commits).toEqual(["mine"])
    flung.stop()
  })

  it("does not commit a tiny fast flick", () => {
    const swipe = harness()
    swipe.pointer("pointerdown", 200, 400, 1000)
    swipe.pointer("pointermove", 188, 402, 1008)
    swipe.pointer("pointerup", 188, 402, 1010)
    expect(swipe.commits).toEqual([])
    swipe.stop()
  })

  function emitScroll(root: FakeNode, top: number, at: number) {
    root.emit("scroll", {
      type: "scroll",
      timeStamp: at,
      target: {
        classList: { contains: (name: string) => name === "scroller" },
        scrollTop: top,
        scrollHeight: 900,
        clientHeight: 400,
      },
    })
  }

  it("does not change tabs when the touch starts during a scroll", () => {
    const swipe = harness()
    emitScroll(swipe.root, 40, 5000)
    emitScroll(swipe.root, 80, 5050)
    swipe.pointer("pointerdown", 120, 400, 5150)
    swipe.pointer("pointermove", 280, 408, 5190)
    swipe.pointer("pointerup", 300, 410, 5200)
    expect(swipe.commits).toEqual([])
    swipe.stop()
  })

  it("swipes again once scrolling has been still", () => {
    const swipe = harness()
    emitScroll(swipe.root, 40, 8000)
    emitScroll(swipe.root, 90, 8060)
    swipe.pointer("pointerdown", 200, 400, 8320)
    swipe.pointer("pointermove", 60, 406, 8400)
    swipe.pointer("pointerup", 50, 408, 8420)
    expect(swipe.commits).toEqual(["mine"])
    swipe.stop()
  })

  it("still switches tabs when a scroll event lands during a tab settle", () => {
    springs.length = 0
    const page = harness(0, false)
    swipe(page, 240, 40, 1000)
    emitScroll(page.root, 20, 1100)
    emitScroll(page.root, 60, 1120)
    swipe(page, 240, 40, 1200)
    expect(page.commits).toEqual(["calendar", "mine"])
    page.stop()
  })

  it("never commits on pointercancel", () => {
    const swipe = harness()
    swipe.pointer("pointerdown", 200, 400, 1000)
    swipe.pointer("pointermove", 40, 404, 1100)
    swipe.pointer("pointercancel", 40, 404, 1120)
    expect(swipe.commits).toEqual([])
    swipe.stop()
  })

  function swipe(page: ReturnType<typeof harness>, from: number, to: number, at: number) {
    page.pointer("pointerdown", from, 400, at)
    page.pointer("pointermove", to, 404, at + 40)
    page.pointer("pointerup", to, 408, at + 50)
  }

  it("chains two rapid swipes forward before the first spring settles", () => {
    springs.length = 0
    const page = harness(0, false)
    swipe(page, 240, 40, 1000)
    swipe(page, 240, 40, 1200)
    expect(page.commits).toEqual(["calendar", "mine"])
    const stale = springs[0]
    if (!stale?.stopped) stale?.onComplete?.()
    expect(page.commits).toEqual(["calendar", "mine"])
    page.stop()
  })

  it("chains two rapid swipes back before the first spring settles", () => {
    springs.length = 0
    const page = harness(3, false)
    swipe(page, 40, 240, 1000)
    swipe(page, 40, 240, 1200)
    expect(page.commits).toEqual(["mine", "calendar"])
    page.stop()
  })

  it("keeps the committed tab when a second swipe starts during settle and falls short", () => {
    springs.length = 0
    const page = harness(0, false)
    swipe(page, 240, 40, 1000)
    page.pointer("pointerdown", 200, 400, 1300)
    page.pointer("pointermove", 210, 402, 1340)
    page.pointer("pointerup", 212, 403, 1360)
    expect(page.commits).toEqual(["calendar"])
    springs[0]?.onComplete?.()
    expect(page.commits).toEqual(["calendar"])
    page.stop()
  })

  it("hides the previous page before the settle clears its transform", () => {
    springs.length = 0
    const page = harness(0, false)
    swipe(page, 240, 40, 1000)
    const job = springs.at(-1)
    expect(job).toBeTruthy()
    job?.onUpdate?.(40)
    const feed = page.root.stages[0]!
    const calendar = page.root.stages[1]!
    expect(feed.hidden).toBe(false)
    expect(feed.style.transform).not.toBe("")
    job?.onUpdate?.(0.2)
    expect(feed.hidden).toBe(true)
    expect(feed.style.transform).toBe("")
    expect(calendar.hidden).toBe(false)
    page.stop()
  })

  it("parks the arriving page at the top before it slides in, and the page you left only after it is off-screen", () => {
    const page = harness(0, true)
    const feed = page.root.stages[0]!.scroller!
    const calendar = page.root.stages[1]!.scroller!
    feed.scrollTop = 640
    calendar.scrollTop = 480
    page.pointer("pointerdown", 240, 400, 1000)
    page.pointer("pointermove", 40, 404, 1040)
    expect(feed.scrollTop).toBe(640)
    expect(calendar.scrollTop).toBe(0)
    expect(calendar.events).toContain("tabscrollreset")
    page.pointer("pointerup", 30, 406, 1060)
    expect(page.commits).toEqual(["calendar"])
    expect(feed.scrollTop).toBe(0)
    expect(calendar.scrollTop).toBe(0)
    page.stop()
  })

  it("parks the feed again on the second swipe and the second tab change", () => {
    const page = harness(0, true)
    const feed = page.root.stages[0]!.scroller!
    const calendar = page.root.stages[1]!.scroller!
    feed.scrollTop = 640
    swipe(page, 240, 40, 1000)
    expect(page.commits).toEqual(["calendar"])
    expect(feed.scrollTop).toBe(0)
    feed.scrollTop = 1413
    swipe(page, 40, 240, 2000)
    expect(page.commits).toEqual(["calendar", "feed"])
    expect(feed.scrollTop).toBe(0)
    expect(calendar.scrollTop).toBe(0)
    page.stop()
  })

  it("keeps the scroll of the page that stays put when a swipe is cancelled", () => {
    const page = harness(0, true)
    const feed = page.root.stages[0]!.scroller!
    const calendar = page.root.stages[1]!.scroller!
    feed.scrollTop = 500
    calendar.scrollTop = 300
    page.pointer("pointerdown", 240, 400, 1000)
    page.pointer("pointermove", 220, 404, 1040)
    page.pointer("pointerup", 220, 404, 1060)
    expect(page.commits).toEqual([])
    expect(feed.scrollTop).toBe(500)
    expect(calendar.scrollTop).toBe(0)
    page.stop()
  })

  it("does not let a tab reset arm the scroll guard", () => {
    const page = harness(0, true)
    const feed = page.root.stages[0]!.scroller!
    feed.dataset.tabReset = "1"
    feed.scrollTop = 80
    page.root.emit("scroll", {
      type: "scroll",
      timeStamp: 5000,
      target: feed,
    })
    swipe(page, 240, 40, 5100)
    expect(page.commits).toEqual(["calendar"])
    page.stop()
  })

  it("resets a page that is fully off-screen before a chained swipe brings it back", () => {
    springs.length = 0
    const page = harness(0, false)
    const feed = page.root.stages[0]!
    feed.scroller!.scrollTop = 700
    swipe(page, 240, 40, 1000)
    expect(feed.scroller!.scrollTop).toBe(700)
    springs.at(-1)?.onUpdate?.(0.2)
    expect(feed.hidden).toBe(true)
    expect(feed.scroller!.scrollTop).toBe(0)
    feed.scroller!.scrollTop = 700
    page.root.emit("scroll", { type: "scroll", timeStamp: 1100, target: feed.scroller })
    swipe(page, 40, 240, 1400)
    expect(page.commits).toEqual(["calendar", "feed"])
    expect(feed.scroller!.scrollTop).toBe(0)
    page.stop()
  })

  it("never commits a tap", () => {
    const swipe = harness()
    swipe.pointer("pointerdown", 200, 400, 1000)
    swipe.pointer("pointerup", 201, 401, 1080)
    expect(swipe.commits).toEqual([])
    expect(swipe.follows).toEqual([])
    swipe.stop()
  })
})
