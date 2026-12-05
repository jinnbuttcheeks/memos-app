import { lazy, Suspense, useState } from "react"
import type { Memo } from "../api/types.ts"
import { canReactTo, reactionRows } from "../lib/reactions.ts"

const EmojiPicker = lazy(() => import("./EmojiPicker.tsx").then((mod) => ({ default: mod.EmojiPicker })))

function burst(button: HTMLButtonElement) {
  const root = document.documentElement
  if (root.dataset.motion === "reduce") return
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const colors = ["var(--swatch-moss)", "var(--swatch-clay)", "var(--swatch-slate)"]
  for (let index = 0; index < 8; index += 1) {
    const dot = document.createElement("span")
    const angle = (index / 8) * Math.PI * 2
    dot.className = "burst"
    dot.style.background = colors[index % colors.length]
    dot.style.setProperty("--dx", `${Math.cos(angle) * 36}px`)
    dot.style.setProperty("--dy", `${Math.sin(angle) * 36}px`)
    button.append(dot)
    dot.addEventListener("animationend", () => dot.remove(), { once: true })
  }
}

export function MemoReactions({
  memo,
  me,
  reactions,
  busy,
  presets,
  existingOnly = false,
  onToggle,
}: {
  memo: Memo
  me: string
  reactions: Memo["reactions"]
  busy: boolean
  presets?: readonly string[]
  /** Cards show reactions people already left. Presets live on the long-press menu. */
  existingOnly?: boolean
  onToggle: (reactionType: string) => void
}) {
  const [picker, setPicker] = useState(false)
  const interactive = canReactTo(memo, me)
  const rows = reactionRows(reactions, me, interactive, presets).filter((row) => !existingOnly || row.count > 0)
  if (rows.length === 0 && (existingOnly || !interactive)) return null
  return (
    <div className="reactions" role="group" aria-label="Reactions">
      {rows.map((row) =>
        interactive ? (
          <button
            key={row.type}
            type="button"
            aria-pressed={row.mine}
            aria-busy={busy}
            disabled={busy}
            aria-label={row.mine ? `Remove your ${row.type} reaction` : `React with ${row.type}`}
            onClick={(event) => {
              event.stopPropagation()
              burst(event.currentTarget)
              onToggle(row.type)
            }}
          >
            <span aria-hidden="true">{row.type}</span>
            {row.count > 0 ? <small>{row.count}</small> : null}
          </button>
        ) : (
          <span key={row.type}>
            <span aria-hidden="true">{row.type}</span>
            <small>{row.count}</small>
          </span>
        ),
      )}
      {interactive && !existingOnly ? (
        <button
          type="button"
          className="emoji-more"
          aria-label="More emoji"
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation()
            setPicker(true)
          }}
        >
          More
        </button>
      ) : null}
      {picker ? (
        <Suspense fallback={null}>
          <EmojiPicker
            onClose={() => setPicker(false)}
            onPick={(emoji) => {
              setPicker(false)
              onToggle(emoji)
            }}
          />
        </Suspense>
      ) : null}
    </div>
  )
}
