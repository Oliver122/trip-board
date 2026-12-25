import type { PoolClient } from 'pg'

type DatedVisit = { id: string; visit_date: string; visit_time: string | null }

/**
 * The dated visits of one entry or a whole trip. Read them before the entries
 * move: a trigger clears every visit that an entry's new range leaves out.
 */
export async function datedVisits(
  tx: PoolClient,
  of: { entryId: string } | { tripId: string },
): Promise<DatedVisit[]> {
  const [column, id] =
    'entryId' in of ? ['plan_entry_id', of.entryId] : ['trip_id', of.tripId]
  const result = await tx.query<DatedVisit>(
    `
    SELECT id, visit_date::text AS visit_date, visit_time::text AS visit_time
    FROM plan_entry_spots
    WHERE ${column} = $1 AND visit_date IS NOT NULL
    `,
    [id],
  )
  return result.rows
}

/**
 * Writes the visits back `days` later with their times, after the entries
 * moved. A visit outside its entry's range is cleared; returns how many were.
 */
export async function putShiftedVisits(
  tx: PoolClient,
  visits: DatedVisit[],
  days: number,
): Promise<number> {
  if (visits.length === 0) return 0
  const result = await tx.query<{ cleared: boolean }>(
    `
    UPDATE plan_entry_spots AS pes
    SET visit_date = CASE WHEN moved.fits THEN moved.visit_date END,
        visit_time = CASE WHEN moved.fits THEN moved.visit_time END
    FROM (
      SELECT
        v.id,
        v.visit_date + $4::int AS visit_date,
        v.visit_time,
        v.visit_date + $4::int
          BETWEEN pe.start_date AND COALESCE(pe.end_date, pe.start_date) AS fits
      FROM unnest($1::uuid[], $2::date[], $3::time[])
        AS v(id, visit_date, visit_time)
      JOIN plan_entry_spots link ON link.id = v.id
      JOIN plan_entries pe ON pe.id = link.plan_entry_id
    ) AS moved
    WHERE pes.id = moved.id
    RETURNING NOT moved.fits AS cleared
    `,
    [
      visits.map((visit) => visit.id),
      visits.map((visit) => visit.visit_date),
      visits.map((visit) => visit.visit_time),
      days,
    ],
  )
  return result.rows.filter((row) => row.cleared).length
}
