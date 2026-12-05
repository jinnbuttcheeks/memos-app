import { Avatar as AstryxAvatar } from "@astryxdesign/core/Avatar"
import { Badge } from "@astryxdesign/core/Badge"
import { Banner } from "@astryxdesign/core/Banner"
import { Button } from "@astryxdesign/core/Button"
import { EmptyState } from "@astryxdesign/core/EmptyState"
import { MoreMenu } from "@astryxdesign/core/MoreMenu"
import { ToggleButton } from "@astryxdesign/core/ToggleButton"
import { Token } from "@astryxdesign/core/Token"
import { useVirtualizer } from "@tanstack/react-virtual"
import { memo, useEffect, useRef, useState, type CSSProperties } from "react"
import type { Memo, Reaction, User } from "../api/types.ts"
import { useSession } from "../auth/session.tsx"
import { formatBytes, formatWhen, avatarColor, wasEdited } from "../lib/format.ts"
import { AuthImage, useAvatarUrl } from "../lib/media.tsx"
import { MemoMarkdown } from "../lib/markdown.tsx"
import { attachmentReferenced, canEditMemo, cardVisibilityLabel, VISIBILITY_OPTIONS, type EditableVisibility } from "../lib/memo.ts"
import { pullNotice, rubberband, usePrefersReducedMotion } from "../lib/motion.ts"
import { TAB_SCROLL_RESET, measureTabRow, parkVirtualizer } from "./tabScroll.ts"
import type { ListState } from "../state/store.tsx"
import { CommentButton, InlineComments } from "./Comments.tsx"
import { useCardHold } from "./HoldMenu.tsx"
import { MemoReactions } from "./Reactions.tsx"

