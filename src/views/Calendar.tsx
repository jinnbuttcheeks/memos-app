import { Banner } from "@astryxdesign/core/Banner"
import { Button } from "@astryxdesign/core/Button"
import { MoreMenu } from "@astryxdesign/core/MoreMenu"
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl"
import { Capacitor } from "@capacitor/core"
import { Haptics, ImpactStyle } from "@capacitor/haptics"
import { animate } from "motion"
import { memo, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { MemosClient } from "../api/client.ts"
import { buildMemoFilter } from "../api/filters.ts"
import type { Memo } from "../api/types.ts"
import { useSession } from "../auth/session.tsx"
import { addDaysKey, bucketTimestamps, dayRangeIso, formatLocalDate, monthCells, parseLocalDate, shiftMonth, weekStartKey } from "../lib/calendar.ts"
import { dayHeading, formatClock, monthTitle, weekdayLabels } from "../lib/format.ts"
import { MemoMarkdown } from "../lib/markdown.tsx"
import { AuthImage } from "../lib/media.tsx"
import { shownMemo, topLevelMemos } from "../lib/comments.ts"
import { canEditMemo, normalizeMemo, VISIBILITY_OPTIONS, type EditableVisibility } from "../lib/memo.ts"
import { hapticsEnabled, lockSwipeAxis, monthSwipe, usePrefersReducedMotion } from "../lib/motion.ts"
import { useMemos } from "../state/store.tsx"
import { CommentButton, InlineComments } from "../ui/Comments.tsx"
import { useCardHold } from "../ui/HoldMenu.tsx"
import { useLongPress } from "../ui/useLongPress.ts"
import { MenuIcon, VisibilityBadge } from "../ui/MemoList.tsx"
import { MemoReactions } from "../ui/Reactions.tsx"

async function dayHaptic(): Promise<void> {
  if (!hapticsEnabled()) return
  try {
    if (Capacitor.isPluginAvailable("Haptics")) {
      await Haptics.impact({ style: ImpactStyle.Light })
      return
    }
  } catch {
    /* the web preview has no haptic motor */
  }
}

function CalendarView({ onEdit, onCompose }: { onEdit: (memo: Memo) => void; onCompose: (day: string) => void }) {
  const session = useSession()
  const store = useMemos()
  const account = session.account
  const today = new Date()
  const todayKey = formatLocalDate(today)
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() })
  const [selected, setSelected] = useState(todayKey)
  const [mode, setMode] = useState<"month" | "week">("month")
  const [weekAnchor, setWeekAnchor] = useState(todayKey)
  const reduced = usePrefersReducedMotion()
  const [preview, setPreview] = useState<string | null>(null)
  const heldDay = useRef<string | null>(null)
  const dayPress = useLongPress(() => {
    const key = heldDay.current
    if (!key) return
    setSelected(key)
    setWeekAnchor(key)
    onCompose(key)
    void dayHaptic()
  }, true)
  const releaseDay = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.currentTarget.classList.remove("holding")
  }
  const bindDay = (key: string) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      heldDay.current = key
      event.currentTarget.classList.add("holding")
      dayPress.onPointerDown(event)
    },
    onPointerUp: releaseDay,
    onPointerCancel: releaseDay,
    onClickCapture: dayPress.onClickCapture,
    onClick: (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (event.defaultPrevented) return
      setSelected(key)
      setWeekAnchor(key)
      popDay(event.currentTarget, reduced)
    },
    onContextMenu: (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.preventDefault()
      onCompose(key)
    },
  })
  const counts = useMemo(
    () => bucketTimestamps(store.stats.flatMap((item) => item.memoCreatedTimestamps ?? [])),
    [store.stats],
  )
  const client = useMemo(
    () => (account ? new MemosClient(account.serverUrl, account.token) : null),
    [account?.serverUrl, account?.token],
  )

  return (
    <div className="pane">
      <div className="topbar">
          <div className="title-row">
            <div>
              <h1>{mode === "month" ? monthTitle(cursor.year, cursor.month) : "This week"}</h1>
              <p>Memos from everyone you can see</p>
            </div>
            <Button
              label="Today"
              variant="ghost"
              size="sm"
              onClick={() => {
                const now = new Date()
                setCursor({ year: now.getFullYear(), month: now.getMonth() })
                const key = formatLocalDate(now)
                setSelected(key)
                setWeekAnchor(key)
              }}
            />
          </div>
          <SegmentedControl label="Calendar layout" value={mode} size="sm" layout="fill" onChange={(value) => setMode(value as "month" | "week")}>
            <SegmentedControlItem value="month" label="Month" />
            <SegmentedControlItem value="week" label="Week" />
          </SegmentedControl>
          {store.author || store.tag ? (
            <p className="banner quiet">
              Filtered{store.author ? ` · ${store.users[store.author]?.displayName || store.author.replace("users/", "")}` : ""}
              {store.tag ? ` · #${store.tag}` : ""}
            </p>
          ) : null}
        </div>
      <div className="scroller calendar-scroll">
        {mode === "month" ? (
          <Pager reduced={reduced} onShift={(delta) => setCursor((current) => shiftMonth(current.year, current.month, delta))}>
            <div className="weekdays">
              {weekdayLabels(store.weekStart).map((label, index) => (
                <span key={`${label}-${index}`}>{label}</span>
              ))}
            </div>
            <div className="month-grid">
              {monthCells(cursor.year, cursor.month, store.weekStart).map((cell) => {
                const count = counts.get(cell.key) ?? 0
                return (
                  <button
                    key={cell.key}
                    type="button"
                    className={`day ${cell.inMonth ? "" : "out"} ${count > 0 ? "has" : ""} ${cell.key === selected ? "selected" : ""} ${cell.key === todayKey ? "today" : ""}`}
                    aria-label={dayHeading(cell.key)}
                    {...bindDay(cell.key)}
                  >
                    <span>{cell.date.getDate()}</span>
                    {count > 0 ? <em>{count > 9 ? "9+" : count}</em> : <i />}
                  </button>
                )
              })}
            </div>
          </Pager>
        ) : (
          <Pager reduced={reduced} onShift={(delta) => setWeekAnchor((current) => addDaysKey(current, delta * 7))}>
            <div className="week-strip">
              {weekDays(weekAnchor, store.weekStart).map((key) => {
                const date = parseLocalDate(key)
                const count = counts.get(key) ?? 0
                return (
                  <button key={key} type="button" className={`week-day ${key === selected ? "selected" : ""}`} aria-label={dayHeading(key)} {...bindDay(key)}>
                    <small>{new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date)}</small>
                    <strong>{date.getDate()}</strong>
                    <em>{count > 0 ? count : ""}</em>
                  </button>
                )
              })}
            </div>
          </Pager>
        )}
        {client && account ? (
          <DayList
            client={client}
            day={selected}
            author={store.author}
            tag={store.tag}
            server={account.serverUrl}
            me={account.user.name}
            users={store.users}
            fetchBinary={store.fetchBinary}
            revision={store.revision}
            onEdit={onEdit}
            onPin={(name, pinned) => void store.setPinned(name, pinned)}
            onVisibility={store.setVisibility}
            onDelete={store.removeMemo}
            reactionsFor={store.reactionsFor}
            reactionBusy={store.reactionBusy}
            onReact={(target, reactionType) => void store.toggleReaction(target, reactionType)}
            onComments={store.openThread}
            commentRelationsFor={store.commentRelationsFor}
            onPreview={setPreview}
            onCompose={onCompose}
          />
        ) : null}
      </div>
      {preview && account ? (
        <button type="button" className="lightbox" onClick={() => setPreview(null)} aria-label="Close image">
          <AuthImage src={preview} server={account.serverUrl} alt="" fetchBinary={store.fetchBinary} className="lightbox-img" />
        </button>
      ) : null}
    </div>
  )
}

