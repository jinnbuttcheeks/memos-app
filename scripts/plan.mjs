/** Deterministic lab data. No passwords or tokens. */

export const USERS = [
  { username: "ada", displayName: "Ada", role: "ADMIN" },
  { username: "bea", displayName: "Bea", role: "USER" },
  { username: "cam", displayName: "Cam", role: "USER" },
]

const BUCKETS = [
  [2026, 2, 4],
  [2026, 3, 6],
  [2026, 4, 8],
  [2026, 5, 10],
  [2026, 6, 10],
  [2026, 7, 12],
  [2026, 8, 14],
  [2026, 9, 16],
  [2026, 10, 18],
  [2026, 11, 22],
]

const TAGS = ["home", "garden", "work", "trip", "kitchen", "notes"]

const LINES = [
  "Rain on the studio window. Left the sketchbook open.",
  "Tomato seedlings are up. Two trays on the south sill.",
  "Call with the landlord moved to Thursday.",
  "Train was late and the light over the river was worth it.",
  "Soup: onion, white beans, a lot of pepper.",
  "Remember the spare key is in the blue tin.",
  "Read the first chapter again. The ending still surprises me.",
  "Market list\n\n- lemons\n- olive oil\n- bread",
  "A small bug in the deploy script:\n\n```\npath.join(root, name)\n```\nFixed before lunch.",
  "Walked the long way home. [The bridge cam](https://example.com) was down.",
  "Tasks for the weekend\n\n- [x] water the fern\n- [ ] mend the chair\n- [ ] write to Bea",
  "Pinned this so it stays at the top of the week.",
]

function pad(value) {
  return String(value).padStart(2, "0")
}

function dates() {
  const out = []
  for (const [year, month, count] of BUCKETS) {
    const cap = month === 11 ? 8 : new Date(year, month, 0).getDate()
    for (let index = 0; index < count; index += 1) {
      const day = (index * 3) % cap + 1
      const hour = 8 + (index % 10)
      out.push(`${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(index % 60)}:00Z`)
    }
  }
  return out
}

const DATEBOOK = dates()

export function visibilityFor(index) {
  const slot = index % 12
  if (slot < 4) return "PRIVATE"
  if (slot < 9) return "PROTECTED"
  return "PUBLIC"
}

export function memoPlan() {
  const memos = []
  for (const user of USERS) {
    for (let index = 0; index < 120; index += 1) {
      const tag = TAGS[index % TAGS.length]
      const extra = index % 5 === 0 ? ` #${TAGS[(index + 2) % TAGS.length]}` : ""
      let createTime = DATEBOOK[index]
      if (index >= 114) createTime = `2026-11-08T${pad(12 + (index - 114))}:${pad(10 + index - 114)}:00Z`
      const body = LINES[index % LINES.length]
      const heading = index % 7 === 0 ? `# ${user.displayName}'s note\n\n` : ""
      memos.push({
        username: user.username,
        index,
        visibility: visibilityFor(index),
        pinned: index % 40 === 0,
        image: index % 15 === 0,
        createTime,
        tags: [tag, ...(extra ? [TAGS[(index + 2) % TAGS.length]] : [])],
        content: `${heading}${body}\n\n#${tag}${extra}`,
      })
    }
  }
  return memos
}

export function visibleTo(viewer, memo) {
  if (memo.username === viewer) return true
  return memo.visibility === "PROTECTED" || memo.visibility === "PUBLIC"
}
