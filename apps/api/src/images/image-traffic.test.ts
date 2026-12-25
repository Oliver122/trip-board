import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig, type AppConfig } from '../config.js'
import { testBucket } from './test-bucket.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import { signImagePath } from './sign.js'
import type { ObjectStorage } from './storage.js'
import { createTestStorage } from './test-storage.js'

const now = new Date('2026-06-15T12:00:00.000Z')
const tripId = '10000000-0000-0000-0000-000000000591'
const userId = '00000000-0000-0000-0000-000000000591'
const unknownId = '30000000-0000-0000-0000-000000000599'
const photos = [
  { id: '30000000-0000-0000-0000-000000000591', key: 'a.webp', bytes: 1234 },
  { id: '30000000-0000-0000-0000-000000000592', key: 'b.webp', bytes: 4321 },
] as const

describe.skipIf(!process.env.DATABASE_URL)('photo traffic', () => {
  let db: TestDatabase
  let config: AppConfig
  let storage: ObjectStorage

  beforeAll(async () => {
    db = await createTestDatabase()
    config = loadConfig({
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      WEB_ORIGIN: 'http://127.0.0.1:5180',
      S3_BUCKET: testBucket('tripboard-test'),
      AUTH_SECRET: 'test-auth-secret-value',
    })
    storage = createTestStorage(config, import.meta.url)
    const client = await db.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `INSERT INTO users (id, discord_id, username) VALUES ($1, '100000000000000591', 'traffic')`,
        [userId],
      )
      await client.query(
        `
        INSERT INTO trips (id, name, timezone, bbox_min_lng, bbox_min_lat, bbox_max_lng, bbox_max_lat, created_by)
        VALUES ($1, 'Traffic', 'UTC', 0, 0, 1, 1, $2)
        `,
        [tripId, userId],
      )
      await client.query(
        `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, 'owner')`,
        [tripId, userId],
      )
      await client.query('COMMIT')
    } finally {
      client.release()
    }
    for (const photo of photos) {
      await storage.put(photo.key, Buffer.alloc(photo.bytes, 1))
      await db.pool.query(
        `
        INSERT INTO images (id, trip_id, uploaded_by, storage_key, bytes, width, height)
        VALUES ($1, $2, $3, $4, $5, 8, 8)
        `,
        [photo.id, tripId, userId, photo.key, photo.bytes],
      )
    }
  }, 60_000)

  afterAll(async () => {
    await Promise.all(photos.map((photo) => storage.delete(photo.key)))
    await db.pool.end()
    await db.drop()
  })

  it('T-59-05 counts sent photos and their bytes, and nothing for 400, 403 or 404', async () => {
    const app = await buildApp(db.pool, { config, now: () => now, storage })
    const url = (id: string) => signImagePath(id, config.AUTH_SECRET, now)
    for (const photo of photos) {
      const sent = await app.inject(url(photo.id))
      expect(sent.statusCode).toBe(200)
      expect(sent.rawPayload.length).toBe(photo.bytes)
    }
    const forged = url(photos[0].id).replace(/sig=.*/, 'sig=forged')
    expect((await app.inject(forged)).statusCode).toBe(403)
    expect((await app.inject(url(unknownId))).statusCode).toBe(404)
    expect((await app.inject(`/images/${photos[0].id}/file`)).statusCode).toBe(
      400,
    )
    // Closing flushes the pending counts (C-OPS-56).
    await app.close()

    const rows = await db.pool.query<{
      day: string
      image_reads: string
      image_bytes_served: string
    }>(
      'SELECT day::text AS day, image_reads, image_bytes_served FROM ops_counters',
    )
    expect(rows.rows).toEqual([
      { day: '2026-06-15', image_reads: '2', image_bytes_served: '5555' },
    ])
  })
})
