import { Banner } from "@astryxdesign/core/Banner"
import { Button } from "@astryxdesign/core/Button"
import { TextArea } from "@astryxdesign/core/TextArea"
import { AnimatePresence, motion, useDragControls } from "motion/react"
import { useEffect, useState } from "react"
import type { Memo } from "../api/types.ts"
import { useSession } from "../auth/session.tsx"
import { canCommentOn, canDeleteComment, commentCount, commentLabel, showsCommentCount, showsInlineComments } from "../lib/comments.ts"
import { formatWhen } from "../lib/format.ts"
import { MemoMarkdown } from "../lib/markdown.tsx"
import { project, usePrefersReducedMotion } from "../lib/motion.ts"
import { useMemos } from "../state/store.tsx"
import { Avatar } from "./MemoList.tsx"

export function CommentButton({ memo, onOpen, countsOnly = false }: { memo: Memo; onOpen: (memo: Memo) => void; countsOnly?: boolean }) {
  if (!memo.name.startsWith("memos/") || memo.pending) return null
  const count = commentCount(memo)
  if (countsOnly && !showsCommentCount(count)) return null
  return (
    <button
      type="button"
      className="comment-open"
      onClick={(event) => {
        event.stopPropagation()
        onOpen(memo)
      }}
    >
      {commentLabel(count)}
    </button>
  )
}

export function InlineComments({ memo }: { memo: Memo }) {
  const store = useMemos()
  const count = commentCount(memo)
  const inline = showsInlineComments(count)
  const thread = store.threadFor(memo.name)
  useEffect(() => {
    if (!inline) return
    if (thread.comments.length > 0 || thread.loading || thread.error) return
    void store.loadComments(memo, true)
  }, [inline, memo, store, thread.comments.length, thread.error, thread.loading])
  if (!inline || thread.comments.length === 0) return null
  return (
    <div className="thread inline-comments">
      {thread.comments.slice(0, count).map((comment) => (
        <CommentView key={comment.name} parent={memo} comment={comment} />
      ))}
    </div>
  )
}

function CommentView({ parent, comment }: { parent: Memo; comment: Memo }) {
  const store = useMemos()
  const session = useSession()
  const me = session.account?.user.name ?? ""
  const server = session.account?.serverUrl ?? ""
  const [confirming, setConfirming] = useState(false)
  const user = store.users[comment.creator]
  const name = user?.displayName || user?.username || comment.creator.replace("users/", "")
  const mine = canDeleteComment(comment, me)
  return (
    <article className={`comment ${comment.pending ? "pending" : ""}`}>
      <header>
        <Avatar user={user} name={name} server={server} fetchBinary={store.fetchBinary} />
        <div className="who">
          <strong>{name}</strong>
          <time dateTime={comment.createTime}>
            {formatWhen(comment.createTime, undefined, { mode: session.prefs.time, clock: session.prefs.clock })}
          </time>
        </div>
        {mine ? (
          <Button
            label="Delete"
            variant="destructive"
            size="sm"
            onClick={() => {
              if (!session.prefs.confirmDelete) {
                void store.deleteComment(parent, comment)
                return
              }
              setConfirming(true)
            }}
          />
        ) : null}
      </header>
      {comment.content ? (
        <MemoMarkdown content={comment.content} server={server} fetchBinary={store.fetchBinary} attachments={comment.attachments} />
      ) : null}
      {confirming ? (
        <div className="confirm" role="alertdialog" aria-label="Delete comment">
          <p>Delete this comment? This can't be undone.</p>
          <div>
            <Button label="Cancel" variant="ghost" size="sm" onClick={() => setConfirming(false)} />
            <Button
              label="Delete"
              variant="destructive"
              size="sm"
              onClick={() => {
                setConfirming(false)
                void store.deleteComment(parent, comment)
              }}
            />
          </div>
        </div>
      ) : null}
    </article>
  )
}

export function CommentThread() {
  const store = useMemos()
  const session = useSession()
  const memo = store.thread
  const me = session.account?.user.name ?? ""
  const reduced = usePrefersReducedMotion()
  const controls = useDragControls()
  const [content, setContent] = useState("")
  const [error, setError] = useState<string | null>(null)
  if (!memo || !session.account) return null
  const live = store.feed.memos.find((item) => item.name === memo.name) ?? store.mine.memos.find((item) => item.name === memo.name) ?? memo
  const thread = store.threadFor(live.name)
  const busy = Boolean(store.commentBusy[live.name])
  const allowed = canCommentOn(live, me)

  const submit = async () => {
    const text = content.trim()
    if (busy) return
    if (!text) {
      setError("Write a comment first.")
      return
    }
    setError(null)
    try {
      const posted = await store.addComment(live, text)
      if (posted) setContent("")
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't post that comment.")
    }
  }

  return (
    <AnimatePresence>
      <motion.div
        key="scrim"
        className="scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduced ? 0.15 : 0.25 }}
        onPointerDown={() => store.openThread(null)}
      />
      <motion.section
        key="sheet"
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Comments"
        initial={reduced ? { opacity: 0 } : { y: "110%" }}
        animate={reduced ? { opacity: 1 } : { y: 0 }}
        exit={reduced ? { opacity: 0 } : { y: "110%" }}
        transition={reduced ? { duration: 0.16 } : { type: "spring", bounce: 0.18, duration: 0.4 }}
        drag={reduced ? false : "y"}
        dragControls={controls}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.45 }}
        onDragEnd={(_, info) => {
          const projected = info.offset.y + project(info.velocity.y)
          if (projected > 160 || info.velocity.y > 700) store.openThread(null)
        }}
      >
        <div className="sheet-handle" onPointerDown={(event) => controls.start(event)} />
        <header className="sheet-bar">
          <Button label="Close" variant="ghost" size="sm" onClick={() => store.openThread(null)} />
          <strong>Comments</strong>
          {allowed ? (
            <Button label={busy ? "Posting" : "Post"} variant="ghost" size="sm" isDisabled={busy} onClick={() => void submit()} />
          ) : (
            <span />
          )}
        </header>
        <div className="sheet-body thread-body">
          {thread.loading && thread.comments.length === 0 ? <p className="hint">Loading comments…</p> : null}
          {thread.error ? <Banner status="error" title={thread.error} collapsible={false} /> : null}
          {!thread.loading && !thread.error && thread.comments.length === 0 ? <p className="hint">No comments yet.</p> : null}
          <div className="thread">
            {thread.comments.map((comment) => (
              <CommentView key={comment.name} parent={live} comment={comment} />
            ))}
          </div>
          {thread.nextPageToken ? (
            <Button label={thread.loading ? "Loading" : "Show more"} variant="ghost" size="sm" isDisabled={thread.loading} onClick={() => void store.loadComments(live, false)} />
          ) : null}
          {thread.error ? (
            <Button label="Try again" variant="ghost" size="sm" onClick={() => void store.loadComments(live, true)} />
          ) : null}
        </div>
        {allowed ? (
          <form
            className="comment-compose"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <TextArea
              label="Comment"
              isLabelHidden
              rows={2}
              value={content}
              placeholder="Comment"
              isDisabled={busy}
              onChange={(value) => {
                setError(null)
                setContent(value)
              }}
            />
            {error ? <Banner status="error" title={error} collapsible={false} /> : null}
          </form>
        ) : (
          <p className="hint comment-note">This memo can't take comments.</p>
        )}
      </motion.section>
    </AnimatePresence>
  )
}