function MemoListView({
  title,
  subtitle = "",
  list,
  users,
  server,
  me,
  author,
  tag,
  people,
  tagCounts,
  onAuthor,
  onTag,
  onRefresh,
  onLoadMore,
  fetchBinary,
  onEdit,
  onVisibility,
  onPin,
  onDelete,
  selectable,
  selected,
  onToggle,
  onToggleSelect,
  showPeople = true,
  reactionsFor,
  reactionBusy,
  onReact,
  onComments,
  gesture = false,
}: {
  title: string
  subtitle?: string
  list: ListState
  users: Record<string, User>
  server: string
  me: string
  author: string | null
  tag: string | null
  people: { name: string; label: string; count: number }[]
  tagCounts: Record<string, number>
  onAuthor: (name: string | null) => void
  onTag: (tag: string | null) => void
  onRefresh: () => Promise<void>
  onLoadMore: () => Promise<void>
  fetchBinary: (path: string) => Promise<{ blob: Blob }>
  onEdit: (memo: Memo) => void
  onVisibility: (memo: Memo, visibility: EditableVisibility) => void
  onPin: (memo: Memo) => void
  onDelete: (memo: Memo) => void
  selectable?: boolean
  selected?: Set<string>
  onToggle?: (name: string) => void
  onToggleSelect?: () => void
  showPeople?: boolean
  reactionsFor: (memo: Memo) => Reaction[]
  reactionBusy: Readonly<Record<string, true>>
  onReact: (memo: Memo, reactionType: string) => void
  onComments: (memo: Memo) => void
  gesture?: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [pull, setPull] = useState<"pull" | "release" | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const pullRef = useRef(0)
  const pullNoticeRef = useRef<"pull" | "release" | null>(null)
  const loadingMore = useRef(false)
  const reduced = usePrefersReducedMotion()
  const [intro, setIntro] = useState(!reduced)
  const [shine, setShine] = useState(!reduced)

  useEffect(() => {
    if (reduced) {
      setIntro(false)
      return
    }
    const timer = window.setTimeout(() => setIntro(false), 1200)
    return () => window.clearTimeout(timer)
  }, [reduced])

  useEffect(() => {
    if (reduced) {
      setShine(false)
      return
    }
    if (!list.refreshing && pull !== "release" && !shine) return
    setShine(true)
    const timer = window.setTimeout(() => setShine(false), 900)
    return () => window.clearTimeout(timer)
  }, [list.refreshing, pull, reduced])

  const virtualizer = useVirtualizer({
    count: list.memos.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 220,
    overscan: 8,
    getItemKey: (index) => list.memos[index]?.name ?? index,
    measureElement: (element, entry, instance) => measureTabRow(element, entry, instance),
  })

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onReset = () => parkVirtualizer(el, virtualizer)
    el.addEventListener(TAB_SCROLL_RESET, onReset)
    return () => el.removeEventListener(TAB_SCROLL_RESET, onReset)
  }, [virtualizer])

  const items = virtualizer.getVirtualItems()
  const last = items[items.length - 1]?.index ?? -1

  useEffect(() => {
    if (last < list.memos.length - 8) return
    if (list.done || list.loading || list.loadingMore || loadingMore.current) return
    loadingMore.current = true
    void onLoadMore().finally(() => {
      loadingMore.current = false
    })
  }, [last, list.done, list.loading, list.loadingMore, list.memos.length, onLoadMore])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let startY = 0
    let armed = false
    let active = false
    const onDown = (event: PointerEvent) => {
      if (el.scrollTop > 2) return
      armed = true
      active = false
      startY = event.clientY
    }
    const onMove = (event: PointerEvent) => {
      if (!armed) return
      const dy = event.clientY - startY
      if (dy <= 0 || el.scrollTop > 2) {
        if (active) {
          pullRef.current = 0
          if (pullNoticeRef.current !== null) {
            pullNoticeRef.current = null
            setPull(null)
          }
        }
        return
      }
      if (dy < 8 && !active) return
      active = true
      if (event.cancelable) event.preventDefault()
      const next = rubberband(dy, 180)
      pullRef.current = next
      const notice = pullNotice(next)
      if (notice !== pullNoticeRef.current) {
        pullNoticeRef.current = notice
        setPull(notice)
      }
    }
    const onUp = () => {
      if (pullRef.current > 64) void onRefresh()
      pullRef.current = 0
      if (pullNoticeRef.current !== null) {
        pullNoticeRef.current = null
        setPull(null)
      }
      armed = false
      active = false
    }
    el.addEventListener("pointerdown", onDown)
    el.addEventListener("pointermove", onMove)
    el.addEventListener("pointerup", onUp)
    el.addEventListener("pointercancel", onUp)
    return () => {
      el.removeEventListener("pointerdown", onDown)
      el.removeEventListener("pointermove", onMove)
      el.removeEventListener("pointerup", onUp)
      el.removeEventListener("pointercancel", onUp)
    }
  }, [onRefresh])

  const tags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const showSkeleton = list.memos.length === 0 && (list.loading || list.refreshing) && !list.error
  const showEmpty = list.memos.length === 0 && !list.loading && !list.refreshing

  return (
    <div className="pane">
      <div className="topbar">
          <div className="title-row">
            <div>
              <h1 className={shine ? "shine" : undefined}>{title}</h1>
              {subtitle ? <p>{subtitle}</p> : null}
            </div>
            {onToggleSelect ? (
              <Button label={selectable ? "Done" : "Select"} variant="ghost" size="sm" onClick={onToggleSelect} />
            ) : null}
          </div>
          <div className="chips" role="toolbar" aria-label="Filters">
            {showPeople ? (
              <ToggleButton label="All" size="sm" isPressed={!author} onPressedChange={() => onAuthor(null)} />
            ) : null}
            {showPeople
              ? people.map((person) => (
                  <ToggleButton
                    key={person.name}
                    label={person.label}
                    size="sm"
                    isPressed={author === person.name}
                    onPressedChange={() => onAuthor(author === person.name ? null : person.name)}
                  />
                ))
              : null}
            {tags.map(([name]) => (
              <ToggleButton
                key={name}
                label={`#${name}`}
                size="sm"
                isPressed={tag === name}
                onPressedChange={() => onTag(tag === name ? null : name)}
              />
            ))}
          </div>
          {list.fromCache && list.error ? (
            <Banner status="warning" title="Showing saved memos" description={list.error} collapsible={false} />
          ) : null}
          {list.refreshing && !list.fromCache ? <p className="banner quiet">Refreshing…</p> : null}
          {pull ? <p className="banner quiet">{pull === "release" ? "Release to refresh" : "Pull to refresh"}</p> : null}
        </div>
      <div className="scroller" ref={scrollRef}>
        {showSkeleton ? <Skeletons /> : null}
        {showEmpty ? (
          <EmptyState
            headingLevel={2}
            isCompact
            title={list.error ? "Couldn't open the feed" : tag || author ? "Nothing matches" : "No memos yet"}
            description={
              list.error
                ? list.error
                : tag || author
                  ? "Try another person or tag."
                  : "Write one with the compose button. Shared memos from other people show up here too."
            }
            actions={list.error ? <Button label="Try again" variant="primary" onClick={() => void onRefresh()} /> : undefined}
          />
        ) : null}
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {items.map((item) => {
            const memo = list.memos[item.index]
            if (!memo) return null
            return (
              <div
                key={item.key}
                data-index={item.index}
                ref={virtualizer.measureElement}
                className="vrow"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <div className={intro && item.index < 8 ? "rise" : undefined} style={intro && item.index < 8 ? { animationDelay: `${item.index * 70}ms` } : undefined}>
                <MemoCard
                  memo={memo}
                  user={users[memo.creator]}
                  server={server}
                  me={me}
                  mine={canEditMemo(memo, me)}
                  fetchBinary={fetchBinary}
                  selectable={selectable}
                  selected={selected?.has(memo.name)}
                  onToggle={onToggle}
                  onEdit={onEdit}
                  onVisibility={onVisibility}
                  onPin={onPin}
                  onDelete={onDelete}
                  onTag={onTag}
                  onPreview={setPreview}
                  reactions={reactionsFor(memo)}
                  reactionBusy={Boolean(reactionBusy[memo.name])}
                  onReact={onReact}
                  onComments={onComments}
                  gesture={gesture}
                />
                </div>
              </div>
            )
          })}
        </div>
        {list.loadingMore ? <Skeletons count={1} /> : null}
        {list.done && list.memos.length > 0 ? (
          <p className="endcap">That's everything you can see · {list.memos.length}</p>
        ) : null}
      </div>
      {preview ? (
        <button type="button" className="lightbox" onClick={() => setPreview(null)} aria-label="Close image">
          <AuthImage src={preview} server={server} alt="" fetchBinary={fetchBinary} className="lightbox-img" />
        </button>
      ) : null}
    </div>
  )
}

