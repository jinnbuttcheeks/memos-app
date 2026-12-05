import { isEmojiReaction } from "./reactions.ts"
import { EMOJI_GROUPS } from "./emoji-data.ts"

export { EMOJI_GROUPS }

type EmojiHit = { emoji: string; name: string }

const RECENT_KEY = "memos.emoji.recent"
const RECENT_LIMIT = 24

type RecentStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const INDEX: EmojiHit[] = EMOJI_GROUPS.flatMap((group) =>
  group.items
    .filter(([emoji]) => isEmojiReaction(emoji))
    .map(([emoji, name]) => ({ emoji, name })),
)

export function rememberEmoji(recent: readonly string[], emoji: string, limit = RECENT_LIMIT): string[] {
  if (!isEmojiReaction(emoji)) return recent.filter((item) => isEmojiReaction(item)).slice(0, limit)
  return [emoji, ...recent.filter((item) => item !== emoji && isEmojiReaction(item))].slice(0, limit)
}

export function readRecent(storage: RecentStorage = localStorage): string[] {
  const raw = storage.getItem(RECENT_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === "string" && isEmojiReaction(item)).slice(0, RECENT_LIMIT)
  } catch {
    return []
  }
}

export function writeRecent(recent: readonly string[], storage: RecentStorage = localStorage): void {
  const next: string[] = []
  for (const emoji of recent) {
    if (!isEmojiReaction(emoji) || next.includes(emoji)) continue
    next.push(emoji)
    if (next.length >= RECENT_LIMIT) break
  }
  storage.setItem(RECENT_KEY, JSON.stringify(next))
}

export function searchEmoji(query: string, limit = 80): EmojiHit[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const hits: EmojiHit[] = []
  for (const item of INDEX) {
    if (words.every((word) => item.name.includes(word))) {
      hits.push({ emoji: item.emoji, name: item.name })
      if (hits.length >= limit) break
    }
  }
  return hits
}
