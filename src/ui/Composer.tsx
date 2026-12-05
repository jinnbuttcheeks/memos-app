import { Banner } from "@astryxdesign/core/Banner"
import { Button } from "@astryxdesign/core/Button"
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl"
import { Switch } from "@astryxdesign/core/Switch"
import { TextArea } from "@astryxdesign/core/TextArea"
import { TextInput } from "@astryxdesign/core/TextInput"
import { Token } from "@astryxdesign/core/Token"
import { AnimatePresence, motion, useDragControls } from "motion/react"
import { useEffect, useId, useRef, useState } from "react"
import type { Attachment, Memo, MemoDraft } from "../api/types.ts"
import { useSession } from "../auth/session.tsx"
import { localTimeZone } from "../lib/calendar.ts"
import { dateFromMemo, datePillLabel, joinLocal, memoCreateTime, memoTimeOnDay, postingChipLabel, splitLocal } from "../lib/datetime.ts"
import { afterPointerRelease } from "./useLongPress.ts"
import { tagsInContent, addTag, removeTag, VISIBILITY_OPTIONS, type EditableVisibility } from "../lib/memo.ts"
import { project, pulse, usePrefersReducedMotion } from "../lib/motion.ts"
import type { SaveInput } from "../state/store.tsx"

export function Composer({
  editing,
  presetDay,
  loadDraft,
  saveDraft,
  clearDraft,
  onClose,
  onSave,
}: {
  editing: Memo | null
  /** Civil date from a calendar hold, `YYYY-MM-DD` in the device zone. */
  presetDay?: string | null
  loadDraft: (id: string) => Promise<MemoDraft | null>
  saveDraft: (id: string, draft: MemoDraft) => Promise<void>
  clearDraft: (id: string) => Promise<void>
  onClose: () => void
  onSave: (editing: Memo | null, input: SaveInput) => Promise<void>
}) {
  const prefs = useSession().prefs
  const reduced = usePrefersReducedMotion()
  const controls = useDragControls()
  const draftId = editing?.name ?? "new"
  const fileId = useId()
  const fileRef = useRef<HTMLInputElement>(null)
  const [content, setContent] = useState(editing?.content ?? "")
  const [visibility, setVisibility] = useState<EditableVisibility>(
    editing?.visibility === "PUBLIC" || editing?.visibility === "PROTECTED" || editing?.visibility === "PRIVATE"
      ? editing.visibility
      : prefs.visibility,
  )
  const [pinned, setPinned] = useState(Boolean(editing?.pinned))
  const [when, setWhen] = useState(() =>
    presetDay ? memoTimeOnDay(presetDay, new Date(), localTimeZone()) : dateFromMemo(editing?.createTime),
  )
  const [dated, setDated] = useState(Boolean(presetDay))
  const [dateOpen, setDateOpen] = useState(false)
  const [kept, setKept] = useState<Attachment[]>(editing?.attachments ?? [])
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draftState, setDraftState] = useState<"idle" | "saved">("idle")
  const [ready, setReady] = useState(false)
  const skipSave = useRef(true)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    afterPointerRelease(() => areaRef.current?.focus({ preventScroll: true }))
  }, [])

  useEffect(() => {
    let cancel = false
    void loadDraft(draftId).then((draft) => {
      if (cancel || !draft) {
        setReady(true)
        skipSave.current = false
        return
      }
      const newer = !editing || draft.updatedAt > Date.parse(editing.updateTime)
      if (newer && (draft.content || draft.visibility || draft.pinned || draft.createTime)) {
        setContent(draft.content)
        setVisibility(draft.visibility)
        setPinned(draft.pinned)
        if (draft.createTime && !presetDay) setWhen(dateFromMemo(draft.createTime))
        setDraftState("saved")
      }
      setReady(true)
      skipSave.current = false
    })
    return () => {
      cancel = true
    }
  }, [draftId, editing, loadDraft, presetDay])

  useEffect(() => {
    if (!ready || skipSave.current) return
    const handle = window.setTimeout(() => {
      void saveDraft(draftId, {
        content,
        visibility,
        pinned,
        createTime: memoCreateTime(when),
        updatedAt: Date.now(),
      }).then(() => setDraftState("saved"))
    }, 450)
    return () => window.clearTimeout(handle)
  }, [content, visibility, pinned, when, ready, draftId, saveDraft])

  const tags = tagsInContent(content)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave(editing, { content, visibility, pinned, files, kept, createTime: memoCreateTime(when) })
      await clearDraft(draftId)
      pulse("ok")
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save that memo.")
      setBusy(false)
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
        onPointerDown={() => onClose()}
      />
      <motion.section
        key="sheet"
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={editing ? "Edit memo" : "New memo"}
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
          if (projected > 160 || info.velocity.y > 700) onClose()
        }}
      >
        <div
          className="sheet-handle"
          onPointerDown={(event) => controls.start(event)}
        />
        <header className="sheet-bar">
          <Button label="Cancel" variant="ghost" size="sm" onClick={onClose} />
          <strong>{editing ? "Edit memo" : "New memo"}</strong>
          <Button label={busy ? "Saving" : "Save"} variant="ghost" size="sm" isDisabled={busy} onClick={() => void submit()} />
        </header>
        <div className="sheet-body">
          <SegmentedControl
            label="Visibility"
            value={visibility}
            size="sm"
            layout="fill"
            onChange={(value) => setVisibility(value as EditableVisibility)}
          >
            {VISIBILITY_OPTIONS.map((option) => (
              <SegmentedControlItem key={option.id} value={option.id} label={option.label} />
            ))}
          </SegmentedControl>
          <p className="hint">{VISIBILITY_OPTIONS.find((option) => option.id === visibility)?.hint}</p>
          {dated ? (
            <div className="posting-chip">
              <span>{postingChipLabel(when)}</span>
              <Button
                label="Now"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setWhen(new Date())
                  setDated(false)
                }}
              />
            </div>
          ) : null}
          <div className="date-field">
            <Token
              label={datePillLabel(when, undefined, prefs.clock)}
              size="sm"
              aria-expanded={dateOpen}
              onClick={() => setDateOpen((open) => !open)}
            />
            {dateOpen ? (
              <div className="date-panel">
                <label>
                  Date
                  <input
                    type="date"
                    value={splitLocal(when).date}
                    onChange={(event) => setWhen(joinLocal(event.target.value, splitLocal(when).time))}
                  />
                </label>
                <label>
                  Time
                  <input
                    type="time"
                    value={splitLocal(when).time}
                    onChange={(event) => setWhen(joinLocal(splitLocal(when).date, event.target.value))}
                  />
                </label>
                <Button label="Today" variant="ghost" size="sm" onClick={() => setWhen(new Date())} />
              </div>
            ) : null}
          </div>
          <Switch
            label="Pin to the top"
            description="Stays ahead of newer memos"
            value={pinned}
            onChange={setPinned}
            labelPosition="start"
            labelSpacing="spread"
            width="100%"
          />
          <TextArea
            ref={areaRef}
            label="Memo"
            isLabelHidden
            value={content}
            placeholder="Write a memo"
            rows={6}
            onChange={(value) => {
              setDraftState("idle")
              setContent(value)
            }}
          />
          {tags.length > 0 ? (
            <div className="tag-row">
              {tags.map((tag) => (
                <Token key={tag} label={`#${tag}`} size="sm" onRemove={() => setContent(removeTag(content, tag))} />
              ))}
            </div>
          ) : null}
          <div className="compose-tools">
            <TagAdd onAdd={(tag) => setContent((current) => addTag(current, tag))} />
            <Button label="Add file" variant="ghost" size="sm" onClick={() => fileRef.current?.click()} />
            <input
              ref={fileRef}
              id={fileId}
              className="sr"
              type="file"
              multiple
              onChange={(event) => {
                const picked = [...(event.target.files ?? [])]
                setFiles((current) => [...current, ...picked].slice(0, 8))
                event.target.value = ""
              }}
            />
          </div>
          {kept.length > 0 || files.length > 0 ? (
            <ul className="file-list">
              {kept.map((attachment) => (
                <li key={attachment.name}>
                  <span>{attachment.filename}</span>
                  <Button label="Remove" variant="destructive" size="sm" onClick={() => setKept((current) => current.filter((item) => item.name !== attachment.name))} />
                </li>
              ))}
              {files.map((file) => (
                <li key={`${file.name}-${file.size}`}>
                  <span>{file.name}</span>
                  <Button label="Remove" variant="destructive" size="sm" onClick={() => setFiles((current) => current.filter((item) => item !== file))} />
                </li>
              ))}
            </ul>
          ) : null}
          <p className="draft-note">{draftState === "saved" && content ? "Draft saved" : "Autosaves on this device"}</p>
          {error ? <Banner status="error" title={error} collapsible={false} /> : null}
        </div>
      </motion.section>
    </AnimatePresence>
  )
}

function TagAdd({ onAdd }: { onAdd: (tag: string) => void }) {
  const [value, setValue] = useState("")
  return (
    <div className="tag-add">
      <TextInput
        label="Add tag"
        isLabelHidden
        value={value}
        placeholder="Add tag"
        onChange={setValue}
        onEnter={() => {
          onAdd(value)
          setValue("")
        }}
      />
    </div>
  )
}
