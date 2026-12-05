import { Capacitor } from "@capacitor/core"
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { ApiError, MemosClient, friendlyError } from "../api/client.ts"
import type { Account, User } from "../api/types.ts"
import { assertHttpsServer } from "../api/url.ts"
import { clearMediaCache } from "../lib/media.tsx"
import { releaseDevice, syncRegistration } from "../notify/sync.ts"
import { secureStore, type KeyValueStore } from "./secure.ts"
import { DEFAULT_PREFS, loadUiPrefs, normalizePrefs, saveUiPrefs, UI_KEY, type UiPrefs } from "../lib/prefs.ts"

const ACCOUNTS = "accounts.v1"
const ACTIVE = "active.v1"

type SignInInput =
  | { method: "password"; server: string; username: string; password: string }
  | { method: "token"; server: string; token: string }

type SessionValue = {
  ready: boolean
  account: Account | null
  accounts: Account[]
  prefs: UiPrefs
  notice: string | null
  signIn: (input: SignInInput) => Promise<void>
  signOut: () => Promise<void>
  switchTo: (key: string) => Promise<void>
  setPrefs: (prefs: UiPrefs) => Promise<void>
  clearNotice: () => void
  expire: (message: string) => Promise<void>
  prefill: { server: string; username: string } | null
}

const SessionContext = createContext<SessionValue | null>(null)

function accountKey(account: Pick<Account, "serverUrl" | "user">): string {
  return `${account.serverUrl}|${account.user.name}`
}

function stripUser(user: User): User {
  return {
    name: user.name,
    username: user.username,
    displayName: user.displayName || user.username,
    avatarUrl: user.avatarUrl || "",
    description: user.description || "",
    role: user.role,
    state: user.state,
  }
}

async function readAccounts(store: KeyValueStore): Promise<Account[]> {
  const raw = await store.get(ACCOUNTS)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as Account[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item && item.token && item.serverUrl && item.user?.name)
  } catch {
    return []
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const store = useMemo(() => secureStore(), [])
  const [ready, setReady] = useState(false)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [prefs, setPrefsState] = useState<UiPrefs>(DEFAULT_PREFS)
  const [notice, setNotice] = useState<string | null>(null)
  const [prefill, setPrefill] = useState<{ server: string; username: string } | null>(null)

  useEffect(() => {
    let cancel = false
    ;(async () => {
      const [loaded, activeId, uiRaw] = await Promise.all([readAccounts(store), store.get(ACTIVE), store.get(UI_KEY)])
      if (cancel) return
      const chosen = activeId && loaded.some((item) => accountKey(item) === activeId) ? activeId : loaded[0] ? accountKey(loaded[0]) : null
      setAccounts(loaded)
      setActive(chosen)
      if (Capacitor.isNativePlatform()) {
        if (loaded.length) await store.set(ACCOUNTS, JSON.stringify(loaded))
        if (chosen) await store.set(ACTIVE, chosen)
        if (uiRaw) await store.set(UI_KEY, uiRaw)
      }
      setPrefsState(await loadUiPrefs(store))
      setReady(true)
    })()
    return () => {
      cancel = true
    }
  }, [store])

  const persist = useCallback(
    async (next: Account[], activeId: string | null) => {
      setAccounts(next)
      setActive(activeId)
      await store.set(ACCOUNTS, JSON.stringify(next))
      if (activeId) await store.set(ACTIVE, activeId)
      else await store.remove(ACTIVE)
    },
    [store],
  )

  const signIn = useCallback(
    async (input: SignInInput) => {
      const server = assertHttpsServer(input.server)
      const anon = new MemosClient(server, null)
      let account: Account
      if (input.method === "password") {
        const username = input.username.trim()
        if (!username || !input.password) throw new Error("Enter your username and password.")
        const signed = await anon.signIn(username, input.password)
        const authed = anon.withToken(signed.accessToken)
        let created: { personalAccessToken: { name: string }; token: string }
        try {
          created = await authed.createPersonalAccessToken(signed.user.name, "Memos Android")
        } catch (error) {
          throw new Error(
            error instanceof ApiError
              ? friendlyError(error, "signin")
              : "Signed in, but the server wouldn't create a device token.",
          )
        }
        const me = await anon.withToken(created.token).me()
        account = {
          serverUrl: server,
          user: stripUser(me.user),
          token: created.token,
          tokenResourceName: created.personalAccessToken.name,
        }
      } else {
        const token = input.token.trim()
        if (token.length < 8) throw new Error("Paste the access token from your Memos settings.")
        const me = await anon.withToken(token).me()
        account = {
          serverUrl: server,
          user: stripUser(me.user),
          token,
          tokenResourceName: null,
        }
      }
      const key = accountKey(account)
      const without = accounts.filter((item) => accountKey(item) !== key)
      await persist([account, ...without], key)
      setNotice(null)
      setPrefill(null)
      void syncRegistration(account)
    },
    [accounts, persist],
  )

  const signOut = useCallback(async () => {
    const current = accounts.find((item) => accountKey(item) === active)
    if (!current) return
    await releaseDevice(current)
    const client = new MemosClient(current.serverUrl, current.token)
    if (current.tokenResourceName) {
      try {
        await client.deletePersonalAccessToken(current.tokenResourceName)
      } catch {
        /* still drop the local copy */
      }
    }
    try {
      await client.signOut()
    } catch {
      /* cookie sign-out is best-effort for a native client */
    }
    clearMediaCache()
    const rest = accounts.filter((item) => accountKey(item) !== accountKey(current))
    await persist(rest, rest[0] ? accountKey(rest[0]) : null)
    setPrefill({ server: current.serverUrl, username: current.user.username })
    if (rest[0]) void syncRegistration(rest[0])
  }, [accounts, active, persist])

  const expire = useCallback(
    async (message: string) => {
      const current = accounts.find((item) => accountKey(item) === active)
      if (!current) return
      await releaseDevice(current)
      clearMediaCache()
      const rest = accounts.filter((item) => accountKey(item) !== accountKey(current))
      await persist(rest, rest[0] ? accountKey(rest[0]) : null)
      setPrefill({ server: current.serverUrl, username: current.user.username })
      setNotice(message)
      if (rest[0]) void syncRegistration(rest[0])
    },
    [accounts, active, persist],
  )

  const switchTo = useCallback(
    async (key: string) => {
      const next = accounts.find((item) => accountKey(item) === key)
      const previous = accounts.find((item) => accountKey(item) === active)
      if (!next) return
      clearMediaCache()
      await persist(accounts, key)
      if (previous && accountKey(previous) !== key) await releaseDevice(previous)
      void syncRegistration(next)
    },
    [accounts, active, persist],
  )

  const setPrefs = useCallback(
    async (next: UiPrefs) => {
      const clean = normalizePrefs(next)
      setPrefsState(clean)
      await saveUiPrefs(store, clean)
    },
    [store],
  )

  const account = accounts.find((item) => accountKey(item) === active) ?? null

  const value = useMemo<SessionValue>(
    () => ({
      ready,
      account,
      accounts,
      prefs,
      notice,
      signIn,
      signOut,
      switchTo,
      setPrefs,
      clearNotice: () => setNotice(null),
      expire,
      prefill,
    }),
    [ready, account, accounts, prefs, notice, signIn, signOut, switchTo, setPrefs, expire, prefill],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error("Session missing")
  return value
}

export function accountId(account: Account): string {
  return accountKey(account)
}
