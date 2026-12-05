import { animate } from "motion"
import { tabSwipeAxis, tabSwipeBlockedByScroll, tabSwipeCommit, tabSwipePosition, tabSwipeVelocity } from "../lib/motion.ts"
import { TAB_IDS, type TabBarHandle, type TabId } from "./TabBar.tsx"
import { resetStageScroll } from "./tabScroll.ts"

const SKIP = "button, a, input, textarea, select, .pager, .chips, .sheet, .scrim, .hold-scrim, .menu, .hold-menu, .lightbox, .confirm"
const EDGE = 28

export function bindTabSwipe(
  root: HTMLElement,
  api: {
    reduced: () => boolean
    blocked: () => boolean
    index: () => number
    reveal: (id: TabId) => void
    commit: (id: TabId) => void
    bar: () => TabBarHandle | null
  },
): () => void {
  let origin: { x: number; y: number } | null = null
  let axis: "none" | "x" | "y" = "none"
  let visual = 0
  let grab = 0
  let tracked = false
  let shown: HTMLElement | null = null
  let samples: { t: number; x: number }[] = []
  let running: { stop: () => void } | null = null
  let lastScrollAt = Number.NEGATIVE_INFINITY
  let parkedScroll = new WeakSet<HTMLElement>()
  let index = api.index()
  let epoch = 0
  const count = TAB_IDS.length
  const tops = new WeakMap<object, number>()

  const stage = (id: TabId) => root.querySelector<HTMLElement>(`[data-tab="${id}"]`)
  const widthOf = () => root.clientWidth || 320

  const clear = () => {
    root.classList.remove("tab-swipe")
    for (const id of TAB_IDS) {
      const el = stage(id)
      if (!el) continue
      el.classList.remove("swipe-current", "swipe-next")
      el.style.transform = ""
      el.style.position = ""
      el.style.inset = ""
      el.style.width = ""
      el.style.zIndex = ""
    }
  }

  const lift = (el: HTMLElement) => {
    el.style.position = "absolute"
    el.style.inset = "0"
    el.style.width = "100%"
    el.style.zIndex = "1"
  }

  const drop = (el: HTMLElement) => {
    el.style.position = ""
    el.style.inset = ""
    el.style.width = ""
    el.style.zIndex = ""
  }

  const park = (el: HTMLElement | null) => {
    if (!el) return
    const scroller = el.querySelector<HTMLElement>(".scroller")
    if (scroller && parkedScroll.has(scroller) && scroller.clientHeight > 0 && scroller.scrollTop === 0) return
    if (scroller) parkedScroll.add(scroller)
    resetStageScroll(el)
  }

  const place = (offset: number) => {
    const width = widthOf()
    visual = offset
    const currentId = TAB_IDS[index]
    const current = currentId ? stage(currentId) : null
    if (!current) return
    root.classList.add("tab-swipe")
    current.classList.add("swipe-current")
    current.hidden = false
    lift(current)
    current.style.transform = `translate3d(${visual}px,0,0)`
    const toward = visual < -0.5 ? index + 1 : visual > 0.5 ? index - 1 : -1
    const nextId = TAB_IDS[toward]
    for (const id of TAB_IDS) {
      const el = stage(id)
      if (!el || el === current) continue
      if (id !== nextId) {
        // Hide first. Clearing the transform on a still-shown stage paints its
        // header (z-index above the track) on top of the page that just arrived.
        if (!el.hidden) {
          el.style.transform = "translate3d(120vw,0,0)"
          park(el)
        }
        el.hidden = true
        el.classList.remove("swipe-next")
        el.style.transform = ""
        drop(el)
      }
    }
    const next = nextId ? stage(nextId) : null
    if (next) {
      const arriving = next.hidden
      if (arriving) shown = next
      next.hidden = false
      next.classList.add("swipe-next")
      lift(next)
      const from = visual < 0 ? width : -width
      next.style.transform = `translate3d(${visual + from}px,0,0)`
      if (arriving) park(next)
    }
    const span = Math.min(1, Math.abs(visual) / width)
    if (visual < -0.5 && index < count - 1) api.bar()?.follow(index, index + 1, span)
    else if (visual > 0.5 && index > 0) api.bar()?.follow(index - 1, index, Math.min(1, 1 - span))
    else api.bar()?.follow(index, index, 0)
  }

  const rest = (ticket: number) => {
    if (ticket !== epoch) return
    const current = stage(TAB_IDS[index]!)
    for (const id of TAB_IDS) {
      const el = stage(id)
      if (!el) continue
      if (el !== current) park(el)
      el.hidden = el !== current
    }
    if (shown && shown !== current) shown.hidden = true
    shown = null
    parkedScroll = new WeakSet()
    visual = 0
    running = null
    clear()
    api.bar()?.settle(index, false)
  }

  const settle = (dir: -1 | 0 | 1, velocity: number) => {
    const width = widthOf()
    if (dir !== 0) {
      visual += dir * width
      index += dir
      const id = TAB_IDS[index]
      if (id) api.commit(id)
      place(visual)
    }
    const ticket = ++epoch
    if (api.reduced() || Math.abs(visual) < 0.5) {
      rest(ticket)
      return
    }
    running = animate(visual, 0, {
      type: "spring",
      bounce: dir === 0 ? 0 : 0.12,
      duration: 0.38,
      velocity,
      onUpdate: (value) => {
        if (ticket !== epoch) return
        place(value)
      },
      onComplete: () => rest(ticket),
    })
  }

  const down = (event: PointerEvent) => {
    if (api.blocked() || event.button !== 0) return
    if (event.clientX < EDGE || event.clientX > window.innerWidth - EDGE) return
    const target = event.target
    if (!(target instanceof Element) || target.closest(SKIP)) return
    const settling = running !== null
    if (!settling && tabSwipeBlockedByScroll(event.timeStamp - lastScrollAt)) return
    if (!settling && Math.abs(visual) < 0.5) index = api.index()
    parkedScroll = new WeakSet()
    epoch += 1
    running?.stop()
    running = null
    origin = { x: event.clientX, y: event.clientY }
    axis = "none"
    tracked = false
    grab = visual
    samples = []
  }

  const move = (event: PointerEvent) => {
    if (!origin) return
    const dx = event.clientX - origin.x
    const dy = event.clientY - origin.y
    if (axis === "none") {
      axis = tabSwipeAxis(dx, dy)
      if (axis !== "x") return
      const dir = dx < 0 ? 1 : -1
      const id = TAB_IDS[index + dir]
      if (id) api.reveal(id)
      root.setPointerCapture?.(event.pointerId)
    }
    if (axis !== "x") return
    if (event.cancelable) event.preventDefault()
    tracked = true
    samples.push({ t: event.timeStamp, x: event.clientX })
    if (samples.length > 6) samples.shift()
    place(tabSwipePosition(grab, dx, widthOf(), index, count))
  }

  const up = (event: PointerEvent) => {
    const start = origin
    const horizontal = axis === "x" && tracked
    origin = null
    axis = "none"
    if (!start || !horizontal) {
      samples = []
      if (Math.abs(visual) > 0.5) settle(0, 0)
      return
    }
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    const velocity = tabSwipeVelocity(samples)
    samples = []
    settle(tabSwipeCommit(dx, dy, index, count), velocity)
  }

  const cancel = () => {
    const horizontal = axis === "x" && tracked
    origin = null
    axis = "none"
    samples = []
    epoch += 1
    running?.stop()
    running = null
    if (horizontal || Math.abs(visual) > 0.5) settle(0, 0)
  }

  const onScroll = (event: Event) => {
    const target = event.target
    if (!target || typeof target !== "object" || !("classList" in target)) return
    const el = target as HTMLElement
    if (!el.classList?.contains("scroller")) return
    if (typeof el.scrollTop !== "number") return
    if (el.dataset?.tabReset) return
    if (typeof el.scrollHeight === "number" && typeof el.clientHeight === "number" && el.scrollHeight <= el.clientHeight + 1) return
    const previous = tops.get(el)
    if (previous === el.scrollTop) return
    tops.set(el, el.scrollTop)
    lastScrollAt = event.timeStamp || performance.now()
  }

  const host = root.ownerDocument ?? (typeof document !== "undefined" ? document : root)
  root.addEventListener("pointerdown", down)
  root.addEventListener("pointermove", move, { passive: false })
  root.addEventListener("pointerup", up)
  root.addEventListener("pointercancel", cancel)
  host.addEventListener("scroll", onScroll, true)
  return () => {
    running?.stop()
    root.removeEventListener("pointerdown", down)
    root.removeEventListener("pointermove", move)
    root.removeEventListener("pointerup", up)
    root.removeEventListener("pointercancel", cancel)
    host.removeEventListener("scroll", onScroll, true)
  }
}
