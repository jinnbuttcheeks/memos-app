export const LONG_PRESS_MS = 450
const LONG_PRESS_SLOP = 10

type LongPress = {
  phase: "pending" | "fired" | "cancelled"
  /** Why a pending press ended. A move is a swipe or scroll; a release is a tap. */
  reason?: "move" | "release"
  x: number
  y: number
  started: number
}

export function beginPress(x: number, y: number, now: number): LongPress {
  return { phase: "pending", x, y, started: now }
}

/** Movement past the slop cancels the press so a scroll can take over. */
export function movePress(press: LongPress, x: number, y: number, slop = LONG_PRESS_SLOP): LongPress {
  if (press.phase !== "pending") return press
  const dx = x - press.x
  const dy = y - press.y
  if (dx * dx + dy * dy > slop * slop) return { ...press, phase: "cancelled", reason: "move" }
  return press
}

export function releasePress(press: LongPress): LongPress {
  if (press.phase !== "pending") return press
  return { ...press, phase: "cancelled", reason: "release" }
}

export function cancelPress(press: LongPress): LongPress {
  if (press.phase !== "pending") return press
  return { ...press, phase: "cancelled", reason: "move" }
}

/** A finished hold opens the composer. A tap selects. A swipe or scroll does neither. */
export function pressOutcome(press: LongPress): "compose" | "select" | "ignore" {
  if (press.phase === "fired") return "compose"
  if (press.phase === "cancelled" && press.reason === "release") return "select"
  return "ignore"
}

/** True only while a hold has opened UI and the finger has not lifted yet. */
export function selectionLocked(fired: boolean, lifted: boolean): boolean {
  return fired && !lifted
}

export function tickPress(press: LongPress, now: number, delay = LONG_PRESS_MS): LongPress {
  if (press.phase !== "pending") return press
  if (now - press.started >= delay) return { ...press, phase: "fired" }
  return press
}
