import { Capacitor, registerPlugin } from "@capacitor/core"

type SecurePlugin = {
  get(options: { key: string }): Promise<{ value: string | null }>
  set(options: { key: string; value: string }): Promise<void>
  remove(options: { key: string }): Promise<void>
}

const NativeSecureStore = registerPlugin<SecurePlugin>("SecureStore")

export type KeyValueStore = {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  remove(key: string): Promise<void>
}

let chain: Promise<unknown> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = chain.then(task, task)
  chain = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

function nativeStore(): KeyValueStore {
  return {
    get: (key) => enqueue(async () => (await NativeSecureStore.get({ key })).value ?? null),
    set: (key, value) => enqueue(() => NativeSecureStore.set({ key, value })),
    remove: (key) => enqueue(() => NativeSecureStore.remove({ key })),
  }
}

/** Dev-browser stand-in. Production builds drop this branch. Tokens never go in localStorage. */
function sessionStore(): KeyValueStore {
  const memory = new Map<string, string>()
  return {
    async get(key) {
      return memory.get(key) ?? sessionStorage.getItem(`memos.dev.${key}`)
    },
    async set(key, value) {
      memory.set(key, value)
      sessionStorage.setItem(`memos.dev.${key}`, value)
    },
    async remove(key) {
      memory.delete(key)
      sessionStorage.removeItem(`memos.dev.${key}`)
    },
  }
}

function unavailableStore(): KeyValueStore {
  const fail = () => Promise.reject(new Error("Secure storage is only available in the installed app."))
  return { get: fail, set: fail, remove: fail }
}

export function secureStore(): KeyValueStore {
  if (Capacitor.isNativePlatform()) return nativeStore()
  if (import.meta.env.DEV) return sessionStore()
  return unavailableStore()
}
