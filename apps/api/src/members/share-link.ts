import { randomBytes } from 'node:crypto'
import type { SharedEntry, SharedPlan } from '@tripboard/shared'
import type { Pool } from 'pg'
import { activity } from '../activity/record.js'
import { withTransaction } from '../db/transaction.js'
import { requireTripRole } from '../trips/roles.js'

type Refused = { ok: false; status: 403 | 404 }

/** 24 random bytes (192 bits) as base64url (R-85-01). */
const tokenPattern = /^[A-Za-z0-9_-]{32}$/

function newToken(): string {
  return randomBytes(24).toString('base64url')
}

export async function readShareLink(
  pool: Pool,
  tripId: string,
  userId: string,
): Promise<{ ok: true; token: string | null } | Refused> {
  const access = await requireTripRole(pool, tripId, userId, 'owner')
  if (!access.ok) return access
  const found = await pool.query<{ token: string }>(
    'SELECT token FROM trip_share_links WHERE trip_id = $1',
    [tripId],
  )
  return { ok: true, token: found.rows[0]?.token ?? null }
}

/** Creates the link, or renews it: the old token is overwritten (R-85-01). */
export async function writeShareLink(
  pool: Pool,
  userId: string,
  tripId: string,
  now: Date,
): Promise<{ ok: true; token: string } | Refused> {
  return withTransaction(pool, async (tx) => {
    const access = await requireTripRole(tx, tripId, userId, 'owner')
    if (!access.ok) return access
    const token = newToken()
    // xmax is 0 only for a row this statement inserted.
    const written = await tx.query<{ created: boolean }>(
      `
      INSERT INTO trip_share_links (trip_id, token, created_by, created_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (trip_id) DO UPDATE
        SET token = EXCLUDED.token,
            created_by = EXCLUDED.created_by,
            created_at = EXCLUDED.created_at
      RETURNING (xmax = 0) AS created
      `,
      [tripId, token, userId, now],
    )
    // The token stays out of the history: it is the key to the plan.
    await activity.record(tx, {
      actor: userId,
      trip: tripId,
      action: written.rows[0]?.created
        ? 'share_link.create'
        : 'share_link.renew',
      entityId: tripId,
    })
    return { ok: true, token }
  })
}

export async function removeShareLink(
  pool: Pool,
  userId: string,
  tripId: string,
): Promise<{ ok: true } | Refused> {
  return withTransaction(pool, async (tx) => {
    const access = await requireTripRole(tx, tripId, userId, 'owner')
    if (!access.ok) return access
    const removed = await tx.query(
      'DELETE FROM trip_share_links WHERE trip_id = $1',
      [tripId],
    )
    if (removed.rowCount) {
      await activity.record(tx, {
        actor: userId,
        trip: tripId,
        action: 'share_link.revoke',
        entityId: tripId,
      })
    }
    return { ok: true }
  })
}

/**
 * The plan behind a token, or null for a malformed, unknown, renewed or
 * turned-off one (R-85-04). Home spots never leave the database (R-85-03).
 */
export async function readSharedPlan(
  pool: Pool,
  token: string,
): Promise<SharedPlan | null> {
  if (!tokenPattern.test(token)) return null
  const trips = await pool.query<{
    id: string
    name: string
    start_date: string | null
    end_date: string | null
  }>(
    `
    SELECT t.id, t.name, t.start_date::text, t.end_date::text
    FROM trip_share_links l
    JOIN trips t ON t.id = l.trip_id
    WHERE l.token = $1
    `,
    [token],
  )
  const trip = trips.rows[0]
  if (!trip) return null
  const entries = await pool.query<SharedEntry>(
    `
    SELECT
      pe.title,
      pe.start_date::text AS "startDate",
      pe.end_date::text AS "endDate",
      to_char(pe.start_time, 'HH24:MI') AS "startTime",
      to_char(pe.end_time, 'HH24:MI') AS "endTime",
      pe.info,
      pe.color,
      COALESCE((
        SELECT json_agg(
          json_build_object(
            'title', s.title,
            'address', s.address,
            'lat', s.lat,
            'lng', s.lng,
            'visitDate', pes.visit_date::text,
            'visitTime', to_char(pes.visit_time, 'HH24:MI'),
            'info', pes.info
          )
          ORDER BY pes.sort_order, pes.id
        )
        FROM plan_entry_spots pes
        JOIN spots s ON s.id = pes.spot_id
        WHERE pes.plan_entry_id = pe.id AND s.base_category <> 'home'
      ), '[]'::json) AS visits
    FROM plan_entries pe
    WHERE pe.trip_id = $1
    ORDER BY pe.start_date, pe.start_time NULLS LAST, pe.sort_order, pe.id
    `,
    [trip.id],
  )
  return {
    trip: {
      name: trip.name,
      startDate: trip.start_date,
      endDate: trip.end_date,
    },
    entries: entries.rows,
  }
}
