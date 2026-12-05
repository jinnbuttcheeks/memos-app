import assert from "node:assert/strict"
import test from "node:test"
import { audience, isShareable, notificationFor } from "../src/audience.js"
import { previewText } from "../src/preview.js"

test("preview keeps readable text and drops markdown chrome", () => {
  assert.equal(previewText("Hello **world**"), "Hello world")
  assert.equal(previewText("# Title\n\nBody"), "Title Body")
  assert.equal(previewText("See [docs](https://example.com/secret)"), "See docs")
  assert.equal(previewText("Pic ![x](https://example.com/a.png) after"), "Pic after")
  assert.equal(previewText(""), "New memo")
  assert.equal(previewText("   "), "New memo")
})

test("preview truncates long text", () => {
  const text = previewText("a".repeat(400))
  assert.equal(text.length, 140)
  assert.ok(text.endsWith("…"))
  assert.equal(text.includes("a".repeat(200)), false)
})

test("only public and workspace memos are shareable", () => {
  assert.equal(isShareable("PUBLIC"), true)
  assert.equal(isShareable("PROTECTED"), true)
  assert.equal(isShareable("VISIBILITY_PUBLIC"), true)
  assert.equal(isShareable("PRIVATE"), false)
  assert.equal(isShareable("SPACE"), false)
  assert.equal(isShareable(""), false)
  assert.equal(isShareable("VISIBILITY_PRIVATE"), false)
})

test("private and space memos produce no notification and no audience", () => {
  const secret = "the-private-phrase-should-not-leak"
  for (const visibility of ["PRIVATE", "SPACE", ""]) {
    const memo = { name: "memos/1", creator: "users/1", visibility, content: secret }
    assert.equal(notificationFor(memo, "Ada"), null)
    assert.equal(audience([{ userName: "users/2", fcmToken: "tok", username: "bea" }], memo).length, 0)
    assert.equal(JSON.stringify(notificationFor(memo, "Ada")).includes(secret), false)
  }
})

test("a shareable memo notifies everyone except the author", () => {
  const memo = { name: "memos/9", creator: "users/ada", visibility: "PUBLIC", content: "Garden update" }
  const devices = [
    { userName: "users/ada", username: "ada", fcmToken: "author-token" },
    { userName: "users/bea", username: "bea", fcmToken: "bea-token" },
    { userName: "users/cy", username: "cy", fcmToken: "cy-token" },
  ]
  const recipients = audience(devices, memo).map((device) => device.fcmToken)
  assert.deepEqual(recipients, ["bea-token", "cy-token"])
  const note = notificationFor(memo, "Ada Lovelace")
  assert.equal(note.title, "Ada Lovelace")
  assert.equal(note.body, "Garden update")
  assert.equal(note.data.visibility, "PUBLIC")
  assert.equal(note.data.memo, "memos/9")
})
