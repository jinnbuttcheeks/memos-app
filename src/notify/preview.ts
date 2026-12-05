/** Short lock-screen preview. Keep this in step with relay/src/preview.js and MemoRefresh.swift. */

const LIMIT = 140

export function previewText(content: string, limit = LIMIT): string {
  let text = String(content ?? "")
  text = text.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, " $1 ")
  text = text.replace(/`([^`]+)`/g, "$1")
  text = text.replace(/!\[[^\]]*]\([^)]*\)/g, " ")
  text = text.replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
  text = text.replace(/^#{1,6}\s+/gm, "")
  text = text.replace(/[*_]{1,3}/g, "")
  text = text.replace(/<[^>\n]+>/g, " ")
  text = text.replace(/\s+/g, " ").trim()
  if (!text) return "New memo"
  if (text.length <= limit) return text
  let cut = text.slice(0, Math.max(1, limit - 1)).trimEnd()
  const last = cut.charCodeAt(cut.length - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1).trimEnd()
  return `${cut}…`
}
