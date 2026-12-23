import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import { housekeepingJobs } from '../housekeeping/jobs.js'
import type { ObjectStorage } from './storage.js'
import { testBucket } from './test-bucket.js'
import { createTestStorage } from './test-storage.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const start = new Date('2026-06-01T00:00:00.000Z')
const minutes = (n: number) => new Date(start.getTime() + n * 60_000)

/** A door the storage waits at; `arrived` resolves at the n-th file. */
function gate(n: number) {
  let open!: () => void
  let full!: () => void
  const opened = new Promise<void>((resolve) => (open = resolve))
  const arrived = new Promise<void>((resolve) => (full = resolve))
  let waiting = 0
  return {
    open,
    arrived,
    async pass() {
      waiting += 1
      if (waiting === n) full()
      await opened
    },
  }
}

describe.skipIf(!process.env.DATABASE_URL)('uploads in progress', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let storage: ObjectStorage
  let now = start
  let photo: Buffer
  // What happens after a file reached the storage, and before one is removed.
  let afterPut: () => Promise<void> = async () => {}
  let beforeDelete: () => Promise<void> = async () => {}
  let beforeInsert: () => Promise<void> = async () => {}

  beforeAll(async () => {
    db = await createTestDatabase()
    const config = loadConfig({
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      WEB_ORIGIN,
      S3_BUCKET: testBucket('tripboard-test'),
    })
    storage = createTestStorage(config, import.meta.url)
    photo = await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#0c508c' },
    })
      .jpeg()
      .toBuffer()
    app = await buildApp(db.pool, {
      config,
      now: () => now,
      storage: {
        ...storage,
        async put(key, body, type) {
          await storage.put(key, body, type)
          await afterPut()
        },
        async delete(key) {
          await beforeDelete()
          await storage.delete(key)
        },
      },
      beforeImageInsert: () => beforeInsert(),
      webFetch: {
        resolveHost: async () => ['127.0.0.1'],
        allowAddress: () => true,
        allowPort: () => true,
        intercept: () => ({ status: 200, body: photo }),
      },
      commonsFetch: async () => {
        const base = 'https://upload.wikimedia.org/wikipedia/commons'
        const imageinfo = {
          thumburl: `${base}/thumb/a/ab/T.jpg/2048px-T.jpg`,
          url: `${base}/a/ab/T.jpg`,
          width: 3000,
          height: 2000,
          mime: 'image/jpeg',
          descriptionurl: 'https://commons.wikimedia.org/wiki/File:T.jpg',
          extmetadata: {
            Artist: { value: 'Someone' },
            LicenseShortName: { value: 'CC BY 4.0' },
          },
        }
        const pages = [{ title: 'File:T.jpg', imageinfo: [imageinfo] }]
        return new Response(JSON.stringify({ query: { pages } }), {
          headers: { 'content-type': 'application/json' },
        })
      },
    })
  }, 60_000)

  afterAll(async () => {
    await app?.close()
    await clearBlobs().catch(() => undefined)
    await db?.pool.end()
    await db?.drop()
  })

  beforeEach(async () => {
    now = start
    afterPut = beforeDelete = beforeInsert = async () => {}
    await db.pool.query(`
      DELETE FROM images;
      DELETE FROM spots;
      DELETE FROM trips;
      DELETE FROM activity_events;
      DELETE FROM blob_deletions;
      DELETE FROM image_uploads;
      DELETE FROM sessions;
      DELETE FROM users;
    `)
    await clearBlobs()
  })

  it('T-87-01 lets the uploader comment and load pages while the storage is slow', async () => {
    const { cookie, userId, tripId, spotId } = await scene()
    const door = gate(1)
    afterPut = door.pass
    const uploading = upload(cookie, spotId)
    await door.arrived
    expect(db.pool.totalCount - db.pool.idleCount).toBe(0)
    expect(await records()).toHaveLength(1)

    // Every request now also has to update last_seen_at on the user row.
    await db.pool.query('UPDATE users SET last_seen_at = $2 WHERE id = $1', [
      userId,
      minutes(-60),
    ])
    const comment = await send(cookie, `/spots/${spotId}/comments`, {
      body: 'While it uploads',
    })
    expect(comment.statusCode, comment.body).toBe(201)
    const page = await app.inject({
      url: `/trips/${tripId}`,
      headers: { cookie },
    })
    expect(page.statusCode).toBe(200)
    expect(await count('images')).toBe(0)

    door.open()
    expect((await uploading).statusCode).toBe(201)
    expect(await count('images')).toBe(1)
    expect(await records()).toEqual([])
  })

  it('T-87-02 gives the last free slot to one of two parallel uploads', async () => {
    const { cookie, userId, spotId } = await scene()
    await db.pool.query('UPDATE users SET max_images = 1 WHERE id = $1', [
      userId,
    ])
    // Both have passed the first check when the storage answers.
    const door = gate(2)
    afterPut = door.pass
    const both = [upload(cookie, spotId), upload(cookie, spotId)]
    await door.arrived
    door.open()
    const [won, lost] = (await Promise.all(both)).sort(
      (a, b) => a.statusCode - b.statusCode,
    )
    expect(won!.statusCode).toBe(201)
    expect(lost!.statusCode).toBe(413)
    expect(lost!.json()).toMatchObject({
      error: 'quota_exceeded',
      usedImages: 1,
      maxImages: 1,
      usedBytes: won!.json().bytes,
    })
    await expectOnePhoto()
    expect(await records()).toEqual([])
  })

  it('T-87-02 adds the same Commons photo once when it is added twice at the same time', async () => {
    const { cookie, spotId } = await scene()
    const door = gate(2)
    afterPut = door.pass
    const both = [1, 2].map(() =>
      send(cookie, `/spots/${spotId}/images/from-commons`, {
        fileTitle: 'File:T.jpg',
      }),
    )
    await door.arrived
    door.open()
    const [won, lost] = (await Promise.all(both)).sort(
      (a, b) => a.statusCode - b.statusCode,
    )
    expect(won!.statusCode, won!.body).toBe(201)
    expect(lost!.statusCode).toBe(409)
    expect(lost!.json()).toEqual({ error: 'already_added' })
    await expectOnePhoto()
  })

  it('T-87-03 deletes the file of an interrupted upload after an hour, never a finished one', async () => {
    const { cookie, spotId } = await scene()
    expect((await upload(cookie, spotId)).statusCode).toBe(201)
    const finished = await storage.list()
    expect(finished).toHaveLength(1)

    // This upload stops once its file is stored.
    const door = gate(1)
    afterPut = door.pass
    const stopped = upload(cookie, spotId)
    await door.arrived
    const [record] = await records()
    expect(await storage.list()).toContain(record)

    now = minutes(59)
    await runBlobJob()
    expect(await records()).toEqual([record])
    expect(await storage.list()).toHaveLength(2)

    now = minutes(61)
    await runBlobJob()
    expect(await records()).toEqual([])
    expect(await storage.list()).toEqual(finished)
    expect(await count('blob_deletions')).toBe(0)

    // Had it only been slow, it may not save a photo without its file.
    door.open()
    expect((await stopped).statusCode).toBe(500)
    await expectOnePhoto()
  })

  it('T-87-03 deletes later what a failed upload could not remove', async () => {
    const { cookie, spotId } = await scene()
    // The database write and the clean-up fail.
    beforeInsert = async () => {
      throw new Error('insert failed')
    }
    beforeDelete = async () => {
      throw new Error('storage down')
    }
    expect((await upload(cookie, spotId)).statusCode).toBe(500)
    expect(await records()).toEqual(await storage.list())
    expect(await records()).toHaveLength(1)

    // The transfer is reported as failed, so the file may still arrive.
    beforeInsert = beforeDelete = async () => {}
    afterPut = async () => {
      throw new Error('timeout')
    }
    expect((await upload(cookie, spotId)).statusCode).toBe(500)
    expect(await storage.list()).toHaveLength(1)
    expect(await records()).toHaveLength(2)

    now = minutes(61)
    await runBlobJob()
    expect(await records()).toEqual([])
    expect(await storage.list()).toEqual([])
    expect(await count('images')).toBe(0)
  })

  // Helpers ------------------------------------------------------------------

  async function scene() {
    const login = await app.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
      payload: { discordId: '100000000000008701' },
    })
    expect(login.statusCode).toBe(200)
    const raw = login.headers['set-cookie']
    const cookie = ((Array.isArray(raw) ? raw[0] : raw) ?? '').split(';')[0]!
    const trip = await send(cookie, '/trips', {
      name: 'Honshu',
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 132, minLat: 34, maxLng: 142, maxLat: 41 } },
    })
    expect(trip.statusCode).toBe(201)
    const tripId = trip.json().id as string
    const spot = await send(cookie, `/trips/${tripId}/spots`, {
      title: 'Temple',
      lat: 35.0394,
      lng: 135.7292,
      baseCategory: 'must_go',
    })
    expect(spot.statusCode).toBe(201)
    return {
      cookie,
      userId: login.json().id as string,
      tripId,
      spotId: spot.json().id as string,
    }
  }

  function send(
    cookie: string,
    url: string,
    payload: object,
  ): Promise<LightMyRequestResponse> {
    return app.inject({
      method: 'POST',
      url,
      headers: {
        cookie,
        origin: WEB_ORIGIN,
        'content-type': 'application/json',
      },
      payload,
    })
  }

  function upload(
    cookie: string,
    spotId: string,
  ): Promise<LightMyRequestResponse> {
    const head =
      '--b\r\nContent-Disposition: form-data; name="file"; filename="a"\r\nContent-Type: image/jpeg\r\n\r\n'
    return app.inject({
      method: 'POST',
      url: `/spots/${spotId}/images`,
      headers: {
        cookie,
        origin: WEB_ORIGIN,
        'content-type': 'multipart/form-data; boundary=b',
      },
      payload: Buffer.concat([
        Buffer.from(head),
        photo,
        Buffer.from('\r\n--b--\r\n'),
      ]),
    })
  }

  async function runBlobJob() {
    const jobs = housekeepingJobs({ pool: db.pool, storage, now: () => now })
    await jobs.blobs.task()
  }

  async function records(): Promise<string[]> {
    const result = await db.pool.query<{ storage_key: string }>(
      'SELECT storage_key FROM image_uploads ORDER BY storage_key',
    )
    return result.rows.map((row) => row.storage_key)
  }

  async function count(table: 'images' | 'blob_deletions'): Promise<number> {
    const result = await db.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${table}`,
    )
    return result.rows[0]!.n
  }

  /** One row with its file, one activity event and no other file. */
  async function expectOnePhoto() {
    const rows = await db.pool.query<{ storage_key: string }>(
      'SELECT storage_key FROM images',
    )
    expect(rows.rows.map((row) => row.storage_key)).toEqual(
      await storage.list(),
    )
    expect(rows.rows).toHaveLength(1)
    const events = await db.pool.query(
      `SELECT 1 FROM activity_events WHERE action = 'image.upload'`,
    )
    expect(events.rows).toHaveLength(1)
  }

  async function clearBlobs() {
    const keys = await storage.list()
    await Promise.all(keys.map((key) => storage.delete(key)))
  }
})
