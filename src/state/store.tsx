import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ApiError, MemosClient, friendlyError } from "../api/client.ts"
import { buildMemoFilter } from "../api/filters.ts"
import { PAGE_SIZE, type Attachment, type Memo, type MemoDraft, type Reaction, type User, type UserStats, type Visibility } from "../api/types.ts"
import { secureStore } from "../auth/secure.ts"
import { useSession } from "../auth/session.tsx"
import { catchUpIos, rememberLatest, syncRegistration } from "../notify/sync.ts"
import {
  beginComment,
  canDeleteComment,
  commitComment,
  commitDeleteComment,
  detachComment,
  finishComment,
  isCommentMemo,
  mergeComments,
  replaceCommentRelations,
  topLevelMemos,
} from "../lib/comments.ts"
import { mergePage, memoMatches, normalizeMemo, replaceMemo, safeFilename, sortMemos, type EditableVisibility } from "../lib/memo.ts"
import { canReactTo, commitReactionToggle, optimisticReactions } from "../lib/reactions.ts"
import { warmMediaCache } from "../lib/media.tsx"
import { localTimeZone } from "../lib/calendar.ts"
import { sameMemoDay } from "../lib/datetime.ts"
import { pulse } from "../lib/motion.ts"

export type ListState = {
  memos: Memo[]
  nextPageToken: string
  done: boolean
  loading: boolean
  refreshing: boolean
  loadingMore: boolean
  error: string | null
  fromCache: boolean
}

export type SaveInput = {
  content: string
  visibility: EditableVisibility
  pinned: boolean
  files: File[]
  kept: Attachment[]
  /** RFC3339. Written as create_time, which is what the 26.11 calendar counts. */
  createTime: string
}

type Toast = { id: number; text: string; tone: "ok" | "err" }

type StoreValue = {
  feed: ListState
  mine: ListState
  users: Record<string, User>
  stats: UserStats[]
  directory: UserStats[]
  tagCounts: Record<string, number>
  author: string | null
  tag: string | null
  setAuthor: (name: string | null) => void
  setTag: (tag: string | null) => void
  refreshFeed: () => Promise<void>
  loadMoreFeed: () => Promise<void>
  refreshMine: () => Promise<void>
  loadMoreMine: () => Promise<void>
  ensureMine: () => void
  weekStart: number
  toasts: Toast[]
  dismissToast: (id: number) => void
  fetchBinary: (path: string) => Promise<{ blob: Blob }>
  setVisibility: (name: string, visibility: EditableVisibility) => Promise<void>
  setPinned: (name: string, pinned: boolean) => Promise<void>
  removeMemo: (name: string) => Promise<void>
  bulkVisibility: (names: string[], visibility: EditableVisibility) => Promise<void>
  saveMemo: (editing: Memo | null, input: SaveInput) => Promise<void>
  loadDraft: (id: string) => Promise<MemoDraft | null>
  saveDraft: (id: string, draft: MemoDraft) => Promise<void>
  clearDraft: (id: string) => Promise<void>
  clearCache: () => Promise<void>
  revision: number
  reactionsFor: (memo: Memo) => Reaction[]
  reactionBusy: Readonly<Record<string, true>>
  toggleReaction: (memo: Memo, reactionType: string) => Promise<void>
  thread: Memo | null
  openThread: (memo: Memo | null) => void
  threadFor: (name: string) => ThreadState
  commentBusy: Readonly<Record<string, true>>
  loadComments: (memo: Memo, reset?: boolean) => Promise<void>
  addComment: (memo: Memo, content: string) => Promise<boolean>
  deleteComment: (parent: Memo, comment: Memo) => Promise<void>
  commentRelationsFor: (memo: Memo) => Memo["relations"] | undefined
}

type ThreadState = {
  comments: Memo[]
  nextPageToken: string
  loading: boolean
  error: string | null
}

