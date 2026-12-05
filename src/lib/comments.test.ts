import { describe, expect, it } from "vitest"
import type { Memo, MemoRelation } from "../api/types.ts"
import { normalizeMemo } from "./memo.ts"
import {
  attachComment,
  beginComment,
  canCommentOn,
  canDeleteComment,
  commentCount,
  commentLabel,
  showsCommentCount,
  showsInlineComments,
  commentVisibility,
  commitComment,
  commitDeleteComment,
  detachComment,
  finishComment,
  isCommentMemo,
  shownMemo,
  topLevelMemos,
} from "./comments.ts"

const me = "users/ada"
const other = "users/bea"

function memo(partial: Partial<Memo> = {}): Memo {
  return {
    name: partial.name ?? "memos/m",
    creator: partial.creator ?? other,
    content: partial.content ?? "A note",
    visibility: partial.visibility ?? "PUBLIC",
    state: partial.state ?? "NORMAL",
    pinned: false,
    attachments: [],
    tags: [],
    snippet: "",
    reactions: [],
    relations: partial.relations,
    parent: partial.parent,
    createTime: partial.createTime ?? "2026-11-09T00:00:00Z",
    updateTime: partial.updateTime ?? "2026-11-09T00:00:00Z",
    pending: partial.pending,
  }
}

function link(source: string, target: string, type: MemoRelation["type"] = "COMMENT"): MemoRelation {
  return { type, memo: { name: source }, relatedMemo: { name: target } }
}

describe("comment identity", () => {
  it("keeps the parent and COMMENT relation when a memo is normalized", () => {
    const normalized = normalizeMemo({
      name: "memos/c",
      creator: me,
      content: "Nice",
      parent: "memos/m",
      relations: [link("memos/c", "memos/m")],
    })
    expect(normalized.parent).toBe("memos/m")
    expect(normalized.relations).toEqual([link("memos/c", "memos/m")])
    expect(isCommentMemo(normalized)).toBe(true)
  })

  it("treats a parent link or an outgoing COMMENT relation as a comment", () => {
    expect(isCommentMemo(memo({ parent: "memos/m" }))).toBe(true)
    expect(isCommentMemo(memo({ name: "memos/c", relations: [link("memos/c", "memos/m")] }))).toBe(true)
    expect(isCommentMemo(memo({ relations: [link("memos/c", "memos/m")] }))).toBe(false)
    expect(isCommentMemo(memo({ relations: [link("memos/m", "memos/other", "REFERENCE")] }))).toBe(false)
  })

  it("drops comment memos from the top-level feed", () => {
    const post = memo()
    const comment = memo({ name: "memos/c", parent: "memos/m", content: "Nice" })
    expect(topLevelMemos([post, comment]).map((item) => item.name)).toEqual(["memos/m"])
  })
})

describe("comment count", () => {
  it("counts incoming comments once and ignores references", () => {
    const post = memo({
      relations: [
        link("memos/c1", "memos/m"),
        link("memos/c1", "memos/m"),
        link("memos/c2", "memos/m"),
        link("memos/m", "memos/other", "REFERENCE"),
        link("memos/m", "memos/elsewhere"),
      ],
    })
    expect(commentCount(post)).toBe(2)
    expect(commentLabel(0)).toBe("Comment")
    expect(commentLabel(1)).toBe("1 comment")
    expect(commentLabel(2)).toBe("2 comments")
  })

  it("inlines one or two comments and leaves the rest on the thread button", () => {
    expect(showsInlineComments(0)).toBe(false)
    expect(showsInlineComments(1)).toBe(true)
    expect(showsInlineComments(2)).toBe(true)
    expect(showsInlineComments(3)).toBe(false)
    expect(showsCommentCount(0)).toBe(false)
    expect(showsCommentCount(2)).toBe(false)
    expect(showsCommentCount(3)).toBe(true)
  })
})

describe("who can comment", () => {
  it("allows a saved memo and refuses archived, unsaved, and space memos", () => {
    expect(canCommentOn(memo(), me)).toBe(true)
    expect(canCommentOn(memo({ creator: me }), me)).toBe(true)
    expect(canCommentOn(memo({ state: "ARCHIVED" }), me)).toBe(false)
    expect(canCommentOn(memo({ pending: true }), me)).toBe(false)
    expect(canCommentOn(memo({ name: "local/1" }), me)).toBe(false)
    expect(canCommentOn(memo({ visibility: "SPACE" }), me)).toBe(false)
    expect(canCommentOn(memo(), "")).toBe(false)
  })

  it("uses the memo visibility so other signed-in readers can see the comment", () => {
    expect(commentVisibility(memo({ visibility: "PROTECTED" }))).toBe("PROTECTED")
    expect(commentVisibility(memo({ visibility: "PRIVATE" }))).toBe("PRIVATE")
    expect(commentVisibility(memo({ visibility: "PUBLIC" }))).toBe("PUBLIC")
  })

  it("lets only the author delete a saved comment", () => {
    const mine = memo({ name: "memos/c", creator: me, parent: "memos/m" })
    const theirs = memo({ name: "memos/c", creator: other, parent: "memos/m" })
    expect(canDeleteComment(mine, me)).toBe(true)
    expect(canDeleteComment(theirs, me)).toBe(false)
    expect(canDeleteComment({ ...mine, pending: true }, me)).toBe(false)
    expect(canDeleteComment({ ...mine, name: "local/1" }, me)).toBe(false)
  })
})

