import type { Pool, PoolClient } from 'pg'

/** R-87-03: records the files of an upload before the first one is sent. */
export async function recordUpload(
  pool: Pool,
  keys: string[],
  now: Date,
): Promise<void> {
  await pool.query(
    'INSERT INTO image_uploads (storage_key, started_at) SELECT unnest($1::text[]), $2',
    [keys, now],
  )
}

/** Ends the record of these files; answers how many were still recorded. */
export async function endUpload(
  db: Pool | PoolClient,
  keys: string[],
): Promise<number> {
  const result = await db.query(
    'DELETE FROM image_uploads WHERE storage_key = ANY($1::text[])',
    [keys],
  )
  return result.rowCount ?? 0
}

/** Those of the keys that are still recorded as uploads in progress. */
export async function openUploads(
  pool: Pool,
  keys: string[],
): Promise<string[]> {
  const result = await pool.query<{ storage_key: string }>(
    'SELECT storage_key FROM image_uploads WHERE storage_key = ANY($1::text[])',
    [keys],
  )
  return result.rows.map((row) => row.storage_key)
}

/**
 * R-87-04: hands files of uploads that started over an hour ago to the deletion
 * queue. One statement, so a key is never in neither table; a photo that is
 * being saved holds its rows, and they are gone once it is saved.
 */
export async function queueStaleUploads(
  pool: Pool,
  now: Date,
): Promise<number> {
  const result = await pool.query(
    `
    WITH stale AS (
      DELETE FROM image_uploads
      WHERE started_at < $1::timestamptz - interval '1 hour'
      RETURNING storage_key
    )
    INSERT INTO blob_deletions (storage_key, enqueued_at, next_try_at)
    SELECT storage_key, $1, $1 FROM stale
    `,
    [now],
  )
  return result.rowCount ?? 0
}
