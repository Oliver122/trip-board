import type { Member } from '@tripboard/shared'

/**
 * The `@…` being typed at the caret: `@` at the start or after whitespace, so
 * never inside a URL or an address such as `mail@x` (R-60-08).
 */
export function mentionQuery(
  text: string,
  caret: number,
): { start: number; query: string } | null {
  const match = /(?<=^|\s)@([^\s@]{0,32})$/.exec(text.slice(0, caret))
  return match ? { start: match.index, query: match[1]! } : null
}

/** Members whose username, display name or one of its words starts so. */
export function matchMembers(members: Member[], query: string): Member[] {
  const wanted = query.toLocaleLowerCase()
  return members.filter((member) => {
    const name = member.name.toLocaleLowerCase()
    return [member.username.toLowerCase(), name, ...name.split(/\s+/)].some(
      (text) => text.startsWith(wanted),
    )
  })
}

/** Replaces `text[start, end)` with `@username ` and says where the caret goes. */
export function insertMention(
  text: string,
  start: number,
  end: number,
  username: string,
): { text: string; caret: number } {
  const before = `${text.slice(0, start)}@${username} `
  return {
    text: before + text.slice(end).replace(/^ /, ''),
    caret: before.length,
  }
}
