import { animate } from "motion"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { Memo, Reaction } from "../api/types.ts"
import { useSession } from "../auth/session.tsx"
import { pushBack } from "../lib/back.ts"
import { canCommentOn } from "../lib/comments.ts"
import { usePrefersReducedMotion, pulse } from "../lib/motion.ts"
import { canReactTo } from "../lib/reactions.ts"
import { useLongPress } from "./useLongPress.ts"
import { MemoReactions } from "./Reactions.tsx"

export function useCardHold({
  enabled,
  memo,
  me,
  reactions,
  busy,
  onReact,
  onComment,
}: {
  enabled: boolean
  memo: Memo
  me: string
  reactions: Reaction[]
  busy: boolean
  onReact: (memo: Memo, reactionType: string) => void
  onComment: (memo: Memo) => void
}) {
  const ref = useRef<HTMLElement>(null)
  const [open, setOpen] = useState(false)
  const press = useLongPress(() => {
    if (!canReactTo(memo, me) && !canCommentOn(memo, me) && !memo.content.trim()) return
    pulse("tap")
    setOpen(true)
  }, enabled)
  const menu =
    open && ref.current ? (
      <HoldMenu
        anchor={ref.current}
        memo={memo}
        me={me}
        reactions={reactions}
        busy={busy}
        onReact={(reactionType) => onReact(memo, reactionType)}
        onComment={() => onComment(memo)}
        onClose={() => setOpen(false)}
      />
    ) : null
  return { ref, press: enabled ? press : {}, menu }
}

function HoldMenu({
  anchor,
  memo,
  me,
  reactions,
  busy,
  onReact,
  onComment,
  onClose,
}: {
  anchor: HTMLElement
  memo: Memo
  me: string
  reactions: Reaction[]
  busy: boolean
  onReact: (reactionType: string) => void
  onComment: () => void
  onClose: () => void
}) {
  const reduced = usePrefersReducedMotion()
  const presets = useSession().prefs.reactions
  const menuRef = useRef<HTMLDivElement>(null)
  const closing = useRef(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [box, setBox] = useState({ top: 0, left: 0, origin: "top left", ready: false })
  const canReact = canReactTo(memo, me)
  const canComment = canCommentOn(memo, me)
  const [copied, setCopied] = useState(false)

  const place = () => {
    const menu = menuRef.current
    const rect = anchor.getBoundingClientRect()
    if (rect.bottom < 8 || rect.top > window.innerHeight - 8) {
      closeRef.current()
      return
    }
    const width = menu?.offsetWidth || 240
    const height = menu?.offsetHeight || 88
    const gap = 8
    const bottomLimit = window.innerHeight - 96
    let top = rect.bottom + gap
    let origin = "top left"
    if (top + height > bottomLimit) {
      top = rect.top - gap - height
      origin = "bottom left"
    }
    top = Math.max(12, Math.min(top, bottomLimit - height))
    const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.left))
    setBox({ top, left, origin, ready: true })
  }

  useLayoutEffect(() => {
    place()
    const frame = requestAnimationFrame(place)
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor])

  const dismiss = () => {
    const menu = menuRef.current
    if (closing.current) return
    if (!menu || reduced) {
      closeRef.current()
      return
    }
    closing.current = true
    void animate(menu, { opacity: 0, scale: 0.96 }, { type: "spring", bounce: 0, duration: 0.2 }).finished.then(() => closeRef.current())
  }

  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu || !box.ready || reduced) return
    void animate(menu, { opacity: [0, 1], scale: [0.94, 1] }, { type: "spring", bounce: 0, duration: 0.28 })
  }, [box.ready, reduced])

  useEffect(() => pushBack(() => closeRef.current()), [])

  useEffect(() => {
    const onScroll = () => place()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss()
    }
    const onPointer = (event: PointerEvent) => {
      const element = event.target instanceof Element ? event.target : null
      if (element?.closest(".emoji-sheet")) return
      if (element?.closest(".hold-menu")) return
      dismiss()
    }
    window.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", onScroll)
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onPointer)
    return () => {
      window.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", onScroll)
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onPointer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, reduced])

  const choose = (reactionType: string) => {
    onReact(reactionType)
    dismiss()
  }

  return createPortal(
    <>
      <div className="hold-scrim" />
      <div
        ref={menuRef}
        className="hold-menu"
        role="dialog"
        aria-label="React, comment or copy"
        style={{ top: box.top, left: box.left, transformOrigin: box.origin, visibility: box.ready ? "visible" : "hidden" }}
      >
        {canReact ? (
          <MemoReactions memo={memo} me={me} reactions={reactions} busy={busy} presets={presets} onToggle={choose} />
        ) : null}
        {canComment ? (
          <button
            type="button"
            className="hold-comment"
            onClick={() => {
              onComment()
              dismiss()
            }}
          >
            Comment
          </button>
        ) : null}
        {memo.content.trim() ? (
          <button
            type="button"
            className="hold-comment"
            onClick={() => {
              void copyText(memo.content).then((ok) => {
                if (!ok) return
                pulse("tap")
                setCopied(true)
                window.setTimeout(dismiss, 450)
              })
            }}
          >
            {copied ? "Copied" : "Copy text"}
          </button>
        ) : null}
      </div>
    </>,
    document.body,
  )
}

/** Clipboard API where the web view allows it, else the hidden-textarea fallback. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the textarea copy.
  }
  const area = document.createElement("textarea")
  area.value = text
  area.setAttribute("readonly", "")
  area.style.position = "fixed"
  area.style.top = "-1000px"
  area.style.opacity = "0"
  area.style.userSelect = "text"
  area.style.setProperty("-webkit-user-select", "text")
  document.body.appendChild(area)
  area.select()
  area.setSelectionRange(0, text.length)
  let ok = false
  try {
    ok = document.execCommand("copy")
  } catch {
    ok = false
  }
  area.remove()
  window.getSelection()?.removeAllRanges()
  return ok
}
