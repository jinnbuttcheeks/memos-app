import { animate } from "motion"
import { useEffect, useState } from "react"

export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

export function pullNotice(distance: number): "pull" | "release" | null {
  if (distance > 64) return "release"
  if (distance > 8) return "pull"
  return null
}

/** Apple's exponential-decay projection, from Designing Fluid Interfaces. */
export function project(initialVelocity: number, decelerationRate = 0.998): number {
  return (initialVelocity / 1000) * decelerationRate / (1 - decelerationRate)
}

type SwipeAxis = "none" | "x" | "y"

/** Lock once the finger has moved enough to tell a scroll from a swipe. */
export function lockSwipeAxis(dx: number, dy: number): SwipeAxis {
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax < 12 && ay < 12) return "none"
  return ay > ax ? "y" : "x"
}

const TAB_SWIPE_LOCK_PX = 16

/** A tab swipe waits until the drag is clearly horizontal, not merely the larger axis. */
export function tabSwipeAxis(dx: number, dy: number): SwipeAxis {
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax >= TAB_SWIPE_LOCK_PX && ax > ay * 1.5) return "x"
  if (ay >= TAB_SWIPE_LOCK_PX && ay >= ax) return "y"
  return "none"
}

/** Ignore a touch that begins while a vertical scroll is still settling. */
const TAB_SWIPE_SCROLL_GUARD_MS = 250

export function tabSwipeBlockedByScroll(elapsedMs: number): boolean {
  return Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < TAB_SWIPE_SCROLL_GUARD_MS
}

/** Fling speed from the horizontal phase only. One sample has no velocity. */
export function tabSwipeVelocity(samples: { t: number; x: number }[]): number {
  if (samples.length < 2) return 0
  const recent = samples[Math.max(0, samples.length - 4)]
  const last = samples[samples.length - 1]
  if (!recent || !last) return 0
  const dt = (last.t - recent.t) / 1000
  if (dt <= 0) return 0
  return (last.x - recent.x) / dt
}

const TAB_SWIPE_COMMIT_PX = 24

/** 1 is the next tab. A tiny or mostly vertical drag stays put, however fast it was. */
export function tabSwipeCommit(dx: number, dy: number, index: number, count: number): -1 | 0 | 1 {
  const travel = Math.abs(dx)
  if (travel < TAB_SWIPE_COMMIT_PX || travel <= Math.abs(dy) * 2) return 0
  const dir: -1 | 1 = dx < 0 ? 1 : -1
  if ((dir < 0 && index <= 0) || (dir > 0 && index >= count - 1)) return 0
  return dir
}

/** Page offset while a drag is in progress. Edges resist instead of wrapping. */
export function tabSwipePosition(base: number, dx: number, width: number, index: number, count: number): number {
  const raw = base + dx
  if (index <= 0 && raw > 0) return rubberband(raw, width, 0.35)
  if (index >= count - 1 && raw < 0) return rubberband(raw, width, 0.35)
  return raw
}

/** Finger-following offset from rest. The first and last tabs resist instead of wrapping. */
export function tabSwipeOffset(dx: number, width: number, index: number, count: number): number {
  return tabSwipePosition(0, dx, width, index, count)
}

/** 1 is the next month. A vertical-dominant gesture never qualifies. */
export function monthSwipe(dx: number, dy: number, velocityX: number, width: number): -1 | 0 | 1 {
  if (lockSwipeAxis(dx, dy) !== "x") return 0
  const travel = Math.abs(dx)
  const flung = travel >= 64 && Math.abs(velocityX) >= 900 && travel > Math.abs(dy) * 2
  if (travel < width * 0.3 && !flung) return 0
  return dx < 0 ? 1 : -1
}

const PRESS = ".memo, .chip, .reactions button, .primary, .day, .week-day, .fab"
const GLOW_DELAY = 180
const GLOW_SLOP = 10

export function bindPressSprings(root: HTMLElement, reduced: () => boolean): () => void {
  let current: HTMLElement | null = null
  let glowTimer = 0
  let origin: { x: number; y: number } | null = null

  const endGlow = (card: HTMLElement) => {
    window.clearTimeout(glowTimer)
    glowTimer = 0
    origin = null
    if (!card.classList.contains("hold-glow")) return
    card.classList.remove("hold-glow")
    card.classList.add("hold-glow-out")
    const done = () => card.classList.remove("hold-glow-out")
    card.addEventListener("animationend", done, { once: true })
  }

  const down = (event: PointerEvent) => {
    if (reduced() || event.button !== 0) return
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(PRESS)
    if (!target || !root.contains(target)) return
    current = target
    const fab = target.classList.contains("fab")
    animate(target, { scale: fab ? 0.96 : 0.985 }, { type: "spring", bounce: 0, duration: fab ? 0.16 : 0.18 })
    if (fab) {
      const icon = target.querySelector("svg")
      if (icon) animate(icon, { rotate: 90 }, { type: "spring", bounce: 0, duration: 0.22 })
    }
    if (!target.classList.contains("memo")) return
    origin = { x: event.clientX, y: event.clientY }
    const card = target
    glowTimer = window.setTimeout(() => {
      if (current !== card) return
      card.classList.add("hold-glow")
    }, GLOW_DELAY)
  }
  const move = (event: PointerEvent) => {
    if (!current || !origin || !current.classList.contains("memo")) return
    const dx = event.clientX - origin.x
    const dy = event.clientY - origin.y
    if (dx * dx + dy * dy <= GLOW_SLOP * GLOW_SLOP) return
    endGlow(current)
  }
  const up = () => {
    if (!current) return
    if (current.classList.contains("fab")) {
      const icon = current.querySelector("svg")
      if (icon) animate(icon, { rotate: 0 }, { type: "spring", bounce: 0, duration: 0.28 })
    }
    if (current.classList.contains("memo")) endGlow(current)
    animate(current, { scale: 1 }, { type: "spring", bounce: 0, duration: 0.28 })
    current = null
  }
  root.addEventListener("pointerdown", down)
  window.addEventListener("pointermove", move)
  window.addEventListener("pointerup", up)
  window.addEventListener("pointercancel", up)
  window.addEventListener("scroll", up, true)
  return () => {
    root.removeEventListener("pointerdown", down)
    window.removeEventListener("pointermove", move)
    window.removeEventListener("pointerup", up)
    window.removeEventListener("pointercancel", up)
    window.removeEventListener("scroll", up, true)
  }
}

let motionChoice: "system" | "reduce" = "system"
let hapticsOn = true

export function setMotionChoice(choice: "system" | "reduce"): void {
  motionChoice = choice
  if (typeof window !== "undefined") window.dispatchEvent(new Event("memos-motion"))
}

export function setHapticsEnabled(on: boolean): void {
  hapticsOn = on
}

export function hapticsEnabled(): boolean {
  return hapticsOn
}

function motionIsReduced(): boolean {
  if (motionChoice === "reduce") return true
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => motionIsReduced())
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)")
    const onChange = () => setReduced(motionIsReduced())
    media.addEventListener("change", onChange)
    window.addEventListener("memos-motion", onChange)
    onChange()
    return () => {
      media.removeEventListener("change", onChange)
      window.removeEventListener("memos-motion", onChange)
    }
  }, [])
  return reduced
}

export function pulse(kind: "ok" | "err" | "tap"): void {
  if (!hapticsOn) return
  if (typeof navigator === "undefined" || !navigator.vibrate) return
  if (motionIsReduced()) return
  if (kind === "err") navigator.vibrate([12, 36, 12])
  else navigator.vibrate(kind === "ok" ? 12 : 6)
}
