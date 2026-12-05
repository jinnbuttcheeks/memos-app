import type { ClockChoice, TimeMode } from "./prefs.ts"

function clockOptions(clock: ClockChoice): Intl.DateTimeFormatOptions {
  if (clock === "12") return { hour: "numeric", minute: "2-digit", hourCycle: "h12" }
  if (clock === "24") return { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
  return { hour: "numeric", minute: "2-digit" }
}

export function formatClock(date: Date, clock: ClockChoice = "system"): string {
  return new Intl.DateTimeFormat(undefined, clockOptions(clock)).format(date)
}

export function formatWhen(
  iso: string,
  now = new Date(),
  options?: { mode?: TimeMode; clock?: ClockChoice },
): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  const mode = options?.mode ?? "relative"
  const clock = options?.clock ?? "system"
  const time = formatClock(date, clock)
  const absolute = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
    ...clockOptions(clock),
  }).format(date)
  if (mode === "absolute") return absolute
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startThat = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((startToday - startThat) / 86_400_000)
  if (days === 0) return time
  if (days === 1) return `Yesterday · ${time}`
  if (days > 1 && days < 7) {
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date)
    return `${weekday} · ${time}`
  }
  return absolute
}

export function wasEdited(createTime: string, updateTime: string): boolean {
  const delta = Date.parse(updateTime) - Date.parse(createTime)
  return Number.isFinite(delta) && delta > 2 * 60 * 1000
}

export function formatBytes(size: string | number | undefined): string {
  const value = typeof size === "string" ? Number(size) : size
  if (value === undefined || !Number.isFinite(value)) return ""
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${Math.round(value / 102.4) / 10} KB`
  return `${Math.round(value / (1024 * 102.4)) / 10} MB`
}

const AVATAR_COLORS = ["#1c1b19", "#1f6b45", "#8a3d24", "#3e4c59"]

export function avatarColor(seed: string): string {
  let hash = 0
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) >>> 0
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? "#1c1b19"
}

export function monthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(year, month, 1))
}

export function weekdayLabels(weekStartOffset: number): string[] {
  const sunday = new Date(2026, 5, 7)
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(sunday)
    date.setDate(sunday.getDate() + ((index + weekStartOffset) % 7))
    return new Intl.DateTimeFormat(undefined, { weekday: "narrow" }).format(date)
  })
}

export function dayHeading(key: string): string {
  const [year, month, day] = key.split("-").map(Number)
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date(year, month - 1, day))
}
