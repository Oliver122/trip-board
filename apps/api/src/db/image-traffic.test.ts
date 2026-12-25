import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { migrationsDir } from './paths.js'
import { createTestDatabase, type TestDatabase } from './test-db.js'

const hasDb = Boolean(process.env.DATABASE_URL)
const migration = '0010_image_traffic.sql'

describe.skipIf(!hasDb)('photo traffic migration', () => {
  let db: TestDatabase

  beforeAll(async () => {
    db = await createTestDatabase({ migrate: false })
    const earlier = readdirSync(migrationsDir)
      .filter((file) => file.endsWith('.sql') && file < migration)
      .sort()
    for (const file of earlier) {
      await db.pool.query(readFileSync(join(migrationsDir, file), 'utf8'))
    }
  }, 60_000)

  afterAll(async () => {
    await db?.drop()
  })

  it('T-59-06 gives old ops_counters rows 0 and refuses negative values', async () => {
    await db.pool.query(
      `INSERT INTO ops_counters (day, http_5xx) VALUES ('2026-01-01', 3)`,
    )
    await db.pool.query(readFileSync(join(migrationsDir, migration), 'utf8'))
    const old = await db.pool.query(
      'SELECT http_5xx, image_reads, image_bytes_served FROM ops_counters',
    )
    expect(old.rows).toEqual([
      { http_5xx: 3, image_reads: '0', image_bytes_served: '0' },
    ])
    for (const column of ['image_reads', 'image_bytes_served']) {
      await expect(
        db.pool.query(
          `INSERT INTO ops_counters (day, ${column}) VALUES ('2026-01-02', -1)`,
        ),
      ).rejects.toMatchObject({ code: '23514' })
    }
  })
})
