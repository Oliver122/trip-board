import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const tripId = '10000000-0000-0000-0000-000000000592'

describe.skipIf(!process.env.DATABASE_URL)('admin storage traffic', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let cookie: string

  beforeAll(async () => {
    db = await createTestDatabase()
    const config = loadConfig({
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      WEB_ORIGIN,
      DISCORD_CLIENT_ID: 'client-123',
      DISCORD_CLIENT_SECRET: 'secret-456',
      AUTH_SECRET: 'test-auth-secret-value',
    })
    // The real clock: the seeded days below are relative to the database's today.
    app = await buildApp(db.pool, { config })
    const login = await app.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
      payload: { discordId: '100000000000000592' },
    })
    const raw = login.headers['set-cookie']
    cookie = String(Array.isArray(raw) ? raw[0] : raw).split(';')[0] ?? ''
    await db.pool.query(`UPDATE users SET app_role = 'admin'`)
  }, 60_000)

  afterAll(async () => {
    await app?.close()
    await db?.drop()
  })

  async function storage() {
    const response = await app.inject({
      method: 'GET',
      url: '/admin/storage',
      headers: { cookie },
    })
    expect(response.statusCode).toBe(200)
    return response.json()
  }

  it('T-59-07 sums the last 30 days of served bytes and gives their ratio to the stored bytes', async () => {
    // Today, the oldest day still counted, and one day too old.
    await db.pool.query(`
      INSERT INTO ops_counters (day, image_reads, image_bytes_served)
      SELECT (now() AT TIME ZONE 'UTC')::date - offs, 1, bytes
      FROM (VALUES (0, 3000), (29, 1300), (30, 999999)) AS v(offs, bytes)
      -- The API start already made today's row.
      ON CONFLICT (day) DO UPDATE SET
        image_reads = EXCLUDED.image_reads,
        image_bytes_served = EXCLUDED.image_bytes_served
    `)
    expect(await storage()).toMatchObject({
      served30d: 4300,
      servedRatio: null,
    })

    const client = await db.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `
        INSERT INTO trips (id, name, timezone, bbox_min_lng, bbox_min_lat, bbox_max_lng, bbox_max_lat, created_by)
        SELECT $1, 'Traffic', 'UTC', 0, 0, 1, 1, id FROM users
        `,
        [tripId],
      )
      await client.query(
        `INSERT INTO trip_members (trip_id, user_id, role) SELECT $1, id, 'owner' FROM users`,
        [tripId],
      )
      await client.query('COMMIT')
    } finally {
      client.release()
    }
    await db.pool.query(
      `
      INSERT INTO images (trip_id, storage_key, bytes, width, height)
      VALUES ($1, 'ratio.webp', 1000, 8, 8)
      `,
      [tripId],
    )
    expect(await storage()).toMatchObject({
      blobBytes: 1000,
      served30d: 4300,
      servedRatio: 4.3,
    })
  })
})
