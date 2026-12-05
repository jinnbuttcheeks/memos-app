import type { Memo, MemoRelation, Visibility } from "../api/types.ts"

type CommentClient = {
  createMemoComment(parent: string, comment: { content: string; visibility: Visibility }): Promise<Memo>
  deleteMemo(name: string): Promise<void>
}

export function isCommentMemo(memo: Pick<Memo, "name" | "parent" | "relations">): boolean {
  if (memo.parent?.startsWith("memos/")) return true
  return (memo.relations ?? []).some((relation) => relation.type === "COMMENT" && relation.memo.name === memo.name)
}

export function topLevelMemos<T extends Memo>(memos: readonly T[]): T[] {
  return memos.filter((memo) => !isCommentMemo(memo))
}

export function commentCount(memo: Pick<Memo, "name" | "relations">): number {
  const names = new Set<string>()
  for (const relation of memo.relations ?? []) {
    if (relation.type !== "COMMENT" || relation.relatedMemo.name !== memo.name) continue
    names.add(relation.memo.name)
  }
  return names.size
}

export function commentLabel(count: number): string {
  if (count === 0) return "Comment"
  if (count === 1) return "1 comment"
  return `${count} comments`
}

/** One or two comments render under the memo. Zero and three or more stay on the thread button. */
export function showsInlineComments(count: number): boolean {
  return count === 1 || count === 2
}

/** The card keeps a count only once the thread is long enough to stay collapsed. */
export function showsCommentCount(count: number): boolean {
  return count >= 3
}

export function canCommentOn(memo: Pick<Memo, "name" | "state" | "pending" | "visibility">, me: string): boolean {
  return Boolean(me) && !memo.pending && memo.state !== "ARCHIVED" && memo.visibility !== "SPACE" && memo.name.startsWith("memos/")
}

export function commentVisibility(memo: Pick<Memo, "visibility">): "PRIVATE" | "PROTECTED" | "PUBLIC" {
  if (memo.visibility === "PUBLIC" || memo.visibility === "PROTECTED" || memo.visibility === "PRIVATE") return memo.visibility
  return "PRIVATE"
}

export function canDeleteComment(comment: Pick<Memo, "name" | "creator" | "pending">, me: string): boolean {
  return Boolean(me) && comment.creator === me && comment.name.startsWith("memos/") && !comment.pending
}

/** Day lists keep the memo they fetched. Relations updated in the store replace that copy. */
export function shownMemo(local: Memo, relations: Memo["relations"] | undefined): Memo {
  if (relations === undefined || relations === local.relations) return local
  return { ...local, relations }
}

export function attachComment(parent: Memo, comment: Pick<Memo, "name">): Memo {
  const relations = parent.relations ?? []
  const present = relations.some(
    (relation) => relation.type === "COMMENT" && relation.memo.name === comment.name && relation.relatedMemo.name === parent.name,
  )
  if (present) return parent
  const relation: MemoRelation = { type: "COMMENT", memo: { name: comment.name }, relatedMemo: { name: parent.name } }
  return { ...parent, relations: [...relations, relation] }
}

export function detachComment(parent: Memo, commentName: string): Memo {
  return {
    ...parent,
    relations: (parent.relations ?? []).filter((relation) => !(relation.type === "COMMENT" && relation.memo.name === commentName)),
  }
}

export function replaceCommentRelations(parent: Memo, comments: readonly Memo[]): Memo {
  const kept = (parent.relations ?? []).filter((relation) => relation.type !== "COMMENT" || relation.relatedMemo.name !== parent.name)
  const next = { ...parent, relations: kept }
  return comments.filter((comment) => comment.name.startsWith("memos/")).reduce((memo, comment) => attachComment(memo, comment), next)
}

function sortComments(comments: readonly Memo[]): Memo[] {
  return [...comments].sort((a, b) => {
    const delta = Date.parse(a.createTime) - Date.parse(b.createTime)
    if (delta !== 0 && Number.isFinite(delta)) return delta
    if (Number.isFinite(Date.parse(a.createTime)) !== Number.isFinite(Date.parse(b.createTime))) {
      return Number.isFinite(Date.parse(a.createTime)) ? -1 : 1
    }
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  })
}

function withPendingComment(comments: readonly Memo[], pending: Memo): Memo[] {
  return sortComments([...comments.filter((comment) => comment.name !== pending.name), pending])
}

function settleComment(comments: readonly Memo[], localName: string, saved: Memo): Memo[] {
  return sortComments(comments.filter((comment) => comment.name !== localName && comment.name !== saved.name).concat({ ...saved, pending: undefined }))
}

export function mergeComments(existing: readonly Memo[], incoming: readonly Memo[], reset: boolean, keepPending: boolean): Memo[] {
  const pending = keepPending ? existing.filter((comment) => comment.pending) : []
  const prior = reset ? [] : existing.filter((comment) => !comment.pending)
  const byName = new Map<string, Memo>()
  for (const comment of prior) byName.set(comment.name, comment)
  for (const comment of incoming) byName.set(comment.name, { ...comment, pending: undefined })
  for (const comment of pending) {
    if (!byName.has(comment.name)) byName.set(comment.name, comment)
  }
  return sortComments([...byName.values()])
}

function pendingComment(parent: Memo, me: string, content: string, localName: string, now: string): Memo {
  return {
    name: localName,
    creator: me,
    content,
    visibility: commentVisibility(parent),
    state: "NORMAL",
    pinned: false,
    attachments: [],
    tags: [],
    snippet: "",
    reactions: [],
    parent: parent.name,
    relations: [{ type: "COMMENT", memo: { name: localName }, relatedMemo: { name: parent.name } }],
    createTime: now,
    updateTime: now,
    pending: true,
  }
}

export function beginComment(parent: Memo, comments: readonly Memo[], me: string, content: string, localName: string, now: string) {
  if (!canCommentOn(parent, me)) throw new Error("You can't comment on this memo.")
  const text = content.trim()
  if (!text) throw new Error("Write a comment first.")
  const pending = pendingComment(parent, me, text, localName, now)
  return {
    pending,
    parent: attachComment(parent, pending),
    comments: withPendingComment(comments, pending),
  }
}

export function finishComment(parent: Memo, comments: readonly Memo[], pendingName: string, saved: Memo) {
  const stamped = { ...saved, parent: saved.parent || parent.name, pending: undefined }
  return {
    parent: attachComment(detachComment(parent, pendingName), stamped),
    comments: settleComment(comments, pendingName, stamped),
  }
}

export async function commitComment(client: CommentClient, parent: Memo, me: string, content: string): Promise<Memo> {
  if (!canCommentOn(parent, me)) throw new Error("You can't comment on this memo.")
  const text = content.trim()
  if (!text) throw new Error("Write a comment first.")
  const saved = await client.createMemoComment(parent.name, { content: text, visibility: commentVisibility(parent) })
  if (!saved.name?.startsWith("memos/") || saved.creator !== me) throw new Error("The server didn't accept that comment.")
  return { ...saved, parent: saved.parent || parent.name }
}

export async function commitDeleteComment(client: CommentClient, comment: Memo, me: string): Promise<void> {
  if (!canDeleteComment(comment, me)) throw new Error("You can only delete your own comment.")
  await client.deleteMemo(comment.name)
}
