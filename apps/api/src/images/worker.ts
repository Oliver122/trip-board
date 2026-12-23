import type { Pool } from 'pg'
import type { ObjectStorage } from './storage.js'

const minuteMs = 60_000
const maxWaitMinutes = 6 * 60
const batchSize = 50

/** 1, 2, 4, 8 minutes and so on, at most 6 hours (R-78-03). */
function retryWaitMs(failures: number): number {
  return Math.min(2 ** (failures - 1), maxWaitMinutes) * minuteMs
}

/**
 * Deletes every queued blob that is due, in order of its next try (R-78-04). A
 * failure stays in the queue and waits longer each time, without an end.
 */
export async function drainBlobDeletions(
  pool: Pool,
  storage: ObjectStorage,
  now: Date,
): Promise<number> {
  let removed = 0
  // Ends: each row of a batch is deleted or moved past `now`.
  for (;;) {
    const due = await pool.query<{
      id: string
      storage_key: string
      attempts: number
    }>(
      `
      SELECT id, storage_key, attempts
      FROM blob_deletions
      WHERE next_try_at <= $1
      ORDER BY next_try_at, id
      LIMIT $2
      `,
      [now, batchSize],
    )
    for (const row of due.rows) {
      try {
        await storage.delete(row.storage_key)
        await pool.query('DELETE FROM blob_deletions WHERE id = $1', [row.id])
        removed += 1
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const failures = row.attempts + 1
        await pool.query(
          `
          UPDATE blob_deletions
          SET attempts = $2, last_error = $3, next_try_at = $4
          WHERE id = $1
          `,
          [
            row.id,
            failures,
            message,
            new Date(now.getTime() + retryWaitMs(failures)),
          ],
        )
      }
    }
    if (due.rows.length < batchSize) return removed
  }
}

/** The files that still wait for deletion and when the oldest was queued (R-78-05). */
export async function readWaitingDeletions(
  pool: Pool,
): Promise<{ count: number; oldestAt: Date | null }> {
  const result = await pool.query<{ count: number; oldest_at: Date | null }>(
    `
    SELECT count(*)::int AS count, min(enqueued_at) AS oldest_at
    FROM blob_deletions
    `,
  )
  const row = result.rows[0]
  return { count: row?.count ?? 0, oldestAt: row?.oldest_at ?? null }
}
