import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { migrationsDir } from './paths.js'
import { createTestDatabase, type TestDatabase } from './test-db.js'

const hasDb = Boolean(process.env.DATABASE_URL)

const user = '00000000-0000-0000-0000-000000000671'
const overridden = '00000000-0000-0000-0000-000000000672'
const trip = '10000000-0000-0000-0000-000000000671'
const spot = '20000000-0000-0000-0000-000000000671'

const migration = '0014_original_photos.sql'
const read = (file: string) =>
  readFileSync(join(migrationsDir, file), 'utf8') as string

/** A database as it was before step 67. */
async function oldDatabase(): Promise<TestDatabase> {
  const db = await createTestDatabase({ migrate: false })
  const before = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql') && file < migration)
    .sort()
  for (const file of before) await db.pool.query(read(file))
  return db
}

describe.skipIf(!hasDb)('T-67-02 migration 0014 original photos', () => {
  let db: TestDatabase

  beforeAll(async () => {
    db = await oldDatabase()
    await db.pool.query(
      `INSERT INTO users (id, discord_id, username, max_bytes, max_file_bytes) VALUES
         ($1, '100000000000006701', 'plain', NULL, NULL),
         ($2, '100000000000006702', 'override', 209715200, 10485760)`,
      [user, overridden],
    )
    const client = await db.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `INSERT INTO trips (id, name, created_by, bbox_min_lng, bbox_min_lat, bbox_max_lng, bbox_max_lat)
         VALUES ($1, 'T', $2, 0, 0, 1, 1)`,
        [trip, user],
      )
      await client.query(
        `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, 'owner')`,
        [trip, user],
      )
      await client.query('COMMIT')
    } finally {
      client.release()
    }
    await db.pool.query(
      `INSERT INTO spots (id, trip_id, title, lat, lng, base_category)
       VALUES ($1, $2, 'S', 1, 1, 'home')`,
      [spot, trip],
    )
    await db.pool.query(
      `INSERT INTO images (trip_id, spot_id, storage_key, bytes, width, height, source_url, credit, license, lat, lng) VALUES
         ($1, $2, 'source',   10, 1, 1, 'https://x.test/a.jpg', NULL, NULL, NULL, NULL),
         ($1, $2, 'credit',   10, 1, 1, NULL, 'Someone', NULL, NULL, NULL),
         ($1, $2, 'license',  10, 1, 1, NULL, NULL, 'CC0', NULL, NULL),
         ($1, $2, 'own',      10, 1, 1, NULL, NULL, NULL, NULL, NULL),
         ($1, NULL, 'free',   10, 1, 1, NULL, NULL, NULL, NULL, NULL),
         ($1, NULL, 'orphan', 10, 1, 1, 'https://x.test/b.jpg', 'Someone', 'CC0', 1, 1)`,
      [trip, spot],
    )
    await db.pool.query(read(migration))
  }, 60_000)

  afterAll(async () => {
    await db?.pool.end()
    await db?.drop()
  })

  it('T-67-02 marks web photos, except one without a spot, and loses no row', async () => {
    const rows = await db.pool.query(
      `SELECT storage_key, from_web, total_bytes::int AS total,
         num_nulls(original_key, original_bytes, original_mime, zoom_key, zoom_bytes, full_width, full_height) AS nulls
       FROM images ORDER BY storage_key`,
    )
    expect(rows.rows.map((row) => [row.storage_key, row.from_web])).toEqual([
      ['credit', true],
      ['free', false],
      ['license', true],
      ['orphan', false],
      ['own', false],
      ['source', true],
    ])
    expect(rows.rows.every((row) => row.total === 10 && row.nulls === 7)).toBe(
      true,
    )
  })

  it('T-67-02 turns compressing on for existing users', async () => {
    const rows = await db.pool.query('SELECT compress_photos FROM users')
    expect(rows.rows).toEqual([
      { compress_photos: true },
      { compress_photos: true },
    ])
  })

  it('T-67-02 rejects half-set groups and files on a web photo', async () => {
    const set = (sql: string, key: string) =>
      db.pool.query(`UPDATE images SET ${sql} WHERE storage_key = '${key}'`)
    await expect(set("original_key = 'k'", 'own')).rejects.toMatchObject({
      constraint: 'images_original_check',
    })
    await expect(
      set("original_key = 'k', original_bytes = 1", 'own'),
    ).rejects.toMatchObject({ constraint: 'images_original_check' })
    await expect(
      set("zoom_key = 'z', zoom_bytes = 1", 'own'),
    ).rejects.toMatchObject({ constraint: 'images_zoom_check' })
    await expect(set('full_width = 1', 'own')).rejects.toMatchObject({
      constraint: 'images_zoom_check',
    })
    await expect(
      set(
        "original_key = 'k', original_bytes = 1, original_mime = 'image/jpeg'",
        'source',
      ),
    ).rejects.toMatchObject({ constraint: 'images_from_web_files_check' })
    await expect(
      set(
        "zoom_key = 'z', zoom_bytes = 1, full_width = 1, full_height = 1",
        'source',
      ),
    ).rejects.toMatchObject({ constraint: 'images_from_web_files_check' })
  })

  it('T-67-02 raises the old default limits and keeps a user override', async () => {
    const settings = await db.pool.query(
      `SELECT default_max_bytes::float8 AS bytes, default_max_file_bytes::float8 AS file
       FROM app_settings`,
    )
    expect(settings.rows[0]).toEqual({
      bytes: 2 * 1024 ** 3,
      file: 25 * 1024 ** 2,
    })
    const quota = await db.pool.query(
      `SELECT max_bytes::float8 AS bytes, max_file_bytes::float8 AS file
       FROM user_quota_usage WHERE user_id = $1`,
      [overridden],
    )
    expect(quota.rows[0]).toEqual({ bytes: 209715200, file: 10485760 })
  })

  it('T-67-02 keeps a default an admin changed', async () => {
    const changed = await oldDatabase()
    try {
      await changed.pool.query(
        'UPDATE app_settings SET default_max_bytes = 1000000, default_max_file_bytes = 5242880',
      )
      await changed.pool.query(read(migration))
      const settings = await changed.pool.query(
        `SELECT default_max_bytes::float8 AS bytes, default_max_file_bytes::float8 AS file
         FROM app_settings`,
      )
      expect(settings.rows[0]).toEqual({ bytes: 1000000, file: 5242880 })
    } finally {
      await changed.pool.end()
      await changed.drop()
    }
  }, 60_000)
})