function Skeletons({ count = 4 }: { count?: number }) {
  return (
    <div className="skeletons" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="skeleton" key={index}>
          <div className="sk-row" />
          <div className="sk-line" />
          <div className="sk-line short" />
        </div>
      ))}
    </div>
  )
}

const MemoCard = memo(function MemoCard({
  memo,
  user,
  server,
  me,
  mine,
  fetchBinary,
  selectable,
  selected,
  onToggle,
  onEdit,
  onVisibility,
  onPin,
  onDelete,
  onTag,
  onPreview,
  reactions,
  reactionBusy,
  onReact,
  onComments,
  gesture = false,
}: {
  memo: Memo
  user: User | undefined
  server: string
  me: string
  mine: boolean
  fetchBinary: (path: string) => Promise<{ blob: Blob }>
  selectable?: boolean
  selected?: boolean
  onToggle?: (name: string) => void
  onEdit: (memo: Memo) => void
  onVisibility: (memo: Memo, visibility: EditableVisibility) => void
  onPin: (memo: Memo) => void
  onDelete: (memo: Memo) => void
  onTag: (tag: string) => void
  onPreview: (src: string) => void
  reactions: Reaction[]
  reactionBusy: boolean
  onReact: (memo: Memo, reactionType: string) => void
  onComments: (memo: Memo) => void
  gesture?: boolean
}) {
  const prefs = useSession().prefs
  const hold = useCardHold({
    enabled: gesture && !selectable,
    memo,
    me,
    reactions,
    busy: reactionBusy,
    onReact,
    onComment: onComments,
  })
  const [confirm, setConfirm] = useState(false)
  const name = user?.displayName || user?.username || memo.creator.replace("users/", "")
  const loose = memo.attachments.filter((attachment) => !attachmentReferenced(memo.content, attachment.name, attachment.filename))

  return (
    <article
      ref={hold.ref}
      className={`memo ${gesture ? "holdable" : ""} ${memo.pending ? "pending" : ""} ${selected ? "selected" : ""}`}
      onClick={selectable ? () => onToggle?.(memo.name) : undefined}
      {...hold.press}
    >
      <header>
        <Avatar user={user} name={name} server={server} fetchBinary={fetchBinary} />
        <div className="who">
          <strong>{name}</strong>
          <span>
            {memo.pinned ? "Pinned · " : ""}
            <time dateTime={memo.createTime}>{formatWhen(memo.createTime, undefined, { mode: prefs.time, clock: prefs.clock })}</time>
            {wasEdited(memo.createTime, memo.updateTime) ? " · edited" : ""}
          </span>
        </div>
        <VisibilityBadge visibility={memo.visibility} />
        {selectable ? <span className={`tick ${selected ? "on" : ""}`} aria-hidden="true" /> : null}
        {mine && !selectable && !memo.pending ? (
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
                { id: "pin", label: memo.pinned ? "Unpin" : "Pin", onClick: () => onPin(memo) },
                ...VISIBILITY_OPTIONS.map((option) => ({
                  id: option.id,
                  label: option.label,
                  isDisabled: memo.visibility === option.id,
                  onClick: () => onVisibility(memo, option.id),
                })),
                {
                  id: "delete",
                  label: "Delete",
                  variant: "destructive" as const,
                  onClick: () => {
                    if (prefs.confirmDelete) setConfirm(true)
                    else onDelete(memo)
                  },
                },
              ]}
            />
          </span>
        ) : null}
      </header>
      {memo.content ? (
        <MemoMarkdown
          content={memo.content}
          server={server}
          fetchBinary={fetchBinary}
          attachments={memo.attachments}
          onImage={onPreview}
        />
      ) : null}
      {memo.tags.length > 0 ? (
        <div className="tag-row">
          {memo.tags.map((tag) => (
            <Token key={tag} label={`#${tag}`} size="sm" onClick={(event) => { event.stopPropagation(); onTag(tag) }} />
          ))}
        </div>
      ) : null}
      <div className="memo-actions">
        <MemoReactions memo={memo} me={me} reactions={reactions} busy={reactionBusy} existingOnly onToggle={(type) => onReact(memo, type)} />
        <CommentButton memo={memo} onOpen={onComments} countsOnly={gesture} />
      </div>
      <InlineComments memo={memo} />
      {hold.menu}
      {loose.length > 0 ? (
        <div className="attach-grid">
          {loose.map((attachment) =>
            attachment.type.startsWith("image/") ? (
              <AuthImage
                key={attachment.name}
                src={`/file/${attachment.name}/${encodeURIComponent(attachment.filename)}`}
                server={server}
                alt={attachment.filename}
                thumb
                className="attach-img"
                fetchBinary={fetchBinary}
                width={attachment.mediaMetadata?.width}
                height={attachment.mediaMetadata?.height}
                onClick={() => onPreview(`/file/${attachment.name}/${encodeURIComponent(attachment.filename)}`)}
              />
            ) : (
              <a
                key={attachment.name}
                className="file-pill"
                href="#file"
                onClick={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  void downloadFile(fetchBinary, `/file/${attachment.name}/${encodeURIComponent(attachment.filename)}`, attachment.filename)
                }}
              >
                {attachment.filename}
                <small>{formatBytes(attachment.size)}</small>
              </a>
            ),
          )}
        </div>
      ) : null}
      {confirm ? (
        <div className="confirm" role="alertdialog" aria-label="Delete memo">
          <p>Delete this memo? This can't be undone.</p>
          <div>
            <Button label="Cancel" variant="ghost" size="sm" onClick={() => setConfirm(false)} />
            <Button label="Delete" variant="destructive" size="sm" onClick={() => onDelete(memo)} />
          </div>
        </div>
      ) : null}
    </article>
  )
})

