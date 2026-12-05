export type SeenCursor = { createTime: string; name: string }

function timeOf(value: string): number {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/** Move the cursor forward to the newest memo. Never backward. */
export function nextCursor(current: SeenCursor | null, memos: readonly { name: string; createTime: string }[]): SeenCursor | null {
  let best = current
  for (const memo of memos) {
    if (!memo.name || !memo.createTime) continue
    if (!best) {
      best = { createTime: memo.createTime, name: memo.name }
      continue
    }
    const memoTime = timeOf(memo.createTime)
    const bestTime = timeOf(best.createTime)
    if (memoTime > bestTime || (memoTime === bestTime && memo.name > best.name)) {
      best = { createTime: memo.createTime, name: memo.name }
    }
  }
  return best
}
