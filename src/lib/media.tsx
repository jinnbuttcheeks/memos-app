import { useEffect, useState } from "react"
import { ApiError } from "../api/client.ts"
import { classifyImage, withThumbnail } from "../api/url.ts"

type MemoryEntry = { url: string; width: number; height: number; at: number }
type MetaEntry = { width: number; height: number; bytes: number; at: number }

const memory = new Map<string, MemoryEntry>()
const ratios = new Map<string, { width: number; height: number }>()
const inflight = new Map<string, Promise<MemoryEntry>>()
const MEMORY_MAX = 64
const DISK_MAX_BYTES = 48 * 1024 * 1024

const DB_NAME = "memos-media"
const META = "meta"
const BLOBS = "blobs"

export function clearMediaCache(): void {
  for (const entry of memory.values()) URL.revokeObjectURL(entry.url)
  memory.clear()
  for (const url of avatars.values()) URL.revokeObjectURL(url)
  avatars.clear()
  avatarFresh.clear()
  avatarInflight.clear()
  ratios.clear()
  inflight.clear()
  void idb().then((db) => {
    const tx = db.transaction([META, BLOBS], "readwrite")
    tx.objectStore(META).clear()
    tx.objectStore(BLOBS).clear()
  }).catch(() => undefined)
}

function peekImageRatio(path: string): string | undefined {
  const known = ratios.get(path) ?? memory.get(path)
  if (!known?.width || !known.height) return undefined
  return `${known.width} / ${known.height}`
}

export function warmMediaCache(): void {
  void idb()
    .then(
      (db) =>
        new Promise<MetaEntry[]>((resolve, reject) => {
          const tx = db.transaction(META, "readonly")
          const request = tx.objectStore(META).getAll()
          const keys = tx.objectStore(META).getAllKeys()
          request.onerror = () => reject(request.error)
          keys.onerror = () => reject(keys.error)
          tx.oncomplete = () => {
            const values = request.result as MetaEntry[]
            const names = keys.result as string[]
            names.forEach((name, index) => {
              const meta = values[index]
              if (meta?.width && meta.height) ratios.set(name, { width: meta.width, height: meta.height })
            })
            resolve(values)
          }
        }),
    )
    .catch(() => undefined)
}

function rememberRatio(path: string, width: number, height: number) {
  if (width > 0 && height > 0) ratios.set(path, { width, height })
}

function touchMemory(path: string, entry: MemoryEntry) {
  entry.at = Date.now()
  memory.delete(path)
  memory.set(path, entry)
  rememberRatio(path, entry.width, entry.height)
  while (memory.size > MEMORY_MAX) {
    const oldest = memory.keys().next().value
    if (oldest === undefined) break
    const evicted = memory.get(oldest)
    memory.delete(oldest)
    if (evicted) URL.revokeObjectURL(evicted.url)
  }
}

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("no indexedDB"))
      return
    }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function readDisk(path: string): Promise<{ blob: Blob; width: number; height: number } | null> {
  try {
    const db = await idb()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([META, BLOBS], "readonly")
      const metaReq = tx.objectStore(META).get(path)
      const blobReq = tx.objectStore(BLOBS).get(path)
      tx.oncomplete = () => {
        const meta = metaReq.result as MetaEntry | undefined
        const blob = blobReq.result as Blob | undefined
        if (!meta || !blob) resolve(null)
        else resolve({ blob, width: meta.width, height: meta.height })
      }
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    return null
  }
}

async function writeDisk(path: string, blob: Blob, width: number, height: number) {
  try {
    const db = await idb()
    const at = Date.now()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([META, BLOBS], "readwrite")
      tx.objectStore(META).put({ width, height, bytes: blob.size, at }, path)
      tx.objectStore(BLOBS).put(blob, path)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    await trimDisk(db)
  } catch {
    /* the memory cache still serves this session */
  }
}