describe("optimistic comments", () => {
  it("adds a pending comment and rolls back without leaving a count behind", () => {
    const parent = memo()
    const before = { parent, comments: [] as Memo[] }
    const started = beginComment(before.parent, before.comments, me, "  Nice one  ", "local/1", "2026-11-09T01:00:00Z")
    expect(before.comments).toEqual([])
    expect(commentCount(before.parent)).toBe(0)
    expect(started.pending.content).toBe("Nice one")
    expect(started.pending.pending).toBe(true)
    expect(started.pending.visibility).toBe("PUBLIC")
    expect(commentCount(started.parent)).toBe(1)
    expect(started.comments.map((item) => item.name)).toEqual(["local/1"])
    expect(isCommentMemo(started.pending)).toBe(true)
    const undone = detachComment(started.parent, started.pending.name)
    expect(commentCount(undone)).toBe(0)
  })

  it("replaces the pending comment with the saved one without counting twice", () => {
    const parent = memo()
    const started = beginComment(parent, [], me, "Nice", "local/1", "2026-11-09T01:00:00Z")
    const saved = memo({
      name: "memos/c",
      creator: me,
      content: "Nice",
      parent: "memos/m",
      visibility: "PUBLIC",
      createTime: "2026-11-09T01:00:01Z",
    })
    const done = finishComment(started.parent, started.comments, started.pending.name, saved)
    expect(done.comments.map((item) => item.name)).toEqual(["memos/c"])
    expect(commentCount(done.parent)).toBe(1)
    expect(done.comments[0]?.pending).toBeUndefined()
  })

  it("uses the store relations so a day-list count follows a post or a delete", () => {
    const fetched = memo({
      name: "memos/m",
      content: "Day note",
      relations: [link("memos/c1", "memos/m")],
    })
    const posted = attachComment(fetched, { name: "memos/c2" })
    const card = shownMemo(fetched, posted.relations)
    expect(card.content).toBe("Day note")
    expect(commentCount(fetched)).toBe(1)
    expect(commentCount(card)).toBe(2)
    expect(commentCount(shownMemo(fetched, detachComment(posted, "memos/c1").relations))).toBe(1)
    expect(commentCount(shownMemo(fetched, undefined))).toBe(1)
  })
})

describe("comment requests", () => {
  it("creates a comment on the parent and does not call the server when it cannot", async () => {
    const calls: string[] = []
    const client = {
      createMemoComment: async (parent: string, comment: { content: string; visibility: string }) => {
        calls.push(`${parent} ${comment.visibility} ${comment.content}`)
        return memo({ name: "memos/c", creator: me, content: comment.content, parent, visibility: "PUBLIC" })
      },
      deleteMemo: async (name: string) => {
        calls.push(`delete ${name}`)
      },
    }
    const saved = await commitComment(client, memo(), me, "Nice")
    expect(calls).toEqual(["memos/m PUBLIC Nice"])
    expect(saved.name).toBe("memos/c")
    expect(saved.parent).toBe("memos/m")
    await expect(commitComment(client, memo({ state: "ARCHIVED" }), me, "Nice")).rejects.toThrow(/can't comment/i)
    await expect(commitComment(client, memo(), me, "   ")).rejects.toThrow(/write a comment/i)
    expect(calls).toEqual(["memos/m PUBLIC Nice"])
  })

  it("leaves the previous comments in place when the server rejects the change", async () => {
    const current = [memo({ name: "memos/old", creator: other, content: "Earlier", parent: "memos/m" })]
    const parent = memo()
    const client = {
      createMemoComment: async () => {
        throw Object.assign(new Error("permission denied"), { status: 403 })
      },
      deleteMemo: async () => {
        throw new Error("delete")
      },
    }
    await expect(commitComment(client, parent, me, "Nice")).rejects.toThrow(/permission denied/)
    expect(current).toHaveLength(1)
    expect(commentCount(parent)).toBe(0)
    expect(attachComment(parent, current[0]!).name).toBe("memos/m")
  })

  it("deletes only the signed-in user's comment", async () => {
    const calls: string[] = []
    const client = {
      createMemoComment: async () => {
        throw new Error("create")
      },
      deleteMemo: async (name: string) => {
        calls.push(name)
      },
    }
    const mine = memo({ name: "memos/c", creator: me, parent: "memos/m" })
    const theirs = memo({ name: "memos/d", creator: other, parent: "memos/m" })
    await commitDeleteComment(client, mine, me)
    await expect(commitDeleteComment(client, theirs, me)).rejects.toThrow(/your own/i)
    expect(calls).toEqual(["memos/c"])
  })

  it("rejects a create response that is not this user's comment", async () => {
    const client = {
      createMemoComment: async () => memo({ name: "memos/c", creator: other, content: "Nice", parent: "memos/m" }),
      deleteMemo: async () => undefined,
    }
    await expect(commitComment(client, memo(), me, "Nice")).rejects.toThrow(/didn't accept/i)
  })
})