const EMPTY_THREAD: ThreadState = { comments: [], nextPageToken: "", loading: false, error: null }

const ORDER = "pinned desc, create_time desc"

const emptyList = (): ListState => ({
  memos: [],
  nextPageToken: "",
  done: false,
  loading: true,
  refreshing: false,
  loadingMore: false,
  error: null,
  fromCache: false,
})

const StoreContext = createContext<StoreValue | null>(null)

function cacheKey(server: string, user: string): string {
  return `cache.v1:${server}|${user}`
}

function draftStorageKey(server: string, user: string, id: string): string {
  return `draft.v1:${server}|${user}:${id}`
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ""
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

export function MemosProvider({ children }: { children: ReactNode }) {
  const session = useSession()
  const account = session.account
  if (!account) throw new Error("Memos require a signed-in account")

  const client = useMemo(() => new MemosClient(account.serverUrl, account.token), [account.serverUrl, account.token])
  const kv = useMemo(() => secureStore(), [])
  const [feed, setFeed] = useState<ListState>(emptyList)
  const [mine, setMine] = useState<ListState>(emptyList)
  const [users, setUsers] = useState<Record<string, User>>({ [account.user.name]: account.user })
  const [stats, setStats] = useState<UserStats[]>([])
  const [directory, setDirectory] = useState<UserStats[]>([])
  const [author, setAuthorState] = useState<string | null>(null)
  const [tag, setTagState] = useState<string | null>(null)
  const [weekStart, setWeekStart] = useState(0)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [revision, setRevision] = useState(0)
  const [reactionByName, setReactionByName] = useState<Record<string, Reaction[]>>({})
  const [reactionBusy, setReactionBusy] = useState<Record<string, true>>({})
  const reactionFlight = useRef(new Set<string>())
  const [threads, setThreads] = useState<Record<string, ThreadState>>({})
  const [thread, setThread] = useState<Memo | null>(null)
  const [commentBusy, setCommentBusy] = useState<Record<string, true>>({})
  const commentFlight = useRef(new Set<string>())
  const [commentRelations, setCommentRelations] = useState<Record<string, Memo["relations"]>>({})
  const threadsRef = useRef(threads)
  const threadRef = useRef(thread)
  threadsRef.current = threads
  threadRef.current = thread
  useEffect(() => {
    warmMediaCache()
  }, [])
  const bump = useCallback(() => setRevision((current) => current + 1), [])
  const toastSeq = useRef(1)
  const feedGen = useRef(0)
  const mineGen = useRef(0)
  const feedRef = useRef(feed)
  const mineRef = useRef(mine)
  const usersRef = useRef(users)
  feedRef.current = feed
  mineRef.current = mine
  usersRef.current = users

  const toast = useCallback((text: string, tone: Toast["tone"]) => {
    const id = toastSeq.current++
    setToasts((current) => [...current.slice(-3), { id, text, tone }])
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 4200)
  }, [])

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id))
  }, [])

  const handleAuth = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.kind === "unauthorized") {
        void session.expire("This sign-in is no longer valid.")
        return true
      }
      return false
    },
    [session],
  )

  const rememberUsers = useCallback(
    async (names: string[]) => {
      const missing = [...new Set(names.filter((name) => name.startsWith("users/") && !usersRef.current[name]))]
      if (missing.length === 0) return
      try {
        const response = await client.batchGetUsers(missing.slice(0, 100))
        setUsers((current) => {
          const next = { ...current }
          for (const user of response.users ?? []) next[user.name] = user
          return next
        })
      } catch {
        /* initials are enough when a profile can't be read */
      }
    },
    [client],
  )

  const loadList = useCallback(
    async (which: "feed" | "mine", reset: boolean, filter: string) => {
      const genRef = which === "feed" ? feedGen : mineGen
      const setList = which === "feed" ? setFeed : setMine
      const current = which === "feed" ? feedRef.current : mineRef.current
      if (!reset && (current.done || current.loadingMore)) return
      const gen = reset ? ++genRef.current : genRef.current
      setList((list) => ({
        ...list,
        loading: reset ? list.memos.length === 0 : list.loading,
        refreshing: reset && list.memos.length > 0,
        loadingMore: !reset,
        error: null,
      }))
      const catchUp = which === "feed" && reset && !filter ? catchUpIos() : Promise.resolve()
      try {
        const page = await client.listMemos({
          pageSize: PAGE_SIZE,
          pageToken: reset ? undefined : current.nextPageToken,
          filter,
          orderBy: ORDER,
        })
        if (gen !== genRef.current) return
        const memos = topLevelMemos((page.memos ?? []).map((memo) => normalizeMemo(memo)))
        const token = page.nextPageToken ?? ""
        setList((list) => {
          const combined = sortMemos(reset ? memos : mergePage(list.memos, memos))
          return {
            memos: combined,
            nextPageToken: token,
            done: token === "",
            loading: false,
            refreshing: false,
            loadingMore: false,
            error: null,
            fromCache: false,
          }
        })
        void rememberUsers(memos.map((memo) => memo.creator))
        setReactionByName((current) => {
          const next = { ...current }
          for (const memo of memos) {
            if (!reactionFlight.current.has(memo.name)) delete next[memo.name]
          }
          return next
        })
        if (which === "feed" && reset && !filter) {
          const snapshot = { savedAt: Date.now(), memos: memos.slice(0, 120) }
          void kv.set(cacheKey(account.serverUrl, account.user.name), JSON.stringify(snapshot)).catch(() => undefined)
          await catchUp
          await rememberLatest(`${account.serverUrl}|${account.user.name}`, memos).catch(() => undefined)
          void syncRegistration(account)
        }
      } catch (error) {
        if (gen !== genRef.current) return
        if (handleAuth(error)) return
        setList((list) => ({
          ...list,
          loading: false,
          refreshing: false,
          loadingMore: false,
          error: friendlyError(error, "load"),
        }))
      }
    },
    [account, client, handleAuth, kv, rememberUsers],
  )

  const feedFilter = buildMemoFilter({ creator: author, tag })
  const mineFilter = buildMemoFilter({ creator: account.user.name, tag })

  useEffect(() => {
    let cancel = false
    const gen = ++feedGen.current
    setFeed(emptyList())
    ;(async () => {
      if (!feedFilter) {
        const raw = await kv.get(cacheKey(account.serverUrl, account.user.name))
        if (!cancel && raw && gen === feedGen.current) {
          try {
            const cached = JSON.parse(raw) as { memos?: Memo[] }
            if (cached.memos?.length) {
              setFeed({
                memos: topLevelMemos(cached.memos.map((memo) => normalizeMemo(memo))),
                nextPageToken: "",
                done: false,
                loading: true,
                refreshing: true,
                loadingMore: false,
                error: null,
                fromCache: true,
              })
              void rememberUsers(cached.memos.map((memo) => memo.creator))
            }
          } catch {
            /* ignore a damaged cache */
          }
        }
      }
      if (cancel || gen !== feedGen.current) return
      await loadList("feed", true, feedFilter)
    })()
    return () => {
      cancel = true
    }
  }, [account.serverUrl, account.token, account.user.name, feedFilter, kv, loadList, rememberUsers])

  useEffect(() => {
    let cancel = false
    ;(async () => {
      try {
        const [filtered, all, setting] = await Promise.all([
          client.listStats(buildMemoFilter({ creator: author, tag }) || undefined),
          client.listStats(author ? buildMemoFilter({ creator: author }) : undefined),
          client.generalSetting(),
        ])
        if (cancel) return
        setStats(filtered.userStats ?? [])
        setDirectory(all.userStats ?? [])
        setWeekStart(setting.generalSetting?.weekStartDayOffset ?? 0)
        const names = [...(filtered.userStats ?? []), ...(all.userStats ?? [])].map((item) => item.name.replace(/\/stats$/, ""))
        void rememberUsers(names)
      } catch (error) {
        handleAuth(error)
      }
    })()
    return () => {
      cancel = true
    }
  }, [account.token, author, client, handleAuth, rememberUsers, tag])

  const refreshFeed = useCallback(() => loadList("feed", true, feedFilter), [feedFilter, loadList])
  const loadMoreFeed = useCallback(() => loadList("feed", false, feedFilter), [feedFilter, loadList])
  const refreshMine = useCallback(() => loadList("mine", true, mineFilter), [loadList, mineFilter])
  const loadMoreMine = useCallback(() => loadList("mine", false, mineFilter), [loadList, mineFilter])
  const mineLoaded = useRef("")
  const ensureMine = useCallback(() => {
    if (mineLoaded.current === mineFilter && mineRef.current.memos.length > 0 && !mineRef.current.error) return
    mineLoaded.current = mineFilter
    void loadList("mine", true, mineFilter)
  }, [loadList, mineFilter])

  const refreshStats = useCallback(async () => {
    try {
      const [filtered, all] = await Promise.all([
        client.listStats(buildMemoFilter({ creator: author, tag }) || undefined),
        client.listStats(author ? buildMemoFilter({ creator: author }) : undefined),
      ])
      setStats(filtered.userStats ?? [])
      setDirectory(all.userStats ?? [])
    } catch (error) {
      handleAuth(error)
    }
  }, [author, client, handleAuth, tag])

  const patchBoth = useCallback(
    (name: string, next: Memo | null) => {
      const apply = (list: ListState, filter: { creator?: string | null; tag?: string | null }): ListState => {
        if (!next || isCommentMemo(next) || !memoMatches(next, filter)) {
          return { ...list, memos: list.memos.filter((memo) => memo.name !== name) }
        }
        return { ...list, memos: replaceMemo(list.memos, name, next) }
      }
      setFeed((list) => apply(list, { creator: author, tag }))
      setMine((list) => apply(list, { creator: account.user.name, tag }))
    },
    [account.user.name, author, tag],
  )

  const findMemo = useCallback((name: string) => {
    return [...feedRef.current.memos, ...mineRef.current.memos].find((memo) => memo.name === name)
  }, [])

  const paintReactions = useCallback((name: string, reactions: Reaction[]) => {
    const apply = (list: ListState): ListState => ({
      ...list,
      memos: list.memos.map((memo) => (memo.name === name ? { ...memo, reactions } : memo)),
    })
    setFeed(apply)
    setMine(apply)
    setReactionByName((current) => ({ ...current, [name]: reactions }))
  }, [])

  const reactionsFor = useCallback(
    (memo: Memo) => reactionByName[memo.name] ?? findMemo(memo.name)?.reactions ?? memo.reactions ?? [],
    [findMemo, reactionByName],
  )

  const toggleReaction = useCallback(
    async (memo: Memo, reactionType: string) => {
      if (!canReactTo(memo, account.user.name) || reactionFlight.current.has(memo.name)) return
      const current = reactionByName[memo.name] ?? findMemo(memo.name)?.reactions ?? memo.reactions ?? []
      const source = { ...memo, reactions: current }
      reactionFlight.current.add(memo.name)
      setReactionBusy((currentBusy) => ({ ...currentBusy, [memo.name]: true }))
      paintReactions(memo.name, optimisticReactions(current, account.user.name, reactionType))
      try {
        const confirmed = await commitReactionToggle(client, source, account.user.name, reactionType)
        paintReactions(memo.name, confirmed)
        pulse("ok")
      } catch (error) {
        paintReactions(memo.name, current)
        if (!handleAuth(error)) {
          toast(friendlyError(error, "save"), "err")
          pulse("err")
        }
      } finally {
        reactionFlight.current.delete(memo.name)
        setReactionBusy((currentBusy) => {
          const next = { ...currentBusy }
          delete next[memo.name]
          return next
        })
      }
    },
    [account.user.name, client, findMemo, handleAuth, paintReactions, reactionByName, toast],
  )

  const paintParent = useCallback(
    (name: string, next: Memo | null) => {
      patchBoth(name, next)
      setThread((current) => (current?.name === name ? next : current))
      setCommentRelations((current) => {
        if (!next) {
          if (!(name in current)) return current
          const copy = { ...current }
          delete copy[name]
          return copy
        }
        return { ...current, [name]: next.relations ?? [] }
      })
    },
    [patchBoth],
  )

  const commentRelationsFor = useCallback(
    (memo: Memo) => (memo.name in commentRelations ? commentRelations[memo.name] : undefined),
    [commentRelations],
  )

  const commentLoads = useRef(new Set<string>())
  const loadComments = useCallback(
    async (memo: Memo, reset = true) => {
      const current = threadsRef.current[memo.name]
      if (reset && commentLoads.current.has(memo.name)) return
      if (!reset && (current?.loading || !current?.nextPageToken)) return
      if (reset) commentLoads.current.add(memo.name)
      setThreads((map) => ({
        ...map,
        [memo.name]: {
          comments: map[memo.name]?.comments ?? [],
          nextPageToken: reset ? "" : (map[memo.name]?.nextPageToken ?? ""),
          loading: true,
          error: null,
        },
      }))
      try {
        const page = await client.listMemoComments(memo.name, {
          pageSize: 100,
          pageToken: reset ? undefined : current?.nextPageToken,
        })
        const incoming = (page.comments ?? []).map((item) => normalizeMemo(item))
        const keepPending = commentFlight.current.has(memo.name)
        setThreads((map) => ({
          ...map,
          [memo.name]: {
            comments: mergeComments(map[memo.name]?.comments ?? [], incoming, reset, keepPending),
            nextPageToken: page.nextPageToken ?? "",
            loading: false,
            error: null,
          },
        }))
        void rememberUsers(incoming.map((item) => item.creator))
        if (!keepPending && reset && !page.nextPageToken) {
          const live = findMemo(memo.name) ?? (threadRef.current?.name === memo.name ? threadRef.current : null)
          if (live) paintParent(live.name, replaceCommentRelations(live, incoming))
        }
      } catch (error) {
        if (handleAuth(error)) return
        setThreads((map) => ({
          ...map,
          [memo.name]: {
            comments: map[memo.name]?.comments ?? [],
            nextPageToken: map[memo.name]?.nextPageToken ?? "",
            loading: false,
            error: friendlyError(error, "load"),
          },
        }))
      } finally {
        if (reset) commentLoads.current.delete(memo.name)
      }
    },
    [client, findMemo, handleAuth, paintParent, rememberUsers],
  )

  const openThread = useCallback(
    (memo: Memo | null) => {
      setThread(memo)
      if (!memo) return
      setThreads((map) => ({
        ...map,
        [memo.name]: {
          comments: map[memo.name]?.comments ?? [],
          nextPageToken: map[memo.name]?.nextPageToken ?? "",
          loading: true,
          error: null,
        },
      }))
      void loadComments(memo, true)
    },
    [loadComments],
  )

  const addComment = useCallback(
    async (memo: Memo, content: string) => {
      const live = findMemo(memo.name) ?? (threadRef.current?.name === memo.name ? threadRef.current : memo)
      if (commentFlight.current.has(live.name)) return false
      const previousComments = threadsRef.current[live.name]?.comments ?? []
      const started = beginComment(live, previousComments, account.user.name, content, `local/${crypto.randomUUID()}`, new Date().toISOString())
      commentFlight.current.add(live.name)
      setCommentBusy((current) => ({ ...current, [live.name]: true }))
      setThreads((map) => ({
        ...map,
        [live.name]: {
          comments: started.comments,
          nextPageToken: map[live.name]?.nextPageToken ?? "",
          loading: false,
          error: null,
        },
      }))
      paintParent(live.name, started.parent)
      try {
        const saved = normalizeMemo(await commitComment(client, live, account.user.name, started.pending.content))
        const finished = finishComment(started.parent, started.comments, started.pending.name, saved)
        setThreads((map) => ({
          ...map,
          [live.name]: {
            comments: finished.comments,
            nextPageToken: map[live.name]?.nextPageToken ?? "",
            loading: false,
            error: null,
          },
        }))
        paintParent(live.name, finished.parent)
        void rememberUsers([saved.creator])
        pulse("ok")
        bump()
        return true
      } catch (error) {
        setThreads((map) => ({
          ...map,
          [live.name]: {
            comments: previousComments,
            nextPageToken: map[live.name]?.nextPageToken ?? "",
            loading: false,
            error: null,
          },
        }))
        paintParent(live.name, live)
        if (!handleAuth(error)) pulse("err")
        if (error instanceof ApiError) throw new Error(friendlyError(error, "save"))
        throw error instanceof Error ? error : new Error("The server didn't accept that comment.")
      } finally {
        commentFlight.current.delete(live.name)
        setCommentBusy((current) => {
          const next = { ...current }
          delete next[live.name]
          return next
        })
      }
    },
    [account.user.name, bump, client, findMemo, handleAuth, paintParent, rememberUsers],
  )

  const deleteComment = useCallback(
    async (parent: Memo, comment: Memo) => {
      if (!canDeleteComment(comment, account.user.name)) return
      const live = findMemo(parent.name) ?? (threadRef.current?.name === parent.name ? threadRef.current : parent)
      const previousComments = threadsRef.current[live.name]?.comments ?? []
      setThreads((map) => ({
        ...map,
        [live.name]: {
          comments: previousComments.filter((item) => item.name !== comment.name),
          nextPageToken: map[live.name]?.nextPageToken ?? "",
          loading: map[live.name]?.loading ?? false,
          error: null,
        },
      }))
      paintParent(live.name, detachComment(live, comment.name))
      try {
        await commitDeleteComment(client, comment, account.user.name)
        pulse("ok")
        bump()
      } catch (error) {
        setThreads((map) => ({
          ...map,
          [live.name]: {
            comments: previousComments,
            nextPageToken: map[live.name]?.nextPageToken ?? "",
            loading: false,
            error: null,
          },
        }))
        paintParent(live.name, live)
        if (!handleAuth(error)) {
          toast(friendlyError(error, "save"), "err")
          pulse("err")
        }
      }
    },
    [account.user.name, bump, client, findMemo, handleAuth, paintParent, toast],
  )

  const setVisibility = useCallback(
    async (name: string, visibility: EditableVisibility) => {
      const previous = findMemo(name)
      if (!previous) return
      patchBoth(name, { ...previous, visibility: visibility as Visibility })
      try {
        const saved = normalizeMemo(await client.updateMemo(name, { name, visibility }, "visibility"))
        patchBoth(name, saved)
        pulse("ok")
        bump()
        void refreshStats()
      } catch (error) {
        patchBoth(name, previous)
        if (!handleAuth(error)) {
          toast(friendlyError(error, "save"), "err")
          pulse("err")
        }
      }
    },
    [bump, client, findMemo, handleAuth, patchBoth, refreshStats, toast],
  )

  const setPinned = useCallback(
    async (name: string, pinned: boolean) => {
      const previous = findMemo(name)
      if (!previous) return
      patchBoth(name, { ...previous, pinned })
      try {
        const saved = normalizeMemo(await client.updateMemo(name, { name, pinned }, "pinned"))
        patchBoth(name, saved)
        pulse("ok")
        bump()
      } catch (error) {
        patchBoth(name, previous)
        if (!handleAuth(error)) {
          toast(friendlyError(error, "save"), "err")
          pulse("err")
        }
      }
    },
    [bump, client, findMemo, handleAuth, patchBoth, toast],
  )

  const removeMemo = useCallback(
    async (name: string) => {
      const previous = findMemo(name)
      if (!previous) return
      patchBoth(name, null)
      setThread((current) => (current?.name === name ? null : current))
      try {
        await client.deleteMemo(name)
        pulse("ok")
        bump()
        void refreshStats()
      } catch (error) {
        patchBoth(name, previous)
        if (!handleAuth(error)) {
          toast(friendlyError(error, "save"), "err")
          pulse("err")
        }
      }
    },
    [bump, client, findMemo, handleAuth, patchBoth, refreshStats, toast],
  )

  const bulkVisibility = useCallback(
    async (names: string[], visibility: EditableVisibility) => {
      const snapshots = new Map<string, Memo>()
      for (const name of names) {
        const memo = findMemo(name)
        if (!memo) continue
        snapshots.set(name, memo)
        patchBoth(name, { ...memo, visibility })
      }
      const keys = [...snapshots.keys()]
      const results = await Promise.allSettled(keys.map((name) => client.updateMemo(name, { name, visibility }, "visibility")))
      let failed = 0
      results.forEach((result, index) => {
        const name = keys[index]
        if (!name) return
        if (result.status === "fulfilled") patchBoth(name, normalizeMemo(result.value))
        else {
          failed += 1
          const previous = snapshots.get(name)
          if (previous) patchBoth(name, previous)
          if (result.reason instanceof ApiError && result.reason.kind === "unauthorized") {
            void session.expire("This sign-in is no longer valid.")
          }
        }
      })
      if (failed) {
        toast(
          failed === keys.length ? "Couldn't change those memos." : `${failed} memo${failed === 1 ? "" : "s"} stayed as they were.`,
          "err",
        )
        pulse("err")
      } else {
        toast(`Updated ${keys.length} memo${keys.length === 1 ? "" : "s"}.`, "ok")
        pulse("ok")
      }
      bump()
      void refreshStats()
    },
    [bump, client, findMemo, patchBoth, refreshStats, session, toast],
  )

  const saveMemo = useCallback(
    async (editing: Memo | null, input: SaveInput) => {
      const content = input.content.replace(/\s+$/g, "")
      if (!content && input.files.length === 0 && input.kept.length === 0) throw new Error("Write something first.")
      for (const file of input.files) {
        if (file.size > 8 * 1024 * 1024) throw new Error(`${safeFilename(file.name)} is over 8 MB.`)
      }
      const localName = editing?.name ?? `local/${crypto.randomUUID()}`
      const previous = editing ? findMemo(editing.name) ?? editing : null
      const optimistic = normalizeMemo({
        name: localName,
        creator: account.user.name,
        content,
        visibility: input.visibility,
        pinned: input.pinned,
        attachments: input.kept,
        tags: [],
        createTime: input.createTime || editing?.createTime || new Date().toISOString(),
        updateTime: new Date().toISOString(),
        pending: true,
      })
      patchBoth(localName, optimistic)
      try {
        const uploaded: Attachment[] = []
        let body = content
        for (const file of input.files) {
          const filename = safeFilename(file.name)
          const type = file.type || "application/octet-stream"
          const created = await client.createAttachment({ filename, type, content: await fileToBase64(file) })
          uploaded.push({ name: created.name, filename: created.filename || filename, type: created.type || type, size: created.size })
          if (type.startsWith("image/")) {
            const id = created.name.split("/")[1]
            body = `${body}${body ? "\n\n" : ""}![](/file/attachments/${id}/${encodeURIComponent(filename)})`
          }
        }
        const attachments = [...input.kept, ...uploaded]
        let saved: Memo
        const zone = localTimeZone()
        const kept = (memo: Memo) => !input.createTime || sameMemoDay(input.createTime, memo.createTime, zone)
        if (editing) {
          await client.updateMemo(
            editing.name,
            {
              name: editing.name,
              content: body,
              visibility: input.visibility,
              pinned: input.pinned,
              createTime: input.createTime,
            },
            "content,visibility,pinned,create_time",
          )
          await client.setAttachments(editing.name, attachments)
          saved = normalizeMemo(await client.getMemo(editing.name))
          if (!kept(saved)) throw new Error("The server didn't keep that date, so the memo was not changed.")
          patchBoth(editing.name, saved)
        } else {
          saved = normalizeMemo(
            await client.createMemo({ content: body, visibility: input.visibility, attachments, createTime: input.createTime }),
          )
          if (!kept(saved)) {
            await client.deleteMemo(saved.name).catch(() => undefined)
            throw new Error("The server didn't keep that date, so the memo was not posted.")
          }
          if (input.pinned) saved = normalizeMemo(await client.updateMemo(saved.name, { name: saved.name, pinned: true }, "pinned"))
          patchBoth(localName, null)
          patchBoth(saved.name, saved)
        }
        pulse("ok")
        bump()
        void refreshStats()
      } catch (error) {
        if (previous) patchBoth(editing?.name ?? localName, previous)
        else patchBoth(localName, null)
        if (!handleAuth(error)) pulse("err")
        if (error instanceof ApiError) throw new Error(friendlyError(error, "save"))
        throw error instanceof Error ? error : new Error("The server didn't accept that change.")
      }
    },
    [account.user.name, bump, client, findMemo, handleAuth, patchBoth, refreshStats],
  )

  const fetchBinary = useCallback((path: string) => client.fetchBinary(path), [client])
  const loadDraft = useCallback(
    async (id: string) => {
      const raw = await kv.get(draftStorageKey(account.serverUrl, account.user.name, id))
      if (!raw) return null
      try {
        return JSON.parse(raw) as MemoDraft
      } catch {
        return null
      }
    },
    [account.serverUrl, account.user.name, kv],
  )
  const saveDraft = useCallback(
    async (id: string, draft: MemoDraft) => {
      await kv.set(draftStorageKey(account.serverUrl, account.user.name, id), JSON.stringify(draft))
    },
    [account.serverUrl, account.user.name, kv],
  )
  const clearDraft = useCallback(
    async (id: string) => {
      await kv.remove(draftStorageKey(account.serverUrl, account.user.name, id))
    },
    [account.serverUrl, account.user.name, kv],
  )
  const clearCache = useCallback(async () => {
    await kv.remove(cacheKey(account.serverUrl, account.user.name))
    toast("Saved memos cleared from this device.", "ok")
  }, [account.serverUrl, account.user.name, kv, toast])

  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const item of directory) {
      for (const [name, count] of Object.entries(item.tagCounts ?? {})) counts[name] = (counts[name] ?? 0) + count
    }
    return counts
  }, [directory])

  const value: StoreValue = {
    feed,
    mine,
    users,
    stats,
    directory,
    tagCounts,
    author,
    tag,
    setAuthor: setAuthorState,
    setTag: setTagState,
    refreshFeed,
    loadMoreFeed,
    refreshMine,
    loadMoreMine,
    ensureMine,
    weekStart,
    toasts,
    dismissToast,
    fetchBinary,
    setVisibility,
    setPinned,
    removeMemo,
    bulkVisibility,
    saveMemo,
    loadDraft,
    saveDraft,
    clearDraft,
    clearCache,
    revision,
    reactionsFor,
    reactionBusy,
    toggleReaction,
    thread,
    openThread,
    threadFor: (name: string) => threads[name] ?? EMPTY_THREAD,
    commentBusy,
    loadComments,
    addComment,
    deleteComment,
    commentRelationsFor,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useMemos(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error("Memos store missing")
  return value
}
