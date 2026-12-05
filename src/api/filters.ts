/** CEL filters for Memos 26.11 ListMemos / ListUserStats. */

export function celString(value: string): string {
  if (/[\u0000-\u001f]/.test(value)) throw new Error("That filter value isn't allowed.")
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
}

const CREATOR = /^users\/[A-Za-z0-9][A-Za-z0-9-]{0,35}$/

export function buildMemoFilter(opts: {
  creator?: string | null
  tag?: string | null
  start?: string | null
  end?: string | null
}): string {
  const terms: string[] = []
  if (opts.creator) {
    if (!CREATOR.test(opts.creator)) throw new Error("Unknown author.")
    terms.push(`creator == ${celString(opts.creator)}`)
  }
  if (opts.tag) {
    terms.push(`${celString(opts.tag)} in tags`)
  }
  if (opts.start) {
    if (!isRfc3339(opts.start)) throw new Error("Bad start time.")
    terms.push(`created_ts >= timestamp(${celString(opts.start)})`)
  }
  if (opts.end) {
    if (!isRfc3339(opts.end)) throw new Error("Bad end time.")
    terms.push(`created_ts < timestamp(${celString(opts.end)})`)
  }
  return terms.join(" && ")
}

function isRfc3339(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)
}
