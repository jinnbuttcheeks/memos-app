import type { KeyValueStore } from "../auth/secure.ts"
import type { EditableVisibility } from "./memo.ts"
import { isEmojiReaction } from "./reactions.ts"

export const UI_KEY = "ui.v1"

export const ACCENTS = [
  { id: "ink", label: "Ink", color: "#1c1b19" },
  { id: "moss", label: "Moss", color: "#1f6b45" },
  { id: "clay", label: "Clay", color: "#8a3d24" },
  { id: "slate", label: "Slate", color: "#3e4c59" },
] as const

export type AccentChoice = (typeof ACCENTS)[number]["id"]
export type ThemeChoice = "system" | "light" | "dark"
export type TextChoice = "default" | "large" | "xlarge"
export type DensityChoice = "comfortable" | "compact"
export type MotionChoice = "system" | "reduce"
export type StartTab = "feed" | "calendar" | "mine" | "settings"
export type TimeMode = "relative" | "absolute"
export type ClockChoice = "system" | "12" | "24"

export type UiPrefs = {
  theme: ThemeChoice
  text: TextChoice
  accent: AccentChoice
  density: DensityChoice
  visibility: EditableVisibility
  reactions: string[]
  motion: MotionChoice
  haptics: boolean
  confirmDelete: boolean
  /** When false, this device shows "New memo" instead of the relay preview. */
  previewContent: boolean
  startTab: StartTab
  time: TimeMode
  clock: ClockChoice
}

const DEFAULT_REACTIONS = ["👍", "❤️", "😄", "🎉"] as const

export const DEFAULT_PREFS: UiPrefs = {
  theme: "system",
  text: "default",
  accent: "ink",
  density: "comfortable",
  visibility: "PRIVATE",
  reactions: [...DEFAULT_REACTIONS],
  motion: "system",
  haptics: true,
  confirmDelete: true,
  previewContent: true,
  startTab: "feed",
  time: "relative",
  clock: "system",
}

function accentChoice(value: unknown): AccentChoice {
  if (value === "ink" || value === "moss" || value === "clay" || value === "slate") return value
  if (value === "navy") return "slate"
  if (value === "cornflower") return "moss"
  if (value === "periwinkle") return "clay"
  return "ink"
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

function flag(value: unknown, fallback: boolean): boolean {
  if (value === true) return true
  if (value === false) return false
  return fallback
}

export function normalizePrefs(raw: unknown): UiPrefs {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const reactions = Array.isArray(value.reactions)
    ? [...new Set(value.reactions.filter((item): item is string => typeof item === "string" && isEmojiReaction(item)))].slice(0, 8)
    : []
  return {
    theme: oneOf(value.theme, ["system", "light", "dark"] as const, DEFAULT_PREFS.theme),
    text: oneOf(value.text, ["default", "large", "xlarge"] as const, DEFAULT_PREFS.text),
    accent: accentChoice(value.accent),
    density: oneOf(value.density, ["comfortable", "compact"] as const, DEFAULT_PREFS.density),
    visibility: oneOf(value.visibility, ["PRIVATE", "PROTECTED", "PUBLIC"] as const, DEFAULT_PREFS.visibility),
    reactions: reactions.length > 0 ? reactions : [...DEFAULT_REACTIONS],
    motion: oneOf(value.motion, ["system", "reduce"] as const, DEFAULT_PREFS.motion),
    haptics: flag(value.haptics, DEFAULT_PREFS.haptics),
    confirmDelete: flag(value.confirmDelete, DEFAULT_PREFS.confirmDelete),
    previewContent: flag(value.previewContent, DEFAULT_PREFS.previewContent),
    startTab: oneOf(value.startTab, ["feed", "calendar", "mine", "settings"] as const, DEFAULT_PREFS.startTab),
    time: oneOf(value.time, ["relative", "absolute"] as const, DEFAULT_PREFS.time),
    clock: oneOf(value.clock, ["system", "12", "24"] as const, DEFAULT_PREFS.clock),
  }
}

function serializePrefs(prefs: UiPrefs): string {
  return JSON.stringify(normalizePrefs(prefs))
}

export async function saveUiPrefs(store: KeyValueStore, prefs: UiPrefs): Promise<void> {
  await store.set(UI_KEY, serializePrefs(prefs))
}

export async function loadUiPrefs(store: KeyValueStore): Promise<UiPrefs> {
  const raw = await store.get(UI_KEY)
  if (!raw) return normalizePrefs(DEFAULT_PREFS)
  try {
    return normalizePrefs(JSON.parse(raw) as unknown)
  } catch {
    return normalizePrefs(DEFAULT_PREFS)
  }
}
