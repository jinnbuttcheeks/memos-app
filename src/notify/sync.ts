import { Capacitor } from "@capacitor/core"
import type { Account } from "../api/types.ts"
import { secureStore } from "../auth/secure.ts"
import { nextCursor, type SeenCursor } from "./cursor.ts"
import { MemosPush } from "./plugin.ts"
import { explainPushTokenFailure } from "./token-error.ts"

/** No relay is built in. People type their own. */
export const DEFAULT_RELAY_URL = ""
export const RELAY_PLACEHOLDER = "https://memos.example.com/push"
const NOTIFY_KEY = "notify.v1"
const CURSOR_KEY = "notify.cursor.v1"
const FCM_KEY = "notify.fcm.v1"

type NotifyPrefs = { enabled: boolean; relayUrl: string }
type EnableResult = { ok: true; detail: string } | { ok: false; reason: string }

function assertRelayUrl(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) throw new Error("Enter the relay address.")
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new Error("Enter a full address, like https://memos.example.com/push.")
  }
  if (url.protocol !== "https:") throw new Error("The relay address has to start with https://.")
  if (url.username || url.password) throw new Error("Don't put a password in the relay address.")
  if (url.search || url.hash) throw new Error("The relay address can't include a query or hash.")
  const path = url.pathname.replace(/\/+$/, "")
  return `${url.origin}${path}`
}

export async function readNotifyPrefs(): Promise<NotifyPrefs> {
  const raw = await secureStore().get(NOTIFY_KEY)
  if (!raw) return { enabled: false, relayUrl: DEFAULT_RELAY_URL }
  try {
    const parsed = JSON.parse(raw) as Partial<NotifyPrefs>
    const relayUrl = typeof parsed.relayUrl === "string" && parsed.relayUrl ? parsed.relayUrl : DEFAULT_RELAY_URL
    return { enabled: parsed.enabled === true, relayUrl }
  } catch {
    return { enabled: false, relayUrl: DEFAULT_RELAY_URL }
  }
}

async function writeNotifyPrefs(prefs: NotifyPrefs): Promise<void> {
  await secureStore().set(NOTIFY_KEY, JSON.stringify({ enabled: prefs.enabled, relayUrl: prefs.relayUrl }))
}