async function trimDisk(db: IDBDatabase) {
  const entries = await new Promise<{ key: string; meta: MetaEntry }[]>((resolve, reject) => {
    const tx = db.transaction(META, "readonly")
    const request = tx.objectStore(META).openCursor()
    const all: { key: string; meta: MetaEntry }[] = []
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      all.push({ key: String(cursor.key), meta: cursor.value as MetaEntry })
      cursor.continue()
    }
    tx.oncomplete = () => resolve(all)
    tx.onerror = () => reject(tx.error)
  })
  entries.sort((a, b) => a.meta.at - b.meta.at)
  let total = entries.reduce((sum, entry) => sum + (entry.meta.bytes || 0), 0)
  const doomed: string[] = []
  for (const entry of entries) {
    if (total <= DISK_MAX_BYTES && entries.length - doomed.length <= 80) break
    doomed.push(entry.key)
    total -= entry.meta.bytes || 0
  }
  if (doomed.length === 0) return
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META, BLOBS], "readwrite")
    for (const key of doomed) {
      tx.objectStore(META).delete(key)
      tx.objectStore(BLOBS).delete(key)
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function displayBlob(blob: Blob, full: boolean): Promise<{ blob: Blob; width: number; height: number }> {
  if (typeof createImageBitmap !== "function") {
    return { blob, width: 0, height: 0 }
  }
  const bitmap = await createImageBitmap(blob)
  const width = bitmap.width
  const height = bitmap.height
  if (full) {
    bitmap.close()
    return { blob, width, height }
  }
  const scale = Math.min(1, 720 / Math.max(width, height, 1))
  if (scale === 1 && blob.size < 350_000) {
    bitmap.close()
    return { blob, width, height }
  }
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const encoded = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((next) => (next ? resolve(next) : reject(new Error("encode"))), "image/jpeg", 0.82)
  })
  return { blob: encoded, width, height }
}

async function resolveImage(
  path: string,
  fetchBinary: (path: string) => Promise<{ blob: Blob }>,
  full: boolean,
): Promise<MemoryEntry> {
  const cached = memory.get(path)
  if (cached) {
    touchMemory(path, cached)
    return cached
  }
  const pending = inflight.get(path)
  if (pending) return pending
  const task = (async () => {
    const stored = await readDisk(path)
    if (stored) {
      const entry: MemoryEntry = {
        url: URL.createObjectURL(stored.blob),
        width: stored.width,
        height: stored.height,
        at: Date.now(),
      }
      touchMemory(path, entry)
      return entry
    }
    const source = (await fetchBinary(path)).blob
    const displayed = await displayBlob(source, full)
    void writeDisk(path, displayed.blob, displayed.width, displayed.height)
    const entry: MemoryEntry = {
      url: URL.createObjectURL(displayed.blob),
      width: displayed.width,
      height: displayed.height,
      at: Date.now(),
    }
    touchMemory(path, entry)
    return entry
  })().finally(() => inflight.delete(path))
  inflight.set(path, task)
  return task
}

