export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

export function dayKey(iso: string, timeZone = localTimeZone()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso))
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? ""
  return `${pick("year")}-${pick("month")}-${pick("day")}`
}

export function bucketTimestamps(isos: readonly string[], timeZone = localTimeZone()): Map<string, number> {
  const counts = new Map<string, number>()
  for (const iso of isos) {
    if (!iso) continue
    const key = dayKey(iso, timeZone)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant)
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0")
  let hour = pick("hour")
  if (hour === 24) hour = 0
  const asUtc = Date.UTC(pick("year"), pick("month") - 1, pick("day"), hour, pick("minute"), pick("second"))
  return asUtc - instant.getTime()
}

export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, second: number, timeZone: string): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  const offset = zoneOffsetMs(guess, timeZone)
  const utc = new Date(guess.getTime() - offset)
  const check = zoneOffsetMs(utc, timeZone)
  if (check !== offset) return new Date(guess.getTime() - check)
  return utc
}

export function toRfc3339(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z")
}

function nextCalendarDay(year: number, month: number, day: number): { year: number; month: number; day: number } {
  const cursor = new Date(Date.UTC(year, month - 1, day))
  cursor.setUTCDate(cursor.getUTCDate() + 1)
  return { year: cursor.getUTCFullYear(), month: cursor.getUTCMonth() + 1, day: cursor.getUTCDate() }
}

export function dayRangeIso(key: string, timeZone = localTimeZone()): { start: string; end: string } {
  const [year, month, day] = key.split("-").map(Number)
  const start = zonedTimeToUtc(year, month, day, 0, 0, 0, timeZone)
  const next = nextCalendarDay(year, month, day)
  const end = zonedTimeToUtc(next.year, next.month, next.day, 0, 0, 0, timeZone)
  return { start: toRfc3339(start), end: toRfc3339(end) }
}

export function weekStartKey(anchor: Date, weekStartOffset: number): string {
  const day = anchor.getDay()
  const delta = (day - weekStartOffset + 7) % 7
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - delta)
  return formatLocalDate(start)
}

export function addDaysKey(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number)
  const cursor = new Date(year, month - 1, day + days)
  return formatLocalDate(cursor)
}

export function formatLocalDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}`
}

export function parseLocalDate(key: string): Date {
  const [year, month, day] = key.split("-").map(Number)
  return new Date(year, month - 1, day)
}

export function monthCells(year: number, month: number, weekStartOffset: number): { date: Date; key: string; inMonth: boolean }[] {
  const first = new Date(year, month, 1)
  const pad = (first.getDay() - weekStartOffset + 7) % 7
  const start = new Date(year, month, 1 - pad)
  const cells: { date: Date; key: string; inMonth: boolean }[] = []
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    cells.push({ date, key: formatLocalDate(date), inMonth: date.getMonth() === month })
  }
  return cells
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const cursor = new Date(year, month + delta, 1)
  return { year: cursor.getFullYear(), month: cursor.getMonth() }
}
