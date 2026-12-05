import type { Memo, Reaction } from "../api/types.ts"

/**
 * Memos 26.11 stores reaction_type as a string, not an enum.
 * proto/api/memo_service.proto field 3: `string reaction_type`, "such as an emoji".
 * SQLite `reaction.reaction_type` is TEXT NOT NULL with no allow-list.
 * The server accepts any emoji the client sends.
 */
const REACTION_CHOICES = ["👍", "❤️", "😄", "🎉"] as const

const KEYCAP = /^[#*0-9]\uFE0F?\u20E3$/u

export function isEmojiReaction(value: string): boolean {
  const text = value.trim()
  if (!text || typeof Intl.Segmenter !== "function") return false
  const graphemes = [...new Intl.Segmenter().segment(text)]
  if (graphemes.length !== 1) return false
  const cluster = graphemes[0]?.segment ?? ""
  if (KEYCAP.test(cluster)) return true
  return /\p{Extended_Pictographic}/u.test(cluster) || /^(?:\p{Regional_Indicator}){2}$/u.test(cluster)
}

type ReactionClient = {
  upsertReaction(memoName: string, reactionType: string): Promise<Reaction>
  deleteReaction(name: string): Promise<void>
}

export function canReactTo(memo: Pick<Memo, "name" | "creator" | "state" | "pending">, me: string): boolean {
  return Boolean(me) && memo.creator !== me && memo.state !== "ARCHIVED" && !memo.pending && memo.name.startsWith("memos/")
}

export function reactionRows(
  reactions: readonly Reaction[],
  me: string,
  interactive: boolean,
  presets: readonly string[] = REACTION_CHOICES,
): { type: string; count: number; mine: boolean }[] {
  const chosen = presets.filter((type) => isEmojiReaction(type))
  const types: string[] = interactive ? [...(chosen.length > 0 ? chosen : REACTION_CHOICES)] : []
  for (const reaction of reactions) {
    if (reaction.reactionType && !types.includes(reaction.reactionType)) types.push(reaction.reactionType)
  }
  return types
    .map((type) => {
      const matching = reactions.filter((reaction) => reaction.reactionType === type)
      return { type, count: matching.length, mine: matching.some((reaction) => reaction.creator === me) }
    })
    .filter((row) => interactive || row.count > 0)
}

export function optimisticReactions(reactions: readonly Reaction[], me: string, reactionType: string): Reaction[] {
  const mine = reactions.find((reaction) => reaction.creator === me && reaction.reactionType === reactionType)
  if (mine) return reactions.filter((reaction) => reaction !== mine)
  return [...reactions, { name: "", creator: me, reactionType, createTime: "" }]
}

export async function commitReactionToggle(client: ReactionClient, memo: Memo, me: string, reactionType: string): Promise<Reaction[]> {
  if (!isEmojiReaction(reactionType)) throw new Error("Pick an emoji.")
  if (!canReactTo(memo, me)) throw new Error("You can't react to this memo.")
  const mine = memo.reactions.find((reaction) => reaction.creator === me && reaction.reactionType === reactionType)
  if (mine) {
    if (!mine.name.startsWith(`${memo.name}/reactions/`)) throw new Error("Can't remove that reaction.")
    await client.deleteReaction(mine.name)
    return memo.reactions.filter((reaction) => reaction !== mine)
  }
  const saved = await client.upsertReaction(memo.name, reactionType)
  if (!saved.name.startsWith(`${memo.name}/reactions/`) || saved.creator !== me || saved.reactionType !== reactionType) {
    throw new Error("The server didn't accept that reaction.")
  }
  return [...memo.reactions, saved]
}
