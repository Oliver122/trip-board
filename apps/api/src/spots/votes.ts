import type { Pool, PoolClient } from 'pg'
import { activity } from '../activity/record.js'
import { withTransaction } from '../db/transaction.js'
import { requireTripRole } from '../trips/roles.js'

type Queryable = Pool | PoolClient

/**
 * Sets or removes the caller's vote (R-83-01). A call that changes nothing
 * records nothing. The spot itself is never written, so its `updated_at` stays
 * and nobody's open edit runs into a conflict (R-83-02).
 */
export async function setVote(
  pool: Pool,
  userId: string,
  spotId: string,
  wanted: boolean,
): Promise<{ ok: true } | { ok: false; status: 403 | 404 }> {
  return withTransaction(pool, async (tx) => {
    // KEY SHARE: the spot cannot be deleted between this check and the insert.
    const found = await tx.query<{
      trip_id: string
      trip_name: string
      title: string
    }>(
      `
      SELECT s.trip_id, t.name AS trip_name, s.title
      FROM spots s
      JOIN trips t ON t.id = s.trip_id
      WHERE s.id = $1
      FOR KEY SHARE OF s
      `,
      [spotId],
    )
    const spot = found.rows[0]
    if (!spot) return { ok: false, status: 404 }
    const access = await requireTripRole(tx, spot.trip_id, userId, 'visitor')
    if (!access.ok) return access
    // Selecting the membership also covers a member removed since the check.
    const changed = wanted
      ? await tx.query(
          `
          INSERT INTO spot_votes (trip_id, spot_id, user_id)
          SELECT trip_id, $2, user_id FROM trip_members
          WHERE trip_id = $1 AND user_id = $3
          FOR KEY SHARE
          ON CONFLICT DO NOTHING
          `,
          [spot.trip_id, spotId, userId],
        )
      : await tx.query(
          'DELETE FROM spot_votes WHERE spot_id = $1 AND user_id = $2',
          [spotId, userId],
        )
    if (changed.rowCount) {
      await activity.record(tx, {
        actor: userId,
        trip: spot.trip_id,
        action: wanted ? 'vote.add' : 'vote.remove',
        entityId: spotId,
        resource: 'vote',
        metadata: { trip: spot.trip_name, spot: spot.title },
      })
    }
    return { ok: true }
  })
}

/** The voters of a spot, oldest vote first. The caller checked the access. */
export async function listVoters(
  db: Queryable,
  spotId: string,
): Promise<string[]> {
  const result = await db.query<{ user_id: string }>(
    'SELECT user_id FROM spot_votes WHERE spot_id = $1 ORDER BY created_at, user_id',
    [spotId],
  )
  return result.rows.map((row) => row.user_id)
}
