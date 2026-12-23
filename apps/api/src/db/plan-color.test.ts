import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedDatabase } from './seed.js'
import { createTestDatabase, type TestDatabase } from './test-db.js'

const hasDb = Boolean(process.env.DATABASE_URL)

const tripId = '10000000-0000-0000-0000-000000000001'

describe.skipIf(!hasDb)('plan entry colour', () => {
  let db: TestDatabase

  beforeAll(async () => {
    db = await createTestDatabase()
    await seedDatabase(db.pool)
  }, 60_000)

  afterAll(async () => {
    await db?.pool.end()
    await db?.drop()
  })

  async function insert(title: string, color: number): Promise<void> {
    await db.pool.query(
      `INSERT INTO plan_entries (trip_id, type, title, start_date, color)
       VALUES ($1, 'single', $2, '2026-04-20', $3)`,
      [tripId, title, color],
    )
  }

  // T-64-07
  it('T-64-07 leaves existing entries without a colour and bounds it to 1..8', async () => {
    const existing = await db.pool.query<{ n: number; coloured: number }>(
      `SELECT count(*)::int AS n, count(color)::int AS coloured FROM plan_entries`,
    )
    expect(existing.rows[0]?.n).toBeGreaterThan(0)
    expect(existing.rows[0]?.coloured).toBe(0)

    await insert('one', 1)
    await insert('eight', 8)
    await expect(insert('zero', 0)).rejects.toMatchObject({
      constraint: 'plan_entries_color_check',
    })
    await expect(insert('nine', 9)).rejects.toMatchObject({
      constraint: 'plan_entries_color_check',
    })
  })
})
