import { Banner } from "@astryxdesign/core/Banner"
import { Button } from "@astryxdesign/core/Button"
import { IconButton } from "@astryxdesign/core/IconButton"
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl"
import { Capacitor } from "@capacitor/core"
import { App as CapApp } from "@capacitor/app"
import { takeBack } from "./lib/back.ts"
import { StatusBar, Style } from "@capacitor/status-bar"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { accountId, useSession } from "./auth/session.tsx"
import { catchUpIos, syncRegistration } from "./notify/sync.ts"
import { MemosPush } from "./notify/plugin.ts"
import { bindPressSprings, setHapticsEnabled, setMotionChoice, usePrefersReducedMotion } from "./lib/motion.ts"
import type { UiPrefs } from "./lib/prefs.ts"
import { MemosProvider, useMemos } from "./state/store.tsx"
import { CommentThread } from "./ui/Comments.tsx"
import { Composer } from "./ui/Composer.tsx"
import { MemoFocus } from "./ui/MemoFocus.tsx"
import { MemoList } from "./ui/MemoList.tsx"
import { bindTabSwipe } from "./ui/bindTabSwipe.ts"
import { resetStageScroll, trackStageScroll } from "./ui/tabScroll.ts"
import { TabBar, TAB_IDS, activeTabScroll, type TabBarHandle, type TabId } from "./ui/TabBar.tsx"
import { Calendar } from "./views/Calendar.tsx"
import { Settings } from "./views/Settings.tsx"
import { UpdatePrompt } from "./update/UpdatePrompt.tsx"
import { startUpdateChecks } from "./update/updater.ts"
import { SignIn } from "./views/SignIn.tsx"
import type { Memo } from "./api/types.ts"

export function App() {
  const session = useSession()
  useTheme(session.prefs)
  if (!session.ready) {
    return (
      <main className="boot">
        <p>Opening Memos…</p>
      </main>
    )
  }
  if (!session.account) return <SignIn />
  return (
    <MemosProvider key={accountId(session.account)}>
      <Shell />
    </MemosProvider>
  )
}

const NO_PEOPLE: { name: string; label: string; count: number }[] = []
const noAuthor = () => undefined

