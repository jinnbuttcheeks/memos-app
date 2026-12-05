import assert from "node:assert/strict"
import test from "node:test"
import { isCommentMemo } from "../src/audience.js"
import { createMemos } from "../src/memos.js"
import { parseCreatedMemo } from "../src/webhook.js"

test("a comment webhook is not a new post", () => {
  const parsed = parseCreatedMemo({
    activityType: "memos.memo.comment.created",
    creator: "users/ada",
    memo: {
      name: "memos/c",
      creator: "users/ada",
      visibility: "PUBLIC",
      content: "Nice",
      parent: "memos/m",
      createTime: "2026-11-09T01:00:00Z",
    },
  })
  assert.equal(parsed, null)
})

test("a created memo that is a comment is not a new post", () => {
  assert.equal(
    parseCreatedMemo({
      activityType: "memos.memo.created",
      memo: {
        name: "memos/c",
        creator: "users/ada",
        visibility: "PUBLIC",
        content: "Nice",
        parent: "memos/m",
      },
    }),
    null,
  )
  assert.equal(
    parseCreatedMemo({
      activityType: "memos.memo.created",
      memo: {
        name: "memos/c",
        creator: "users/ada",
        visibility: "PROTECTED",
        content: "Nice",
        relations: [{ type: "COMMENT", memo: { name: "memos/c" }, relatedMemo: { name: "memos/m" } }],
      },
    }),
    null,
  )
  const post = parseCreatedMemo({
    activityType: "memos.memo.created",
    memo: {
      name: "memos/m",
      creator: "users/ada",
      visibility: "PUBLIC",
      content: "A note",
      relations: [{ type: "COMMENT", memo: { name: "memos/c" }, relatedMemo: { name: "memos/m" } }],
    },
  })
  assert.equal(post.name, "memos/m")
  assert.equal(isCommentMemo(post), false)
})

test("the poll list drops comment memos before they can notify", async () => {
  const calls = []
  const memos = createMemos({
    baseUrl: "https://memo.example.com",
    fetchImpl: async (url) => {
      calls.push(String(url))
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            memos: [
              { name: "memos/m", creator: "users/ada", visibility: "PUBLIC", content: "A note", createTime: "2026-11-09T00:00:00Z" },
              {
                name: "memos/c",
                creator: "users/bea",
                visibility: "PUBLIC",
                content: "Nice",
                parent: "memos/m",
                createTime: "2026-11-09T01:00:00Z",
              },
            ],
            nextPageToken: "",
          }),
      }
    },
  })
  const page = await memos.listShareable("poll-token")
  assert.deepEqual(
    page.memos.map((memo) => memo.name),
    ["memos/m"],
  )
  assert.equal(calls.length, 1)
})