async function relayFetch(relayUrl: string, method: "POST" | "DELETE", body: unknown): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${relayUrl}/v1/devices`, {
      method,
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error("Can't reach the notification relay.")
  }
  if (response.ok) return
  let message = ""
  try {
    const parsed = (await response.json()) as { error?: string }
    if (typeof parsed.error === "string" && parsed.error.length < 180) message = parsed.error
  } catch {
    message = ""
  }
  throw new Error(message || "The notification relay didn't accept that.")
}

/** Drop this phone's FCM row. The Memos token is sent once and not kept by the relay. */
export async function releaseDevice(account: Account): Promise<void> {
  if (Capacitor.getPlatform() !== "android") return
  const fcm = await secureStore().get(FCM_KEY)
  if (!fcm) return
  const prefs = await readNotifyPrefs()
  try {
    await relayFetch(prefs.relayUrl, "DELETE", {
      accessToken: account.token,
      fcmToken: fcm,
      serverUrl: account.serverUrl,
    })
  } catch {
    /* signing out still removes the account on this phone */
  }
}

export async function syncRegistration(account: Account | null): Promise<void> {
  if (!account || !Capacitor.isNativePlatform()) return
  const prefs = await readNotifyPrefs()
  if (!prefs.enabled) return
  if (Capacitor.getPlatform() === "ios") {
    await catchUpIos()
    return
  }
  if (Capacitor.getPlatform() !== "android") return
  try {
    const ready = await MemosPush.isAvailable()
    if (!ready.available) return
    const token = await MemosPush.getToken()
    if (!token.token) return
    await relayFetch(prefs.relayUrl, "POST", {
      accessToken: account.token,
      fcmToken: token.token,
      serverUrl: account.serverUrl,
    })
    await secureStore().set(FCM_KEY, token.token)
  } catch {
    /* the settings toggle reports the failure */
  }
}

export async function enableNotifications(account: Account, relayInput: string): Promise<EnableResult> {
  let relayUrl: string
  try {
    relayUrl = assertRelayUrl(relayInput)
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Enter the relay address." }
  }
  const platform = Capacitor.getPlatform()
  if (platform === "web") {
    await writeNotifyPrefs({ enabled: false, relayUrl })
    return { ok: false, reason: "Notifications are available in the Android and iOS apps." }
  }
  try {
    if (platform === "android") {
      const ready = await MemosPush.isAvailable()
      if (!ready.available) {
        await writeNotifyPrefs({ enabled: false, relayUrl })
        return { ok: false, reason: "This Android build has no Firebase config, so push stays off." }
      }
    }
    const permission = await MemosPush.requestPermission()
    if (!permission.granted) {
      await writeNotifyPrefs({ enabled: false, relayUrl })
      return { ok: false, reason: "Notification permission is off. You can allow it in system settings." }
    }
    if (platform === "android") {
      let fcmToken = ""
      try {
        fcmToken = (await MemosPush.getToken()).token
      } catch (error) {
        await writeNotifyPrefs({ enabled: false, relayUrl })
        return { ok: false, reason: explainPushTokenFailure(error) }
      }
      if (!fcmToken) {
        await writeNotifyPrefs({ enabled: false, relayUrl })
        return { ok: false, reason: explainPushTokenFailure({ message: "Couldn't get a push token." }) }
      }
      await relayFetch(relayUrl, "POST", {
        accessToken: account.token,
        fcmToken,
        serverUrl: account.serverUrl,
      })
      await secureStore().set(FCM_KEY, fcmToken)
      await writeNotifyPrefs({ enabled: true, relayUrl })
      return { ok: true, detail: "This phone will get a push when someone posts a memo you can see." }
    }
    await writeNotifyPrefs({ enabled: true, relayUrl })
    await catchUpIos()
    return {
      ok: true,
      detail: "This iPhone checks for new memos in the background and shows a preview. iOS chooses when that runs.",
    }
  } catch (error) {
    await writeNotifyPrefs({ enabled: false, relayUrl })
    return { ok: false, reason: error instanceof Error ? error.message : "Couldn't turn notifications on." }
  }
}

export async function disableNotifications(account: Account): Promise<void> {
  const prefs = await readNotifyPrefs()
  await releaseDevice(account)
  await writeNotifyPrefs({ enabled: false, relayUrl: prefs.relayUrl })
  if (Capacitor.getPlatform() === "android") await secureStore().remove(FCM_KEY)
}

export async function saveRelayUrl(relayInput: string): Promise<string> {
  const relayUrl = assertRelayUrl(relayInput)
  const prefs = await readNotifyPrefs()
  await writeNotifyPrefs({ enabled: prefs.enabled, relayUrl })
  return relayUrl
}

let iosCheck: Promise<void> | null = null

export function catchUpIos(): Promise<void> {
  if (Capacitor.getPlatform() !== "ios") return Promise.resolve()
  if (!iosCheck) {
    iosCheck = MemosPush.checkNow()
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        iosCheck = null
      })
  }
  return iosCheck
}

export async function rememberLatest(accountKey: string, memos: readonly { name: string; createTime: string }[]): Promise<void> {
  const store = secureStore()
  const raw = await store.get(CURSOR_KEY)
  let map: Record<string, SeenCursor> = {}
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, SeenCursor>
      if (parsed && typeof parsed === "object") map = parsed
    } catch {
      map = {}
    }
  }
  const next = nextCursor(map[accountKey] ?? null, memos)
  if (!next) return
  const current = map[accountKey]
  if (current && current.createTime === next.createTime && current.name === next.name) return
  map[accountKey] = next
  await store.set(CURSOR_KEY, JSON.stringify(map))
}
