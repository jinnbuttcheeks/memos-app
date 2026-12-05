import type { Attachment, Memo, MemoRelation, Reaction, Visibility } from "../api/types.ts"

export type EditableVisibility = "PRIVATE" | "PROTECTED" | "PUBLIC"

export const VISIBILITY_OPTIONS: { id: EditableVisibility; label: string; hint: string }[] = [
  { id: "PRIVATE", label: "Private", hint: "Only you" },
  { id: "PROTECTED", label: "Workspace", hint: "People signed in on this server" },
  { id: "PUBLIC", label: "Public", hint: "Anyone the server allows" },
]

export function visibilityLabel(visibility: Visibility | string): string {
  if (visibility === "PRIVATE") return "Private"
  if (visibility === "PROTECTED") return "Workspace"
  if (visibility === "PUBLIC") return "Public"
  if (visibility === "SPACE") return "Space"
  return "Memo"
}

/** Cards show Private and Public only. Workspace stays unlabeled. */
export function cardVisibilityLabel(visibility: Visibility | string): string | null {
  if (visibility === "PRIVATE") return "Private"
  if (visibility === "PUBLIC") return "Public"
  return null
}

export function canEditMemo(memo: { creator: string; name: string }, userName: string): boolean {
  return memo.creator === userName && !memo.name.startsWith("local/")
}

export function sortMemos(list: readonly Memo[]): Memo[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    const delta = Date.parse(b.createTime) - Date.parse(a.createTime)
    if (delta !== 0) return delta
    return a.name < b.name ? 1 : -1
  })
}

export function mergePage(existing: readonly Memo[], page: readonly Memo[]): Memo[] {
  const seen = new Set(existing.map((memo) => memo.name))
  const next = existing.slice()
  for (const memo of page) {
    if (seen.has(memo.name)) continue
    seen.add(memo.name)
    next.push(memo)
  }
  return next
}

export function replaceMemo(list: readonly Memo[], name: string, next: Memo | null): Memo[] {
  if (next === null) return list.filter((memo) => memo.name !== name)
  const index = list.findIndex((memo) => memo.name === name)
  if (index < 0) return sortMemos([next, ...list])
  const copy = list.slice()
  copy[index] = next
  return sortMemos(copy)
}

export function memoMatches(memo: Memo, filter: { creator?: string | null; tag?: string | null }): boolean {
  if (filter.creator && memo.creator !== filter.creator) return false
  if (filter.tag && !memo.tags.includes(filter.tag)) return false
  return true
}

const TAG = /(?:^|\s)#([^\s#]+)/g

export function tagsInContent(content: string): string[] {
  const found: string[] = []
  for (const match of content.matchAll(TAG)) {
    const tag = match[1]?.replace(/[.,!?;:]+$/g, "")
    if (tag && !found.includes(tag)) found.push(tag)
  }
  return found
}

export function addTag(content: string, tag: string): string {
  const clean = tag.trim().replace(/^#/, "")
  if (!clean || /\s/.test(clean)) return content
  if (tagsInContent(content).includes(clean)) return content
  const spacer = content.length === 0 || /\s$/.test(content) ? "" : content.endsWith("\n") ? "" : " "
  const prefix = content.length === 0 ? "" : spacer || (content.endsWith("\n") ? "" : "\n")
  return `${content}${prefix}#${clean}`
}

export function removeTag(content: string, tag: string): string {
  const pattern = new RegExp(`(?:^|\\s)#${escapeRegExp(tag)}(?=\\s|$)`, "g")
  return content
    .replace(pattern, " ")
    .replace(/[ ]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

export function normalizeMemo(raw: Partial<Memo> & { name: string }): Memo {
  return {
    name: raw.name,
    creator: raw.creator ?? "",
    content: raw.content ?? "",
    visibility: (raw.visibility as Visibility) || "PRIVATE",
    state: raw.state === "ARCHIVED" ? "ARCHIVED" : "NORMAL",
    pinned: Boolean(raw.pinned),
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    snippet: raw.snippet ?? "",
    reactions: normalizeReactions(raw.reactions),
    parent: typeof raw.parent === "string" && raw.parent.startsWith("memos/") ? raw.parent : undefined,
    relations: normalizeRelations(raw.relations),
    createTime: raw.createTime ?? new Date().toISOString(),
    updateTime: raw.updateTime ?? raw.createTime ?? new Date().toISOString(),
    property: raw.property,
    pending: raw.pending,
  }
}

function normalizeRelations(value: readonly Partial<MemoRelation>[] | undefined): MemoRelation[] {
  if (!Array.isArray(value)) return []
  const relations: MemoRelation[] = []
  for (const raw of value) {
    if (!raw || (raw.type !== "COMMENT" && raw.type !== "REFERENCE")) continue
    const source = raw.memo?.name
    const target = raw.relatedMemo?.name
    if (!source?.startsWith("memos/") && !source?.startsWith("local/")) continue
    if (!target?.startsWith("memos/")) continue
    relations.push({ type: raw.type, memo: { name: source }, relatedMemo: { name: target } })
  }
  return relations
}

function normalizeReactions(value: readonly Partial<Reaction>[] | undefined): Reaction[] {
  if (!Array.isArray(value)) return []
  const reactions: Reaction[] = []
  for (const raw of value) {
    if (!raw || !raw.creator || !raw.reactionType) continue
    reactions.push({
      name: raw.name ?? "",
      creator: raw.creator,
      reactionType: raw.reactionType,
      createTime: raw.createTime ?? "",
    })
  }
  return reactions
}

export function attachmentPixelSize(src: string, attachments: readonly Attachment[]): { width: number; height: number } | undefined {
  const id = src.match(/attachments\/([^/?#]+)/)?.[1]
  const found = attachments.find((attachment) => {
    const attachmentId = attachment.name.split("/")[1]
    return (id !== undefined && attachmentId === id) || (attachment.filename !== "" && src.includes(attachment.filename))
  })
  const width = found?.mediaMetadata?.width
  const height = found?.mediaMetadata?.height
  if (!width || !height) return undefined
  return { width, height }
}

export function attachmentReferenced(content: string, attachmentName: string, filename: string): boolean {
  const id = attachmentName.split("/")[1] ?? ""
  return (id !== "" && content.includes(id)) || (filename !== "" && content.includes(filename))
}

export function safeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "file"
  const clean = base.replace(/[^\w.\- ()[\]]+/g, "_").slice(0, 80)
  return clean || "file"
}
