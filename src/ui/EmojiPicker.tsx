import { Button } from "@astryxdesign/core/Button"
import { TextInput } from "@astryxdesign/core/TextInput"
import { ToggleButton } from "@astryxdesign/core/ToggleButton"
import { useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { EMOJI_GROUPS, readRecent, rememberEmoji, searchEmoji, writeRecent } from "../lib/emoji.ts"
import { isEmojiReaction } from "../lib/reactions.ts"

export function EmojiPicker({ onClose, onPick }: { onClose: () => void; onPick: (emoji: string) => void }) {
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState(EMOJI_GROUPS[0]?.id ?? "smileys")
  const [recent, setRecent] = useState(() => readRecent())
  const searching = query.trim().length > 0
  const results = useMemo(() => (searching ? searchEmoji(query) : []), [query, searching])
  const group = EMOJI_GROUPS.find((item) => item.id === category) ?? EMOJI_GROUPS[0]
  const items = (searching ? results : (group?.items ?? []).map(([emoji, name]) => ({ emoji, name }))).filter((item) =>
    isEmojiReaction(item.emoji),
  )

  const choose = (emoji: string) => {
    const next = rememberEmoji(recent, emoji)
    setRecent(next)
    writeRecent(next)
    onPick(emoji)
  }

  return createPortal(
    <>
      <div className="scrim emoji-scrim" onPointerDown={onClose} />
      <section className="sheet emoji-sheet" role="dialog" aria-modal="true" aria-label="Emoji">
        <div className="sheet-handle" />
        <header className="sheet-bar">
          <Button label="Close" variant="ghost" size="sm" onClick={onClose} />
          <strong>Emoji</strong>
          <span />
        </header>
        <div className="sheet-body">
          <TextInput label="Search" isLabelHidden value={query} placeholder="Search" hasAutoFocus width="100%" onChange={setQuery} />
          {!searching && recent.length > 0 ? (
            <div className="emoji-recent" aria-label="Recent">
              {recent.map((emoji) => (
                <button key={emoji} type="button" aria-label={emoji} onClick={() => choose(emoji)}>
                  {emoji}
                </button>
              ))}
            </div>
          ) : null}
          {!searching ? (
            <div className="chips emoji-cats" role="toolbar" aria-label="Categories">
              {EMOJI_GROUPS.map((item) => (
                <ToggleButton
                  key={item.id}
                  label={item.label}
                  size="sm"
                  isPressed={item.id === category}
                  onPressedChange={() => setCategory(item.id)}
                />
              ))}
            </div>
          ) : null}
          {items.length === 0 ? <p className="hint">No emoji match</p> : null}
          <div className="emoji-grid">
            {items.map((item) => (
              <button key={item.emoji} type="button" aria-label={item.name} onClick={() => choose(item.emoji)}>
                {item.emoji}
              </button>
            ))}
          </div>
        </div>
      </section>
    </>,
    document.body,
  )
}