export function AuthImage({
  src,
  server,
  alt,
  thumb,
  className,
  fetchBinary,
  onClick,
  width,
  height,
}: {
  src: string
  server: string
  alt: string
  thumb?: boolean
  className?: string
  fetchBinary: (path: string) => Promise<{ blob: Blob }>
  onClick?: () => void
  width?: number
  height?: number
}) {
  const classified = classifyImage(src, server)
  const authPath = classified?.kind === "auth" ? (thumb ? withThumbnail(classified.path) : classified.path) : ""
  const known = width && height ? `${width} / ${height}` : authPath ? peekImageRatio(authPath) : undefined
  const ratio = known ?? "4 / 3"
  const [url, setUrl] = useState<string | null>(() => (authPath ? memory.get(authPath)?.url ?? null : null))
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!authPath) return
    let cancel = false
    const hit = memory.get(authPath)
    if (hit) {
      touchMemory(authPath, hit)
      setUrl(hit.url)
      setFailed(false)
      return
    }
    setUrl(null)
    setFailed(false)
    void resolveImage(authPath, fetchBinary, !thumb)
      .then((entry) => {
        if (!cancel) setUrl(entry.url)
      })
      .catch((error: unknown) => {
        if (!cancel) setFailed(!(error instanceof ApiError) || error.kind !== "unreachable")
      })
    return () => {
      cancel = true
    }
  }, [authPath, fetchBinary, thumb])

  if (!classified) return null
  if (classified.kind === "remote") {
    return (
      <span className="img-frame" style={{ aspectRatio: ratio }}>
        <img src={classified.url} alt={alt} referrerPolicy="no-referrer" onClick={onClick} />
      </span>
    )
  }
  return (
    <span className={`img-frame ${className ?? ""}`} style={{ aspectRatio: ratio }}>
      {failed ? <span className="file-miss">Image unavailable</span> : null}
      {!failed && !url ? <span className="img-skel" aria-hidden="true" /> : null}
      {url ? <img src={url} alt={alt} decoding="async" onClick={onClick} /> : null}
    </span>
  )
}

/*
 * Avatars. A card mounts and unmounts as the virtual list scrolls and as tabs
 * reset, so each avatar used to be downloaded again every time it appeared.
 * Now one object URL per avatar path is kept for the session, the last copy is
 * kept on disk so the next launch paints it at once, and the server is asked
 * once per session for a fresh copy.
 */
const avatars = new Map<string, string>()
const avatarFresh = new Set<string>()
const avatarInflight = new Map<string, Promise<void>>()
const avatarListeners = new Map<string, Set<(url: string) => void>>()
const AVATAR_DISK_PREFIX = "avatar:"

function publishAvatar(path: string, url: string) {
  avatars.set(path, url)
  for (const listener of avatarListeners.get(path) ?? []) listener(url)
}

function refreshAvatar(path: string, fetchBinary: (path: string) => Promise<{ blob: Blob }>): Promise<void> {
  if (avatarFresh.has(path)) return Promise.resolve()
  const pending = avatarInflight.get(path)
  if (pending) return pending
  const task = (async () => {
    if (!avatars.has(path)) {
      const stored = await readDisk(AVATAR_DISK_PREFIX + path)
      if (stored && !avatars.has(path)) publishAvatar(path, URL.createObjectURL(stored.blob))
    }
    const source = (await fetchBinary(path)).blob
    const displayed = await displayBlob(source, false).catch(() => ({ blob: source, width: 1, height: 1 }))
    avatarFresh.add(path)
    void writeDisk(AVATAR_DISK_PREFIX + path, displayed.blob, displayed.width || 1, displayed.height || 1)
    // Older object URLs stay valid: another mounted avatar may still show one.
    publishAvatar(path, URL.createObjectURL(displayed.blob))
  })().finally(() => avatarInflight.delete(path))
  avatarInflight.set(path, task)
  return task
}

/** Object URL for an authenticated avatar path, served from the session cache when possible. */
export function useAvatarUrl(path: string | undefined, fetchBinary: (path: string) => Promise<{ blob: Blob }>): string | null {
  const [url, setUrl] = useState<string | null>(() => (path ? avatars.get(path) ?? null : null))
  useEffect(() => {
    if (!path) {
      setUrl(null)
      return
    }
    const current = avatars.get(path) ?? null
    setUrl(current)
    let listeners = avatarListeners.get(path)
    if (!listeners) {
      listeners = new Set()
      avatarListeners.set(path, listeners)
    }
    const listener = (next: string) => setUrl(next)
    listeners.add(listener)
    void refreshAvatar(path, fetchBinary).catch(() => undefined)
    return () => {
      listeners?.delete(listener)
      if (listeners && listeners.size === 0) avatarListeners.delete(path)
    }
  }, [path, fetchBinary])
  return url
}
