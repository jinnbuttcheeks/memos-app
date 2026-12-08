import { AppLauncher } from "@capacitor/app-launcher"
import { Capacitor } from "@capacitor/core"
import { App as CapApp } from "@capacitor/app"
import { useSyncExternalStore } from "react"
import { AppUpdate } from "./plugin.ts"
import {
  LATEST_RELEASE_API,
  checksumFor,
  dueForCheck,
  pickIosUpdate,
  pickUpdate,
  sideStoreSourceLink,
  type AvailableUpdate,
  type GithubRelease,
  type IosUpdate,
} from "./release.ts"

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "current"; checkedAt: number }
  | { kind: "available"; update: AvailableUpdate }
  | { kind: "sidestore"; update: IosUpdate }
  | { kind: "downloading"; update: AvailableUpdate; percent: number }
  | { kind: "permission"; update: AvailableUpdate }
  | { kind: "installing"; update: AvailableUpdate }
  | { kind: "error"; message: string; update: AvailableUpdate | null }

const LAST_CHECK_KEY = "memos.update.lastCheck"
const SKIP_KEY = "memos.update.skip"

/** Android downloads and installs the APK itself. iPhone can't install sideloaded apps, so it points to SideStore. */
const isIos = () => Capacitor.getPlatform() === "ios"
export const updatesSupported = () => Capacitor.getPlatform() === "android" || isIos()
export const currentVersion = () => __APP_VERSION__

let state: UpdateState = { kind: "idle" }
let hidden = false
const listeners = new Set<() => void>()

function set(next: UpdateState) {
  state = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(subscribe, () => state, () => state)
}

/** Whether the floating prompt is showing. Settings always shows the state. */
export function useUpdatePromptVisible(): boolean {
  const current = useUpdateState()
  useSyncExternalStore(subscribe, () => hidden, () => hidden)
  return !hidden && current.kind !== "idle" && current.kind !== "checking" && current.kind !== "current"
}

function readNumber(key: string): number | null {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? null : Number(raw)
  } catch {
    return null
  }
}

function message(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === "string") return error
  return "Update check failed"
}

/**
 * Looks at the newest release. `auto` checks run at most every 6 hours, stay quiet on errors
 * and skip a version the user chose to skip.
 */
export async function checkForUpdate(auto: boolean): Promise<void> {
  if (!updatesSupported()) return
  if (state.kind === "checking" || state.kind === "downloading" || state.kind === "installing") return
  const now = Date.now()
  if (auto && !dueForCheck(readNumber(LAST_CHECK_KEY), now)) return
  if (!auto) hidden = false
  const before = state
  set({ kind: "checking" })
  try {
    const response = await fetch(LATEST_RELEASE_API, { headers: { Accept: "application/vnd.github+json" } })
    if (response.status === 404) {
      set({ kind: "current", checkedAt: now })
      return
    }
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
    const release = (await response.json()) as GithubRelease
    try {
      localStorage.setItem(LAST_CHECK_KEY, String(now))
    } catch {
      // Storage full or blocked; the next check simply runs sooner.
    }
    const update = isIos() ? pickIosUpdate(release, currentVersion()) : pickUpdate(release, currentVersion())
    if (!update) {
      set({ kind: "current", checkedAt: now })
      return
    }
    let skipped: string | null = null
    try {
      skipped = localStorage.getItem(SKIP_KEY)
    } catch {
      skipped = null
    }
    if (auto && skipped === update.version) {
      hidden = true
    }
    set("apkUrl" in update ? { kind: "available", update } : { kind: "sidestore", update })
  } catch (error) {
    if (auto) set(before)
    else set({ kind: "error", message: message(error), update: null })
  }
}

async function expectedHash(update: AvailableUpdate): Promise<string> {
  if (!update.checksumsUrl) throw new Error("This release has no checksum file, so it can't be installed safely")
  const response = await fetch(update.checksumsUrl)
  if (!response.ok) throw new Error(`Couldn't read the checksum (${response.status})`)
  const hash = checksumFor(await response.text(), update.apkName)
  if (!hash) throw new Error("The checksum file doesn't list this APK")
  return hash
}

export async function installUpdate(): Promise<void> {
  const current = state
  if (current.kind !== "available" && current.kind !== "error") return
  const update = current.update
  if (!update) return
  hidden = false
  set({ kind: "downloading", update, percent: 0 })
  const progress = await AppUpdate.addListener("progress", (event) => {
    if (state.kind === "downloading") set({ kind: "downloading", update, percent: event.percent })
  })
  try {
    const sha256 = await expectedHash(update)
    const result = await AppUpdate.downloadAndInstall({ url: update.apkUrl, sha256 })
    set(result.needsPermission ? { kind: "permission", update } : { kind: "installing", update })
  } catch (error) {
    set({ kind: "error", message: message(error), update })
  } finally {
    void progress.remove()
  }
}

/** Opens Android's "Install unknown apps" switch for this app. The install retries on return. */
export async function allowInstalls(): Promise<void> {
  await AppUpdate.openInstallSettings().catch(() => undefined)
}

async function retryAfterPermission() {
  const current = state
  if (current.kind !== "permission") return
  try {
    const result = await AppUpdate.installDownloaded()
    set(result.needsPermission ? { kind: "permission", update: current.update } : { kind: "installing", update: current.update })
  } catch (error) {
    set({ kind: "error", message: message(error), update: current.update })
  }
}

export function hideUpdatePrompt() {
  hidden = true
  for (const listener of listeners) listener()
}

async function openUrl(url: string): Promise<boolean> {
  try {
    return (await AppLauncher.openUrl({ url })).completed
  } catch {
    return false
  }
}

/** Opens Memos' source in SideStore, which offers the update. Without SideStore, opens the GitHub release. */
export async function openSideStore(): Promise<void> {
  const current = state
  if (current.kind !== "sidestore") return
  if (!(await openUrl(sideStoreSourceLink()))) await openUrl(current.update.pageUrl)
}

export async function openReleasePage(): Promise<void> {
  const current = state
  if (current.kind === "sidestore") await openUrl(current.update.pageUrl)
}

export function skipUpdate() {
  const current = state
  if (current.kind === "available" || current.kind === "sidestore") {
    try {
      localStorage.setItem(SKIP_KEY, current.update.version)
    } catch {
      // Ignore; the prompt still hides for this session.
    }
  }
  hideUpdatePrompt()
}

let started = false

/** Checks on launch and on return to the app, and finishes an install after the permission screen. */
export function startUpdateChecks() {
  if (started || !updatesSupported()) return
  started = true
  void checkForUpdate(true)
  void CapApp.addListener("resume", () => {
    if (state.kind === "permission" && !isIos()) void retryAfterPermission()
    else if (state.kind === "installing") set({ kind: "available", update: state.update })
    else void checkForUpdate(true)
  })
}