export function MenuIcon() {
  return (
    <svg className="menu-ico" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="6" cy="12" r="1.15" fill="currentColor" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" />
      <circle cx="18" cy="12" r="1.15" fill="currentColor" />
    </svg>
  )
}

export function VisibilityBadge({ visibility }: { visibility: string }) {
  const label = cardVisibilityLabel(visibility)
  if (!label) return null
  return <Badge label={label} variant={visibility === "PUBLIC" ? "green" : "neutral"} />
}

export function Avatar({
  user,
  name,
  fetchBinary,
}: {
  user: User | undefined
  name: string
  server: string
  fetchBinary: (path: string) => Promise<{ blob: Blob }>
}) {
  const src = useAvatarUrl(user?.avatarUrl || undefined, fetchBinary)
  return (
    <AstryxAvatar
      className="memo-avatar"
      name={name}
      alt=""
      size={36}
      tooltip={false}
      src={src ?? undefined}
      style={src ? undefined : ({ "--memo-avatar": avatarColor(user?.name || name) } as CSSProperties)}
    />
  )
}

async function downloadFile(fetchBinary: (path: string) => Promise<{ blob: Blob }>, path: string, filename: string) {
  const { blob } = await fetchBinary(path)
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** Memoized so a tab change in the shell does not re-render this tab. */
export const MemoList = memo(MemoListView)