function Shell() {
  const session = useSession()
  const store = useMemos()
  const [tab, setTab] = useState<TabId>(session.prefs.startTab)
  const [seen, setSeen] = useState<Record<TabId, boolean>>({
    feed: session.prefs.startTab === "feed",
    calendar: session.prefs.startTab === "calendar",
    mine: session.prefs.startTab === "mine",
    settings: session.prefs.startTab === "settings",
  })
  const [adding, setAdding] = useState(false)
  const [composer, setComposer] = useState<Memo | null | "closed">("closed")
  const [composeDay, setComposeDay] = useState<string | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [focus, setFocus] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkVis, setBulkVis] = useState<"PRIVATE" | "PROTECTED" | "PUBLIC">("PROTECTED")
  const openThread = store.openThread
  const threadMemo = store.thread
  const reduced = usePrefersReducedMotion()
  const reducedRef = useRef(reduced)
  reducedRef.current = reduced
  const appRef = useRef<HTMLDivElement>(null)
  const tabBarRef = useRef<TabBarHandle>(null)
  const tabRef = useRef(tab)
  tabRef.current = tab

  useEffect(() => {
    startUpdateChecks()
  }, [])

  useEffect(() => {
    const root = appRef.current
    if (!root) return
    const unbindSprings = bindPressSprings(root, () => reducedRef.current)
    const unbindScroll = trackStageScroll(root)
    return () => {
      unbindSprings()
      unbindScroll()
    }
  }, [])

  // Stable handlers, so a tab change does not re-render every list, card and calendar.
  const { setVisibility, setPinned, removeMemo, toggleReaction, ensureMine } = store
  const editMemo = useCallback((memo: Memo) => setComposer(memo), [])
  const changeVisibility = useCallback(
    (memo: Memo, visibility: "PRIVATE" | "PROTECTED" | "PUBLIC") => void setVisibility(memo.name, visibility),
    [setVisibility],
  )
  const togglePin = useCallback((memo: Memo) => void setPinned(memo.name, !memo.pinned), [setPinned])
  const deleteMemo = useCallback((memo: Memo) => void removeMemo(memo.name), [removeMemo])
  const react = useCallback((memo: Memo, reactionType: string) => void toggleReaction(memo, reactionType), [toggleReaction])
  const toggleSelected = useCallback(
    (name: string) =>
      setSelected((current) => {
        const next = new Set(current)
        if (next.has(name)) next.delete(name)
        else next.add(name)
        return next
      }),
    [],
  )
  const toggleSelecting = useCallback(() => {
    setSelecting((value) => !value)
    setSelected(new Set())
    ensureMine()
  }, [ensureMine])
  const calendarEdit = useCallback((memo: Memo) => {
    setComposeDay(null)
    setComposer(memo)
  }, [])
  const calendarCompose = useCallback((day: string) => {
    setComposeDay(day)
    setComposer(null)
  }, [])
  const addAccount = useCallback(() => setAdding(true), [])

  const startOnMine = useRef(session.prefs.startTab === "mine")
  useEffect(() => {
    if (!startOnMine.current) return
    startOnMine.current = false
    store.ensureMine()
  }, [store])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const handle = CapApp.addListener("backButton", () => {
      if (takeBack()) return
      if (threadMemo) openThread(null)
      else if (focus) setFocus(null)
      else if (composer !== "closed") setComposer("closed")
      else if (adding) setAdding(false)
      else if (selecting) setSelecting(false)
      else if (tab !== "feed") setTab("feed")
      else void CapApp.exitApp()
    })
    return () => {
      void handle.then((listener) => listener.remove())
    }
  }, [adding, composer, focus, openThread, selecting, tab, threadMemo])

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !session.account) return
    let gone = false
    const open = MemosPush.addListener("open", (event) => {
      if (!event.memo?.startsWith("memos/")) return
      setFocus(event.memo)
      setTab("feed")
    })
    void MemosPush.consumeOpen()
      .then((result) => {
        if (gone || !result.memo?.startsWith("memos/")) return
        setFocus(result.memo)
        setTab("feed")
      })
      .catch(() => undefined)
    const state = CapApp.addListener("appStateChange", ({ isActive }) => {
      if (!isActive || !session.account) return
      if (Capacitor.getPlatform() === "ios") void catchUpIos()
      if (Capacitor.getPlatform() === "android") void syncRegistration(session.account)
    })
    if (Capacitor.getPlatform() === "ios") void catchUpIos()
    if (Capacitor.getPlatform() === "android") void syncRegistration(session.account)
    return () => {
      gone = true
      void open.then((handle) => handle.remove()).catch(() => undefined)
      void state.then((handle) => handle.remove()).catch(() => undefined)
    }
  }, [session.account])

  const openTab = (next: TabId) => {
    setTab(next)
    setSeen((current) => ({ ...current, [next]: true }))
    if (next === "mine") store.ensureMine()
    if (next !== "mine") setSelecting(false)
  }
  const openTabRef = useRef(openTab)
  openTabRef.current = openTab

  useLayoutEffect(() => {
    const root = appRef.current
    if (!root || root.classList.contains("tab-swipe")) return
    for (const id of TAB_IDS) resetStageScroll(root.querySelector(`[data-tab="${id}"]`))
  }, [tab])
  const blockSwipe = useRef(false)
  blockSwipe.current = composer !== "closed" || selecting || focus !== null || threadMemo != null

  useEffect(() => {
    const root = appRef.current
    if (!root) return
    return bindTabSwipe(root, {
      reduced: () => reducedRef.current,
      blocked: () => blockSwipe.current,
      index: () => Math.max(0, TAB_IDS.indexOf(tabRef.current)),
      reveal: (id) => {
        setSeen((current) => (current[id] ? current : { ...current, [id]: true }))
        if (id === "mine") store.ensureMine()
      },
      commit: (id) => openTabRef.current(id),
      bar: () => tabBarRef.current,
    })
    // Rebind only when the signed-in shell mounts. Live values are read from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.account])

  const people = useMemo(
    () =>
      store.directory
        .map((item) => {
          const name = item.name.replace(/\/stats$/, "")
          const user = store.users[name]
          return { name, label: user?.displayName || user?.username || name.replace("users/", ""), count: item.totalMemoCount }
        })
        .filter((person) => person.name.startsWith("users/"))
        .sort((a, b) => b.count - a.count),
    [store.directory, store.users],
  )

  const account = session.account
  if (!account) return null
  if (adding) return <SignIn onCancel={() => setAdding(false)} />

  const editing = composer !== "closed" ? composer : null
  const composerOpen = composer !== "closed"

  return (
    <div className="app" ref={appRef}>
      <div data-tab="feed" className={tab === "feed" ? "stage" : "stage hidden-stage"} hidden={tab !== "feed"}>
        <MemoList
          title={account.user.displayName || account.user.username}
          list={store.feed}
          users={store.users}
          server={account.serverUrl}
          me={account.user.name}
          author={store.author}
          tag={store.tag}
          people={people}
          tagCounts={store.tagCounts}
          onAuthor={store.setAuthor}
          onTag={store.setTag}
          onRefresh={store.refreshFeed}
          onLoadMore={store.loadMoreFeed}
          fetchBinary={store.fetchBinary}
          onEdit={editMemo}
          onVisibility={changeVisibility}
          onPin={togglePin}
          onDelete={deleteMemo}
          reactionsFor={store.reactionsFor}
          reactionBusy={store.reactionBusy}
          onReact={react}
          onComments={store.openThread}
          gesture
        />
      </div>
      {seen.calendar ? (
        <div data-tab="calendar" className={tab === "calendar" ? "stage" : "stage hidden-stage"} hidden={tab !== "calendar"}>
          <Calendar onEdit={calendarEdit} onCompose={calendarCompose} />
        </div>
      ) : null}
      {seen.mine ? (
        <div data-tab="mine" className={tab === "mine" ? "stage" : "stage hidden-stage"} hidden={tab !== "mine"}>
          <MemoList
            title="Mine"
            subtitle="Only your memos"
            list={store.mine}
            users={store.users}
            server={account.serverUrl}
            me={account.user.name}
            author={account.user.name}
            tag={store.tag}
            people={NO_PEOPLE}
            tagCounts={store.tagCounts}
            onAuthor={noAuthor}
            onTag={store.setTag}
            onRefresh={store.refreshMine}
            onLoadMore={store.loadMoreMine}
            fetchBinary={store.fetchBinary}
            onEdit={editMemo}
            onVisibility={changeVisibility}
            onPin={togglePin}
            onDelete={deleteMemo}
            reactionsFor={store.reactionsFor}
            reactionBusy={store.reactionBusy}
            onReact={react}
            onComments={store.openThread}
            selectable={selecting}
            selected={selected}
            onToggle={toggleSelected}
            onToggleSelect={toggleSelecting}
            showPeople={false}
          />
        </div>
      ) : null}
      {seen.settings ? (
        <div data-tab="settings" className={tab === "settings" ? "stage" : "stage hidden-stage"} hidden={tab !== "settings"}>
          <Settings onAdd={addAccount} />
        </div>
      ) : null}
      {selecting && tab === "mine" ? (
        <div className="bulk-bar">
          <span>{selected.size} selected</span>
          <SegmentedControl label="Visibility" value={bulkVis} size="sm" layout="fill" onChange={(value) => setBulkVis(value as typeof bulkVis)}>
            <SegmentedControlItem value="PRIVATE" label="Private" />
            <SegmentedControlItem value="PROTECTED" label="Workspace" />
            <SegmentedControlItem value="PUBLIC" label="Public" />
          </SegmentedControl>
          <Button
            label="Apply"
            variant="primary"
            size="sm"
            isDisabled={selected.size === 0}
            onClick={() => {
              void store.bulkVisibility([...selected], bulkVis).then(() => setSelected(new Set()))
            }}
          />
        </div>
      ) : null}
      {tab !== "settings" && !composerOpen && !selecting ? (
        <IconButton
          className="fab"
          label="New memo"
          elevation="high"
          size="lg"
          variant="primary"
          icon={
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          }
          onClick={() => { setComposeDay(null); setComposer(null) }}
        />
      ) : null}
      <TabBar
        ref={tabBarRef}
        value={tab}
        onChange={openTab}
        onReselect={() => {
          document.querySelector<HTMLElement>(".stage:not([hidden]) .scroller")?.scrollTo({
            top: 0,
            behavior: activeTabScroll(reduced),
          })
        }}
      />
      {focus ? <MemoFocus key={focus} name={focus} onClose={() => setFocus(null)} /> : null}
      {store.thread ? <CommentThread key={store.thread.name} /> : null}
      {composerOpen ? (
        <Composer
          editing={editing}
          presetDay={composeDay}
          loadDraft={store.loadDraft}
          saveDraft={store.saveDraft}
          clearDraft={store.clearDraft}
          onClose={() => { setComposeDay(null); setComposer("closed") }}
          onSave={store.saveMemo}
        />
      ) : null}
      <div className="toasts">
        <UpdatePrompt />
        {store.toasts.map((item) => (
          <Banner
            key={item.id}
            status={item.tone === "err" ? "error" : "info"}
            title={item.text}
            collapsible={false}
            isDismissable
            onDismiss={() => store.dismissToast(item.id)}
          />
        ))}
      </div>
      <span className="sr">{reduced ? "Reduced motion" : ""}</span>
    </div>
  )
}

function useTheme(prefs: UiPrefs) {
  const seenTheme = useRef<string | null>(null)
  useEffect(() => {
    const root = document.documentElement
    const paintTheme = () => {
      if (prefs.theme === "system") root.removeAttribute("data-theme")
      else root.dataset.theme = prefs.theme
    }
    const reduced =
      prefs.motion === "reduce" || window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const view = document as Document & { startViewTransition?: (update: () => void) => void }
    const crossfade = seenTheme.current !== null && seenTheme.current !== prefs.theme && !reduced && view.startViewTransition
    seenTheme.current = prefs.theme
    if (crossfade && view.startViewTransition) view.startViewTransition(paintTheme)
    else paintTheme()
    root.dataset.text = prefs.text
    root.dataset.accent = prefs.accent
    root.dataset.density = prefs.density
    root.dataset.motion = prefs.motion === "reduce" ? "reduce" : "system"
    setMotionChoice(prefs.motion)
    setHapticsEnabled(prefs.haptics)
    if (Capacitor.isNativePlatform()) {
      void MemosPush.setContentPreview({ enabled: prefs.previewContent }).catch(() => undefined)
    }
    const dark =
      prefs.theme === "dark" || (prefs.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
    if (Capacitor.isNativePlatform()) {
      void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => undefined)
      void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => undefined)
    }
  }, [prefs])
}
