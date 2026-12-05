/** Types aligned with Memos 26.11.0 proto JSON (camelCase). */

export type Visibility = "PRIVATE" | "PROTECTED" | "PUBLIC" | "SPACE"

type MemoState = "NORMAL" | "ARCHIVED" | "STATE_UNSPECIFIED"

export type Attachment = {
  name: string
  filename: string
  type: string
  size?: string | number
  memo?: string
  externalLink?: string
  /** Present when the client stored display size. The server does not measure files itself. */
  mediaMetadata?: { width?: number; height?: number }
}

export type Reaction = {
  name: string
  creator: string
  reactionType: string
  createTime: string
}

/** Directed link. COMMENT is output only and means `memo` comments on `relatedMemo`. */
export type MemoRelation = {
  type: "REFERENCE" | "COMMENT"
  memo: { name: string }
  relatedMemo: { name: string }
}

export type Memo = {
  name: string
  creator: string
  content: string
  visibility: Visibility
  state: MemoState
  pinned: boolean
  attachments: Attachment[]
  tags: string[]
  snippet: string
  reactions: Reaction[]
  /** Output only. Set on a comment memo to the context memo, `memos/{memo}`. */
  parent?: string
  relations?: MemoRelation[]
  createTime: string
  updateTime: string
  property?: {
    title?: string
    hasLink?: boolean
    hasCode?: boolean
    hasTaskList?: boolean
    hasIncompleteTasks?: boolean
    hasInlineImage?: boolean
  }
  /** Client-only. True while a create is in flight. */
  pending?: boolean
}

export type User = {
  name: string
  username: string
  displayName: string
  avatarUrl: string
  description?: string
  role?: "ADMIN" | "USER" | "ROLE_UNSPECIFIED" | string
  state?: string
}

export type UserStats = {
  name: string
  totalMemoCount: number
  tagCounts?: Record<string, number>
  memoCreatedTimestamps?: string[]
  pinnedMemos?: string[]
}

export type InstanceProfile = {
  version: string
  commit?: string
  accessMode?: string
  needsSetup?: boolean
  instanceUrl?: string
}

export type PersonalAccessToken = {
  name: string
  description?: string
  createTime?: string
  expireTime?: string
}

export type MemoDraft = {
  content: string
  visibility: "PRIVATE" | "PROTECTED" | "PUBLIC"
  pinned: boolean
  updatedAt: number
  createTime?: string
}

export type Account = {
  serverUrl: string
  user: User
  token: string
  /** Resource name when this app created the token, so sign-out can revoke it. */
  tokenResourceName: string | null
}

/** No server is built in. People type their own. */
export const DEFAULT_SERVER = ""
export const SERVER_PLACEHOLDER = "https://memos.example.com"

export const PAGE_SIZE = 24
