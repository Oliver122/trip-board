import type { Trip } from '@tripboard/shared'
import type { Pool } from 'pg'
import { activity } from '../activity/record.js'
import { withTransaction } from '../db/transaction.js'
import { datedVisits, putShiftedVisits } from '../plan/shift-visits.js'
import { requireTripRole } from './roles.js'
import { disagree, getTrip, type TripFailure } from './store.js'

/** Moves the trip, its entries, dated visits and home stays by whole days (R-81-01). */
export async function shiftTrip(
  pool: Pool,
  userId: string,
  tripId: string,
  days: number,
  expectedUpdatedAt: string | null,
): Promise<{ ok: true; trip: Trip } | TripFailure> {
  return withTransaction(pool, async (tx) => {
    const access = await requireTripRole(tx, tripId, userId, 'planner')
    if (!access.ok) return access
    // Two shifts at once: the second waits here and then sees the new stamp.
    // NO KEY, so a plan write that holds its entry can still record its event.
    await tx.query('SELECT id FROM trips WHERE id = $1 FOR NO KEY UPDATE', [
      tripId,
    ])
    const disagreed = await disagree(tx, tripId, userId, expectedUpdatedAt)
    if (disagreed) return disagreed
    // Plan writes lock their entry first, so no visit changes from here on.
    await tx.query(
      'SELECT id FROM plan_entries WHERE trip_id = $1 ORDER BY id FOR UPDATE',
      [tripId],
    )
    const visits = await datedVisits(tx, { tripId })
    await tx.query(
      `
      UPDATE plan_entries
      SET start_date = start_date + $2::int, end_date = end_date + $2::int
      WHERE trip_id = $1
      `,
      [tripId, days],
    )
    await putShiftedVisits(tx, visits, days)
    await tx.query(
      `
      UPDATE spots
      SET stay_from = stay_from + $2::int, stay_to = stay_to + $2::int
      WHERE trip_id = $1 AND num_nonnulls(stay_from, stay_to) > 0
      `,
      [tripId, days],
    )
    await tx.query(
      `
      UPDATE trips
      SET start_date = start_date + $2::int,
          end_date = end_date + $2::int,
          updated_at = now()
      WHERE id = $1
      `,
      [tripId, days],
    )
    const trip = await getTrip(tx, tripId, userId)
    if (!trip) return { ok: false, status: 404 }
    await activity.record(tx, {
      actor: userId,
      trip: tripId,
      action: 'trip.shift',
      entityId: tripId,
      metadata: { trip: trip.name, days },
    })
    return { ok: true, trip }
  })
}