function popDay(button: HTMLElement, reduced: boolean) {
  if (reduced) return
  const el = button.querySelector("span, strong")
  if (!(el instanceof HTMLElement)) return
  el.classList.remove("pop")
  void el.offsetWidth
  el.classList.add("pop")
}

function weekDays(anchor: string, weekStart: number): string[] {
  const start = weekStartKey(parseLocalDate(anchor), weekStart)
  return Array.from({ length: 7 }, (_, index) => addDaysKey(start, index))
}

function Pager({
  reduced,
  onShift,
  children,
}: {
  reduced: boolean
  onShift: (delta: number) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const x = useRef(0)
  const origin = useRef<{ x: number; y: number } | null>(null)
  const axis = useRef<"none" | "x" | "y">("none")
  const samples = useRef<{ t: number; x: number }[]>([])
  const running = useRef<{ stop: () => void } | null>(null)

  const setX = (value: number) => {
    x.current = value
    if (ref.current) ref.current.style.transform = `translate3d(${value}px,0,0)`
  }

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return
    if (event.target instanceof Element && event.target.closest(".memo")) return
    running.current?.stop()
    origin.current = { x: event.clientX, y: event.clientY }
    axis.current = "none"
    samples.current = [{ t: event.timeStamp, x: event.clientX }]
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = origin.current
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (axis.current === "none") {
      axis.current = lockSwipeAxis(dx, dy)
      if (axis.current === "x") event.currentTarget.setPointerCapture(event.pointerId)
    }
    if (axis.current !== "x") return
    samples.current.push({ t: event.timeStamp, x: event.clientX })
    if (samples.current.length > 6) samples.current.shift()
    setX(dx)
  }
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = origin.current
    const horizontal = axis.current === "x"
    origin.current = null
    axis.current = "none"
    if (!start || !horizontal) {
      samples.current = []
      return
    }
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    const recent = samples.current[Math.max(0, samples.current.length - 4)]
    const last = samples.current[samples.current.length - 1]
    const dt = last && recent ? (last.t - recent.t) / 1000 : 0
    const velocity = dt > 0 && last && recent ? (last.x - recent.x) / dt : 0
    const width = ref.current?.clientWidth || 320
    const dir = monthSwipe(dx, dy, velocity, width)
    samples.current = []
    const finish = (next: number) => {
      setX(0)
      if (next) onShift(next)
    }
    if (dir === 0) {
      if (reduced) finish(0)
      else {
        running.current = animate(x.current, 0, {
          type: "spring",
          bounce: 0,
          duration: 0.35,
          velocity,
          onUpdate: (value) => setX(value),
        })
      }
      return
    }
    if (reduced) finish(dir)
    else {
      running.current = animate(x.current, dir === 1 ? -width : width, {
        type: "spring",
        bounce: 0,
        duration: 0.38,
        velocity,
        onUpdate: (value) => setX(value),
        onComplete: () => finish(dir),
      })
    }
  }

  return (
    <div className="pager" ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {children}
    </div>
  )
}

