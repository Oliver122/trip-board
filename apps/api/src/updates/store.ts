import {
  tripUpdateLimits,
  type Mention,
  type TripUpdate,
} from '@tripboard/shared'
import type { Pool } from 'pg'
import { activity, notifyTrip } from '../activity/record.js'
import {
  matchMentions,
  mentionMembers,
  notifiedUserIds,
} from '../comments/mention-match.js'
import { withTransaction } from '../db/transaction.js'
import { requireTripRole } from '../trips/roles.js'

type UpdateFailure = { ok: false; status: 403 | 404 }

type UpdateRow = {
  id: string
  trip_id: string
  body: string
  created_at: Date
  author_id: string | null
  author_name: string | null
  author_avatar: string | null
}

function rowToUpdate(row: UpdateRow, members: Mention[]): TripUpdate {
  return {
    id: row.id,
    tripId: row.trip_id,
    body: row.body,
    createdAt: row.created_at.toISOString(),
    author: row.author_id
      ? {
          id: row.author_id,
          displayName: row.author_name ?? '',
          avatarUrl: row.author_avatar,
        }
      : null,
    mentions: matchMentions(row.body, members),
  }
}

export async function listUpdates(
  pool: Pool,
  userId: string,
  tripId: string,
): Promise<{ ok: true; updates: TripUpdate[] } | UpdateFailure> {
  const access = await requireTripRole(pool, tripId, userId, 'visitor')
  if (!access.ok) return access
  const result = await pool.query<UpdateRow>(
    `
    SELECT t.id, t.trip_id, t.body, t.created_at, t.author_id,
      COALESCE(u.display_name, u.username) AS author_name,
      u.avatar_url AS author_avatar
    FROM trip_updates t
    LEFT JOIN users u ON u.id = t.author_id
    WHERE t.trip_id = $1
    ORDER BY t.created_at DESC, t.id DESC
    LIMIT $2
    `,
    [tripId, tripUpdateLimits.list],
  )
  const members = await mentionMembers(pool, tripId)
  return {
    ok: true,
    updates: result.rows.map((row) => rowToUpdate(row, members)),
  }
}

export async function createUpdate(
  pool: Pool,
  userId: string,
  tripId: string,
  body: string,
): Promise<
  { ok: true; update: TripUpdate; mentionedUserIds: string[] } | UpdateFailure
> {
  return withTransaction(pool, async (tx) => {
    const access = await requireTripRole(tx, tripId, userId, 'planner')
    if (!access.ok) return access
    const inserted = await tx.query<UpdateRow & { trip_name: string }>(
      `
      WITH added AS (
        INSERT INTO trip_updates (trip_id, author_id, body, created_at)
        VALUES ($1, $2, $3, date_trunc('milliseconds', clock_timestamp()))
        RETURNING id, trip_id, author_id, body, created_at
      )
      SELECT a.id, a.trip_id, a.body, a.created_at, a.author_id,
        COALESCE(u.display_name, u.username) AS author_name,
        u.avatar_url AS author_avatar,
        t.name AS trip_name
      FROM added a
      JOIN users u ON u.id = a.author_id
      JOIN trips t ON t.id = a.trip_id
      `,
      [tripId, userId, body],
    )
    const row = inserted.rows[0]
    if (!row) throw new Error('update insert failed')
    // The text never goes into the activity log (R-60-06).
    await activity.record(tx, {
      actor: userId,
      trip: row.trip_id,
      action: 'update.create',
      entityId: row.id,
      metadata: { trip: row.trip_name },
    })
    await notifyTrip(tx, {
      tripId: row.trip_id,
      resource: 'update',
      id: row.trip_id,
      action: 'create',
      actorId: userId,
    })
    const update = rowToUpdate(row, await mentionMembers(tx, row.trip_id))
    return {
      ok: true,
      update,
      mentionedUserIds: notifiedUserIds(update.mentions, userId),
    }
  })
}
