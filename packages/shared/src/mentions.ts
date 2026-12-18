import { z } from 'zod'

/** Characters of a Discord username (R-60-04). */
const nameChar = /[a-z0-9._]/i
const usernameLength = { min: 2, max: 32 } as const

/** At most this many members are notified per comment or update (R-60-05). */
export const mentionNotifyLimit = 10

/**
 * The distinct lowercase usernames written as `@name` (R-60-04), in order of
 * first appearance. A name counts only at the start of the text or after
 * whitespace or `(`, ends at the first character outside `a-z0-9._`, drops
 * trailing dots and must then be 2-32 characters.
 */
export function parseMentions(body: string): string[] {
  const found: string[] = []
  const seen = new Set<string>()
  const chars = Array.from(body)
  for (let i = 0; i < chars.length; i += 1) {
    if (chars[i] !== '@') continue
    const before = i === 0 ? '' : chars[i - 1]!
    if (i > 0 && !/\s/u.test(before) && before !== '(') continue
    let end = i + 1
    while (end < chars.length && nameChar.test(chars[end]!)) end += 1
    const name = chars
      .slice(i + 1, end)
      .join('')
      .replace(/\.+$/, '')
      .toLowerCase()
    i = end - 1
    if (name.length < usernameLength.min || name.length > usernameLength.max) {
      continue
    }
    if (seen.has(name)) continue
    seen.add(name)
    found.push(name)
  }
  return found
}

/** A mention matched against the trip's current members (R-60-05). */
export const mentionSchema = z.object({
  userId: z.guid(),
  username: z.string(),
  /** Shown as the `title` of the highlighted `@username` (R-60-08). */
  displayName: z.string(),
})

export type Mention = z.infer<typeof mentionSchema>