function DayList({
  client,
  day,
  author,
  tag,
  server,
  me,
  users,
  fetchBinary,
  revision,
  onEdit,
  onPin,
  onVisibility,
  onDelete,
  reactionsFor,
  reactionBusy,
  onReact,
  onComments,
  commentRelationsFor,
  onPreview,
  onCompose,
}: {
  client: MemosClient
  day: string
  author: string | null
  tag: string | null
  server: string
  me: string
  users: Record<string, { displayName?: string; username?: string; avatarUrl?: string; name?: string }>
  fetchBinary: (path: string) => Promise<{ blob: Blob }>
  revision: number
  onEdit: (memo: Memo) => void
  onPin: (name: string, pinned: boolean) => void
  onVisibility: (name: string, visibility: EditableVisibility) => Promise<void>
  onDelete: (name: string) => Promise<void>
  reactionsFor: (memo: Memo) => Memo["reactions"]
  reactionBusy: Readonly<Record<string, true>>
  onReact: (memo: Memo, reactionType: string) => void
  onComments: (memo: Memo) => void
  commentRelationsFor: (memo: Memo) => Memo["relations"] | undefined
  onPreview: (src: string) => void
  onCompose: (day: string) => void
}) {
  const [memos, setMemos] = useState<Memo[]>([])
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")
  const range = dayRangeIso(day)
  const filter = buildMemoFilter({ creator: author, tag, start: range.start, end: range.end })

  useEffect(() => {
    let cancel = false
    setState("loading")
    ;(async () => {
      try {
        const collected: Memo[] = []
        let token = ""
        for (let page = 0; page < 20; page += 1) {
          const response = await client.listMemos({
            pageSize: 50,
            pageToken: token || undefined,
            filter,
            orderBy: "pinned desc, create_time asc",
          })
          collected.push(...topLevelMemos((response.memos ?? []).map((memo) => normalizeMemo(memo))))
          token = response.nextPageToken ?? ""
          if (!token) break
        }
        if (!cancel) {
          setMemos(collected)
          setState("ready")
        }
      } catch {
        if (!cancel) setState("error")
      }
    })()
    return () => {
      cancel = true
    }
  }, [client, filter, revision])

  const reduced = usePrefersReducedMotion()
  const [arrive, setArrive] = useState(false)
  useEffect(() => {
    if (reduced || state !== "ready") return
    setArrive(true)
    const timer = window.setTimeout(() => setArrive(false), 480)
    return () => window.clearTimeout(timer)
  }, [day, reduced, state])

  return (
    <section className={arrive ? "day-panel arrive" : "day-panel"}>
      <div className="day-head">
        <h2>{dayHeading(day)}</h2>
        <Button label="New memo on this day" variant="ghost" size="sm" onClick={() => onCompose(day)} />
      </div>
      {state === "loading" ? <p className="quiet-line">Loading this day…</p> : null}
      {state === "error" ? <Banner status="error" title="Couldn't load this day." collapsible={false} /> : null}
      {state === "ready" && memos.length === 0 ? <p className="quiet-line">Nothing on this day.</p> : null}
      {memos.map((memo) => {
        const user = users[memo.creator]
        const label = user?.displayName || user?.username || memo.creator.replace("users/", "")
        const mine = canEditMemo(memo, me)
        return (
          <DayCard
            key={memo.name}
            memo={shownMemo(memo, commentRelationsFor(memo))}
            label={label}
            mine={mine}
            me={me}
            server={server}
            fetchBinary={fetchBinary}
            onEdit={onEdit}
            onPin={onPin}
            onVisibility={onVisibility}
            onDelete={onDelete}
            reactions={reactionsFor(memo)}
            reactionBusy={Boolean(reactionBusy[memo.name])}
            onReact={onReact}
            onComments={onComments}
            onPreview={onPreview}
          />
        )
      })}
    </section>
  )
}

