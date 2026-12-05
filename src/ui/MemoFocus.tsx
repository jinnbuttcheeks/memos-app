import { Button } from "@astryxdesign/core/Button"
import { useEffect, useState } from "react"
import { MemosClient } from "../api/client.ts"
import type { Memo, User } from "../api/types.ts"
import { useSession } from "../auth/session.tsx"
import { formatWhen } from "../lib/format.ts"
import { MemoMarkdown } from "../lib/markdown.tsx"
import { normalizeMemo, visibilityLabel } from "../lib/memo.ts"
import { useMemos } from "../state/store.tsx"

export function MemoFocus({ name, onClose }: { name: string; onClose: () => void }) {
  const session = useSession()
  const store = useMemos()
  const account = session.account
  const [memo, setMemo] = useState<Memo | null>(null)
  const [author, setAuthor] = useState<User | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!account) return
    let cancel = false
    void new MemosClient(account.serverUrl, account.token)
      .getMemo(name)
      .then(async (raw) => {
        if (cancel) return
        const next = normalizeMemo(raw)
        if (next.visibility === "PRIVATE" && next.creator !== account.user.name) {
          setError("That memo isn't available.")
          return
        }
        setMemo(next)
        try {
          const people = await new MemosClient(account.serverUrl, account.token).batchGetUsers([next.creator])
          if (!cancel) setAuthor(people.users?.[0] ?? null)
        } catch {
          if (!cancel) setAuthor(null)
        }
      })
      .catch(() => {
        if (!cancel) setError("That memo isn't available.")
      })
    return () => {
      cancel = true
    }
  }, [account, name])

  if (!account) return null
  const label = author?.displayName || author?.username || ""

  return (
    <>
      <button type="button" className="scrim" aria-label="Close memo" onClick={onClose} />
      <section className="sheet memo-focus" role="dialog" aria-modal="true" aria-label="Memo">
        <div className="sheet-handle" />
        <div className="sheet-bar">
          <strong>{label || "Memo"}</strong>
          <Button label="Close" variant="ghost" size="sm" onClick={onClose} />
        </div>
        <div className="sheet-body">
          {error ? <p className="hint">{error}</p> : null}
          {!error && !memo ? <p className="hint">Opening memo…</p> : null}
          {memo ? (
            <>
              <p className="who">
                <span>
                  {visibilityLabel(memo.visibility)}
                  {memo.createTime ? ` · ${formatWhen(memo.createTime, undefined, { mode: session.prefs.time, clock: session.prefs.clock })}` : ""}
                </span>
              </p>
              {memo.content ? (
                <MemoMarkdown content={memo.content} server={account.serverUrl} fetchBinary={store.fetchBinary} attachments={memo.attachments} />
              ) : (
                <p className="hint">This memo has no text.</p>
              )}
            </>
          ) : null}
        </div>
      </section>
    </>
  )
}
