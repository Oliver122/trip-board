import {
  mentionNotifyLimit,
  parseMentions,
  type Mention,
} from '@tripboard/shared'
import type { Pool, PoolClient } from 'pg'

/** The trip's current members, as mention targets (R-60-05). */
export async function mentionMembers(
  db: Pool | PoolClient,
  tripId: string,
): Promise<Mention[]> {
  const result = await db.query<{
    user_id: string
    username: string
    display_name: string | null
  }>(
    `
    SELECT u.id AS user_id, u.username, u.display_name
    FROM trip_members m
    JOIN users u ON u.id = m.user_id
    WHERE m.trip_id = $1
    `,
    [tripId],
  )
  return result.rows.map((row) => ({
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name ?? row.username,
  }))
}

/** The members a body mentions, in order of first appearance. */
export function matchMentions(body: string, members: Mention[]): Mention[] {
  const byName = new Map(
    members.map((member) => [member.username.toLowerCase(), member]),
  )
  return parseMentions(body).flatMap((name) => byName.get(name) ?? [])
}

/**
 * Who a write notifies (R-60-05): the mentioned members without the author and
 * without those the old body already mentioned, at most 10.
 */
export function notifiedUserIds(
  mentions: Mention[],
  authorId: string,
  previousBody: string | null = null,
): string[] {
  const before = new Set(
    previousBody === null ? [] : parseMentions(previousBody),
  )
  return mentions
    .filter(
      (mention) =>
        mention.userId !== authorId &&
        !before.has(mention.username.toLowerCase()),
    )
    .slice(0, mentionNotifyLimit)
    .map((mention) => mention.userId)
}