function DayCard({
  memo,
  label,
  mine,
  me,
  server,
  fetchBinary,
  onEdit,
  onPin,
  onVisibility,
  onDelete,
  reactions,
  reactionBusy,
  onReact,
  onComments,
  onPreview,
}: {
  memo: Memo
  label: string
  mine: boolean
  me: string
  server: string
  fetchBinary: (path: string) => Promise<{ blob: Blob }>
  onEdit: (memo: Memo) => void
  onPin: (name: string, pinned: boolean) => void
  onVisibility: (name: string, visibility: EditableVisibility) => void
  onDelete: (name: string) => void
  reactions: Memo["reactions"]
  reactionBusy: boolean
  onReact: (memo: Memo, reactionType: string) => void
  onComments: (memo: Memo) => void
  onPreview: (src: string) => void
}) {
  const prefs = useSession().prefs
  const hold = useCardHold({
    enabled: true,
    memo,
    me,
    reactions,
    busy: reactionBusy,
    onReact,
    onComment: onComments,
  })
  const [confirm, setConfirm] = useState(false)
  return (
    <article ref={hold.ref} className="memo compact holdable" {...hold.press}>
      <header>
        <div className="who">
          <strong>{label}</strong>
          <span>
            {memo.pinned ? "Pinned · " : ""}
            {formatClock(new Date(memo.createTime), prefs.clock)}
          </span>
        </div>
        <VisibilityBadge visibility={memo.visibility} />
        {mine ? (
          <span className="memo-menu" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
            <MoreMenu
              label="Memo actions"
              variant="ghost"
              size="sm"
              icon={<MenuIcon />}
              presentation="popover"
              placement="below"
              alignment="end"
              items={[
                { id: "edit", label: "Edit", onClick: () => onEdit(memo) },
                { id: "pin", label: memo.pinned ? "Unpin" : "Pin", onClick: () => onPin(memo.name, !memo.pinned) },
                ...VISIBILITY_OPTIONS.map((option) => ({
                  id: option.id,
                  label: option.label,
                  isDisabled: memo.visibility === option.id,
                  onClick: () => void onVisibility(memo.name, option.id),
                })),
                {
                  id: "delete",
                  label: "Delete",
                  variant: "destructive" as const,
                  onClick: () => {
                    if (prefs.confirmDelete) setConfirm(true)
                    else onDelete(memo.name)
                  },
                },
              ]}
            />
          </span>
        ) : null}
      </header>
      {memo.content ? (
        <MemoMarkdown content={memo.content} server={server} fetchBinary={fetchBinary} attachments={memo.attachments} onImage={onPreview} />
      ) : null}
      <div className="memo-actions">
        <MemoReactions memo={memo} me={me} reactions={reactions} busy={reactionBusy} existingOnly onToggle={(type) => onReact(memo, type)} />
        <CommentButton memo={memo} onOpen={onComments} countsOnly />
      </div>
      <InlineComments memo={memo} />
      {hold.menu}
      {confirm ? (
        <div className="confirm" role="alertdialog" aria-label="Delete memo">
          <p>Delete this memo? This can't be undone.</p>
          <div>
            <Button label="Cancel" variant="ghost" size="sm" onClick={() => setConfirm(false)} />
            <Button
              label="Delete"
              variant="destructive"
              size="sm"
              onClick={() => {
                setConfirm(false)
                onDelete(memo.name)
              }}
            />
          </div>
        </div>
      ) : null}
    </article>
  )
}

/** Memoized so a tab change in the shell does not re-render this tab. */
export const Calendar = memo(CalendarView)
