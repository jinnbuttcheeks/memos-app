import { dayKey, toRfc3339, zonedTimeToUtc } from "./calendar.ts"
import { formatClock } from "./format.ts"
import type { ClockChoice } from "./prefs.ts"

export function splitLocal(date: Date): { date: string; time: string } {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  const hour = String(date.getHours()).padStart(2, "0")
  const minute = String(date.getMinutes()).padStart(2, "0")
  return { date: `${date.getFullYear()}-${month}-${day}`, time: `${hour}:${minute}` }
}

export function joinLocal(date: string, time: string): Date {
  const [year, month, day] = date.split("-").map(Number)
  const [hour, minute] = time.split(":").map(Number)
  return new Date(year, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0)
}

function sameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function datePillLabel(date: Date, now = new Date(), clock: ClockChoice = "system"): string {
  const time = formatClock(date, clock)
  if (sameLocalDay(date, now)) return `Today · ${time}`
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (sameLocalDay(date, yesterday)) return `Yesterday · ${time}`
  const day = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  }).format(date)
  return `${day} · ${time}`
}

export function memoCreateTime(date: Date): string {
  return toRfc3339(date)
}

/**
 * The civil day the user held, at the clock time it is right now in that zone.
 * Noon would hide when the note was written. The current hour stays on the held
 * day, including just after midnight and just before it, because the date and
 * the clock are taken apart and put back together in the same timezone.
 */
export function memoTimeOnDay(day: string, now: Date, timeZone: string): Date {
  const [year, month, date] = day.split("-").map(Number)
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(now)
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0")
  let hour = pick("hour")
  if (hour === 24) hour = 0
  return zonedTimeToUtc(year, month, date, hour, pick("minute"), pick("second"), timeZone)
}

export function sameMemoDay(requestedIso: string, returnedIso: string, timeZone: string): boolean {
  if (!requestedIso || !returnedIso) return false
  return dayKey(requestedIso, timeZone) === dayKey(returnedIso, timeZone)
}

export function postingChipLabel(date: Date): string {
  const label = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(date)
  return `Posting to ${label}`
}

export function dateFromMemo(iso: string | undefined): Date {
  const parsed = iso ? new Date(iso) : new Date()
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed
}
