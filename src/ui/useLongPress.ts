import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react"
import { beginPress, cancelPress, LONG_PRESS_MS, movePress, pressOutcome, releasePress, selectionLocked, tickPress } from "../lib/press.ts"

const SKIP = "button, a, input, textarea, .confirm"

let fingerStillDown = false
const afterLift: Array<() => void> = []

/** Run now, or after the hold finger lifts if a hold is still in contact. */
export function afterPointerRelease(run: () => void): void {
  if (!fingerStillDown) {
    run()
    return
  }
  afterLift.push(run)
}

function lockOpenedSurface(): () => void {
  fingerStillDown = true
  const root = document.documentElement
  root.classList.add("hold-consumed")
  const block = (event: Event) => {
    event.preventDefault()
  }
  document.addEventListener("selectstart", block, true)
  document.addEventListener("contextmenu", block, true)
  return () => {
    document.removeEventListener("selectstart", block, true)
    document.removeEventListener("contextmenu", block, true)
    root.classList.remove("hold-consumed")
    fingerStillDown = false
    const pending = afterLift.splice(0)
    // The click that follows pointerup can steal focus. Wait until that task ends.
    window.setTimeout(() => {
      for (const run of pending) run()
    }, 0)
  }
}

export function useLongPress(onFire: () => void, enabled: boolean) {
  const fireRef = useRef(onFire)
  fireRef.current = onFire
  const swallow = useRef(false)
  const stop = useRef<(() => void) | null>(null)

  useEffect(() => () => stop.current?.(), [])

  const onPointerDown = (event: ReactPointerEvent) => {
    if (!enabled || event.button !== 0) return
    const target = event.target
    if (!(target instanceof Element)) return
    const interactive = target.closest(SKIP)
    if (interactive && interactive !== event.currentTarget) return
    stop.current?.()
    let press = beginPress(event.clientX, event.clientY, performance.now())
    let timer = 0
    let fired = false
    let lifted = false
    let unlock: (() => void) | null = null
    // While the finger is down, stop the web view's own long-press text selection (iOS selects the screen otherwise).
    const noSelect = (ev: Event) => ev.preventDefault()
    document.addEventListener("selectstart", noSelect, true)
    const finish = () => {
      document.removeEventListener("selectstart", noSelect, true)
      window.clearTimeout(timer)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      window.removeEventListener("scroll", onScroll, true)
      unlock?.()
      unlock = null
      stop.current = null
    }
    const move = (ev: PointerEvent) => {
      press = movePress(press, ev.clientX, ev.clientY)
      if (press.phase === "cancelled") finish()
    }
    const onScroll = () => {
      if (press.phase !== "pending") return
      press = cancelPress(press)
      finish()
    }
    const up = (event: PointerEvent) => {
      if (selectionLocked(fired, lifted)) event.preventDefault()
      lifted = true
      press = releasePress(press)
      finish()
    }
    timer = window.setTimeout(() => {
      press = tickPress(press, performance.now())
      if (pressOutcome(press) !== "compose") return
      fired = true
      if (!selectionLocked(fired, lifted)) return
      swallow.current = true
      window.getSelection()?.removeAllRanges()
      unlock = lockOpenedSurface()
      fireRef.current()
    }, LONG_PRESS_MS)
    stop.current = finish
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    window.addEventListener("scroll", onScroll, true)
  }

  const onClickCapture = (event: ReactMouseEvent) => {
    if (!swallow.current) return
    swallow.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  const onContextMenu = (event: ReactMouseEvent) => {
    if (!enabled) return
    event.preventDefault()
  }

  return { onPointerDown, onClickCapture, onContextMenu }
}
