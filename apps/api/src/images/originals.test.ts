import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig, type AppConfig } from '../config.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import { signImagePath } from './sign.js'
import type { ObjectStorage } from './storage.js'
import { testBucket } from './test-bucket.js'
import { createTestStorage } from './test-storage.js'
import { drainBlobDeletions } from './worker.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const MiB = 1024 * 1024
const start = new Date('2026-06-01T00:00:00.000Z')
const point = { lat: 35.0394, lng: 135.7292 }

type Who = { cookie: string; user: { id: string; compressPhotos: boolean } }
type Fields = Record<string, string>
type Route = 'spot' | 'trip'

describe.skipIf(!process.env.DATABASE_URL)('original photos', () => {
  let db: TestDatabase
  let config: AppConfig
  let app: FastifyInstance
  let storage: ObjectStorage
  let now = start
  // Failure switches: the n-th put of an upload, and the database write.
  let failPut = 0
  let puts = 0
  let failInsert = false
  let web: Buffer
  let small: Buffer
  let large: Buffer

  const failingStorage = (inner: ObjectStorage): ObjectStorage => ({
    ...inner,
    async put(key, body, type) {
      puts += 1
      if (puts === failPut) throw new Error('storage down')
      await inner.put(key, body, type)
    },
  })

  const build = () =>
    buildApp(db.pool, {
      config,
      now: () => now,
      storage: failingStorage(storage),
      beforeImageInsert: async () => {
        if (failInsert) throw new Error('insert failed')
      },
      webFetch: {
        resolveHost: async () => ['127.0.0.1'],
        allowAddress: () => true,
        allowPort: () => true,
        intercept: () => ({ status: 200, body: web }),
      },
      commonsFetch: async (input) => {
        const titles = new URL(String(input)).searchParams.get('titles') ?? ''
        const base = 'https://upload.wikimedia.org/wikipedia/commons'
        return new Response(
          JSON.stringify({
            query: {
              pages: titles.split('|').map((title) => ({
                title,
                imageinfo: [
                  {
                    thumburl: `${base}/thumb/a/ab/T.jpg/2048px-T.jpg`,
                    url: `${base}/a/ab/T.jpg`,
                    width: 3000,
                    height: 2000,
                    mime: 'image/jpeg',
                    descriptionurl:
                      'https://commons.wikimedia.org/wiki/File:T.jpg',
                    extmetadata: {
                      Artist: { value: 'Someone' },
                      LicenseShortName: { value: 'CC BY 4.0' },
                    },
                  },
                ],
              })),
            },
          }),
          { headers: { 'content-type': 'application/json' } },
        )
      },
    })

  beforeAll(async () => {
    db = await createTestDatabase()
    config = loadConfig({
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      WEB_ORIGIN,
      S3_BUCKET: testBucket('tripboard-test'),
      AUTH_SECRET: 'test-auth-secret-value',
    })
    storage = createTestStorage(config, import.meta.url)
    small = await plain(1600, 1200).jpeg().toBuffer()
    large = await plain(2400, 1600).jpeg().toBuffer()
    web = await plain(3000, 2000).jpeg().toBuffer()
    app = await build()
  }, 60_000)

  afterAll(async () => {
    await app?.close()
    await clearBlobs().catch(() => undefined)
    await db?.pool.end()
    await db?.drop()
  })

  beforeEach(async () => {
    now = start
    failPut = 0
    puts = 0
    failInsert = false
    await db.pool.query(`
      DELETE FROM images;
      DELETE FROM spots;
      DELETE FROM trips;
      DELETE FROM activity_events;
      DELETE FROM blob_deletions;
      DELETE FROM commons_cache;
      DELETE FROM sessions;
      DELETE FROM users;
    `)
    await clearBlobs()
  })

  it.each<[Route]>([['spot'], ['trip']])(
    'T-67-01 keeps the original and an upright zoom file without GPS (%s route)',
    async (route) => {
      const { owner, tripId, spotId } = await scene()
      // Stored 6000 x 4000 with a red left half; orientation 6 turns it
      // clockwise, so upright the top half is red.
      const red = await plain(3000, 4000, { r: 255, g: 0, b: 0 })
        .png()
        .toBuffer()
      const file = await plain(6000, 4000, { r: 0, g: 0, b: 255 })
        .composite([{ input: red, left: 0, top: 0 }])
        .withMetadata({ orientation: 6 })
        .withExifMerge({
          IFD3: {
            GPSLatitudeRef: 'N',
            GPSLatitude: '35/1 40/1 0/1',
            GPSLongitudeRef: 'E',
            GPSLongitude: '139/1 46/1 0/1',
          },
        })
        .jpeg()
        .toBuffer()
      expect((await sharp(file).metadata()).orientation).toBe(6)
      expect((await sharp(file).metadata()).exif).toBeDefined()

      const created = await upload(
        owner,
        route === 'spot' ? { spotId } : { tripId },
        file,
        { compress: 'false' },
      )
      expect(created.statusCode, created.body).toBe(201)
      const stored = await row(created.json().id)

      expect((await storage.get(stored.original_key!)).equals(file)).toBe(true)
      expect(stored.original_mime).toBe('image/jpeg')
      expect(stored.original_bytes).toBe(file.length)

      const zoom = await storage.get(stored.zoom_key!)
      const meta = await sharp(zoom).metadata()
      expect(meta.format).toBe('jpeg')
      expect(meta.autoOrient).toEqual({ width: 4000, height: 6000 })
      // An orientation tag is all its EXIF holds: no GPS, nothing else.
      expect(meta.orientation).toBe(6)
      expect(meta.exif).toHaveLength(32)
      const upright = await sharp(zoom).rotate().png().toBuffer()
      expect(await pixel(upright, 2000, 500)).toEqual([254, 0, 0])
      expect(await pixel(upright, 2000, 5500)).toEqual([0, 0, 254])
      expect(stored).toMatchObject({
        full_width: 4000,
        full_height: 6000,
        zoom_bytes: zoom.length,
      })

      const webp = await sharp(await storage.get(stored.storage_key)).metadata()
      expect(webp.format).toBe('webp')
      expect(Math.max(webp.width, webp.height)).toBe(2048)
      expect(webp.exif).toBeUndefined()
    },
  )

  it('T-67-01 makes a JPEG zoom file from a HEIC', async () => {
    const { owner, spotId } = await scene()
    // sharp can only write AV1 into HEIF; the brand makes it sniff as HEIC.
    const heic = await plain(2400, 1600).heif({ compression: 'av1' }).toBuffer()
    heic.write('mif1', 8, 'ascii')

    const created = await upload(owner, { spotId }, heic, { compress: 'false' })
    expect(created.statusCode, created.body).toBe(201)
    const stored = await row(created.json().id)
    expect(stored.original_mime).toBe('image/heic')
    expect(stored.original_key).toMatch(/-original\.heic$/)
    expect((await storage.get(stored.original_key!)).equals(heic)).toBe(true)
    const meta = await sharp(await storage.get(stored.zoom_key!)).metadata()
    expect(meta).toMatchObject({ format: 'jpeg', width: 2400, height: 1600 })
  })

  it('T-67-01 puts a transparent PNG on white and gives a small photo no zoom file', async () => {
    const { owner, spotId } = await scene()
    const clear = await sharp({
      create: {
        width: 2400,
        height: 1600,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toBuffer()
    const transparent = await upload(owner, { spotId }, clear, {
      compress: 'false',
    })
    expect(transparent.statusCode, transparent.body).toBe(201)
    const zoom = await storage.get((await row(transparent.json().id)).zoom_key!)
    expect(await pixel(zoom, 10, 10)).toEqual([255, 255, 255])

    const little = await upload(owner, { spotId }, small, { compress: 'false' })
    const stored = await row(little.json().id)
    expect(stored.original_key).not.toBeNull()
    expect(stored).toMatchObject({
      zoom_key: null,
      zoom_bytes: null,
      full_width: null,
      full_height: null,
    })
    expect(little.json()).toMatchObject({
      zoom: null,
      original: { bytes: small.length },
    })
  })

  it.each([
    ['the second file', 2, false],
    ['the third file', 3, false],
    ['the database write', 0, true],
  ])(
    'T-67-03 leaves no row and no file when %s fails',
    async (_name, put, insert) => {
      const { owner, tripId, spotId } = await scene()
      for (const target of [{ spotId }, { tripId }]) {
        puts = 0
        failPut = put
        failInsert = insert
        const response = await upload(owner, target, large, {
          compress: 'false',
        })
        expect(response.statusCode).toBe(500)
        expect(await count('images')).toBe(0)
        expect(await storage.list()).toEqual([])
      }
    },
  )

  it.each(['photo', 'spot', 'trip'])(
    'T-67-03 deleting the %s queues all three files and the worker removes them',
    async (what) => {
      const { owner, tripId, spotId } = await scene()
      const created = await upload(owner, { spotId }, large, {
        compress: 'false',
      })
      const stored = await row(created.json().id)
      const keys = [
        stored.storage_key,
        stored.original_key!,
        stored.zoom_key!,
      ].sort()
      expect((await storage.list()).sort()).toEqual(keys)

      const url = {
        photo: `/images/${created.json().id}`,
        spot: `/spots/${spotId}`,
        trip: `/trips/${tripId}`,
      }[what]!
      const removed = await app.inject({
        method: 'DELETE',
        url,
        headers: { cookie: owner.cookie, origin: WEB_ORIGIN },
      })
      expect(removed.statusCode, removed.body).toBe(204)
      const queued = await db.pool.query<{ storage_key: string }>(
        'SELECT storage_key FROM blob_deletions ORDER BY storage_key',
      )
      expect(queued.rows.map((entry) => entry.storage_key).sort()).toEqual(keys)

      // A new row is due at the time of the database, not of the test clock.
      expect(await drainBlobDeletions(db.pool, storage, new Date())).toBe(3)
      expect(await storage.list()).toEqual([])
    },
  )

  it('T-67-04 counts every file, and one image, in the quota and the admin numbers', async () => {
    const { owner, spotId } = await scene()
    const created = await upload(owner, { spotId }, large, {
      compress: 'false',
    })
    const stored = await row(created.json().id)
    const sum =
      stored.bytes + stored.original_bytes! + Number(stored.zoom_bytes)
    expect(created.json().bytes).toBe(stored.bytes)

    const quota = await get('/me/quota', owner)
    expect(quota.json()).toMatchObject({ usedBytes: sum, usedImages: 1 })

    await db.pool.query(`UPDATE users SET app_role = 'admin' WHERE id = $1`, [
      owner.user.id,
    ])
    const admin = await get('/admin/storage', owner)
    expect(admin.json()).toMatchObject({
      blobBytes: sum,
      biggestUsers: [{ bytes: sum }],
      biggestTrips: [{ bytes: sum }],
    })
    await db.pool.query('SELECT snapshot_daily_metrics(current_date)')
    const views = await db.pool.query(
      `SELECT
         (SELECT image_bytes FROM admin_trip_overview)::int AS trip,
         (SELECT used_bytes FROM admin_user_overview)::int AS "user",
         (SELECT blob_bytes FROM admin_storage_summary)::int AS blob,
         (SELECT image_bytes_total FROM metrics_daily WHERE day = current_date)::int AS daily`,
    )
    expect(views.rows[0]).toEqual({
      trip: sum,
      user: sum,
      blob: sum,
      daily: sum,
    })

    await db.pool.query(
      `INSERT INTO ops_counters (day, image_bytes_served) VALUES ($1, $2)
       ON CONFLICT (day) DO UPDATE SET image_bytes_served = $2`,
      ['2026-06-01', sum * 3],
    )
    expect((await get('/admin/storage', owner)).json().servedRatio).toBe(3)
  })

  it('T-67-04 refuses an upload whose WebP fits but whose files together do not', async () => {
    const { owner, spotId } = await scene()
    await db.pool.query('UPDATE users SET max_bytes = $2 WHERE id = $1', [
      owner.user.id,
      large.length,
    ])
    const refused = await upload(owner, { spotId }, large, {
      compress: 'false',
    })
    expect(refused.statusCode).toBe(413)
    expect(refused.json().error).toBe('quota_exceeded')
    expect(await count('images')).toBe(0)
    expect(await storage.list()).toEqual([])
    // The WebP alone is below the same limit.
    const fits = await upload(owner, { spotId }, large, { compress: 'true' })
    expect(fits.statusCode, fits.body).toBe(201)
  })

  it('T-67-04 accepts 20 MiB by default and refuses over 25 MiB', async () => {
    const { owner, spotId } = await scene()
    const fine = await upload(owner, { spotId }, padded(small, 20 * MiB))
    expect(fine.statusCode, fine.body).toBe(201)
    const over = await upload(owner, { spotId }, padded(small, 25 * MiB + 1))
    expect(over.statusCode).toBe(413)
    expect(over.json()).toEqual({
      error: 'too_large',
      maxFileBytes: 25 * MiB,
    })
  })

  it('T-67-06 stores web photos small, in the spot but not in the photobook', async () => {
    const { owner, tripId, spotId } = await scene(false)
    const created = [
      await app.inject({
        method: 'POST',
        url: `/spots/${spotId}/images/from-url`,
        headers: jsonHeaders(owner.cookie),
        payload: { url: 'http://files.test/a.jpg' },
      }),
      await app.inject({
        method: 'POST',
        url: `/spots/${spotId}/images/from-commons`,
        headers: jsonHeaders(owner.cookie),
        payload: { fileTitle: 'File:T.jpg' },
      }),
      await upload(owner, { spotId }, large, {
        fromWeb: 'true',
        compress: 'false',
      }),
      await upload(owner, { tripId }, large, {
        fromWeb: 'true',
        spotId,
      }),
    ]
    for (const response of created) {
      expect(response.statusCode, response.body).toBe(201)
      expect(response.json()).toMatchObject({ zoom: null, original: null })
      const stored = await row(response.json().id)
      expect(stored).toMatchObject({
        from_web: true,
        original_key: null,
        zoom_key: null,
      })
      const meta = await sharp(await storage.get(stored.storage_key)).metadata()
      expect(Math.max(meta.width, meta.height)).toBe(2048)
    }
    const own = await upload(owner, { spotId }, large, { fromWeb: 'false' })
    expect((await row(own.json().id)).from_web).toBe(false)

    const gallery = await get(`/spots/${spotId}/images`, owner)
    expect(ids(gallery.json().images)).toEqual(
      ids([...created, own].map((response) => response.json())),
    )
    const book = await get(`/trips/${tripId}/photos`, owner)
    expect(ids(book.json().photos)).toEqual([own.json().id])

    for (const target of [{ spotId }, { tripId }]) {
      for (const value of ['yes', '']) {
        const bad = await upload(owner, target, small, { fromWeb: value })
        expect(bad.statusCode).toBe(400)
        expect(bad.json()).toMatchObject({
          error: 'invalid_request',
          fields: { fromWeb: 'invalid' },
        })
      }
    }
    expect(await count('images')).toBe(5)
  })

  it('T-67-07 deleting a spot removes its web photo with a point and keeps an own one', async () => {
    const { owner, tripId, spotId } = await scene()
    const at = { lat: String(point.lat), lng: String(point.lng), spotId }
    const fromWeb = await upload(owner, { tripId }, small, {
      ...at,
      fromWeb: 'true',
    })
    const own = await upload(owner, { tripId }, small, at)

    const unlink = await app.inject({
      method: 'PATCH',
      url: `/images/${fromWeb.json().id}`,
      headers: jsonHeaders(owner.cookie),
      payload: { spotId: null },
    })
    expect(unlink.statusCode).toBe(400)
    expect(unlink.json().error).toBe('would_unplace')
    // Also with a new point in the same request.
    const moved = await app.inject({
      method: 'PATCH',
      url: `/images/${fromWeb.json().id}`,
      headers: jsonHeaders(owner.cookie),
      payload: { spotId: null, ...point },
    })
    expect(moved.statusCode).toBe(400)
    expect((await row(fromWeb.json().id)).spot_id).toBe(spotId)

    const removed = await app.inject({
      method: 'DELETE',
      url: `/spots/${spotId}`,
      headers: { cookie: owner.cookie, origin: WEB_ORIGIN },
    })
    expect(removed.statusCode, removed.body).toBe(204)
    const left = await db.pool.query('SELECT id, spot_id FROM images')
    expect(left.rows).toEqual([{ id: own.json().id, spot_id: null }])
  })

  it('T-67-08 gives zoom to every member and original only to the uploader', async () => {
    const { owner, tripId, spotId } = await scene()
    const other = await member(tripId, '100000000000006782', 'visitor')
    const created = await upload(owner, { spotId }, large, {
      compress: 'false',
    })
    const id = created.json().id as string
    const stored = await row(id)
    const zoom = {
      url: expect.stringMatching(new RegExp(`^/images/${id}/zoom\\?exp=`)),
      bytes: stored.zoom_bytes,
      width: 2400,
      height: 1600,
    }
    const original = { bytes: large.length }
    expect(created.json()).toMatchObject({ zoom, original })

    for (const [who, expected] of [
      [owner, original],
      [other, null],
    ] as const) {
      const records = [
        (await get(`/images/${id}`, who)).json(),
        (await get(`/spots/${spotId}/images`, who)).json().images[0],
        (await get(`/trips/${tripId}/photos`, who)).json().photos[0],
      ]
      for (const record of records) {
        expect(record).toMatchObject({ zoom, original: expected })
      }
    }
    const patched = await app.inject({
      method: 'PATCH',
      url: `/images/${id}`,
      headers: jsonHeaders(owner.cookie),
      payload: { caption: 'x' },
    })
    expect(patched.json()).toMatchObject({ zoom, original })
  })

  it('T-67-08 answers 403 for a changed or expired signed URL and counts sent zoom files', async () => {
    const counted = await build()
    const { owner, spotId } = await scene()
    const created = await upload(owner, { spotId }, large, {
      compress: 'false',
    })
    const little = await upload(owner, { spotId }, small, { compress: 'false' })
    const id = created.json().id as string
    const url = created.json().url as string
    const zoomUrl = created.json().zoom.url as string
    await app.close()
    await db.pool.query('DELETE FROM ops_counters')

    const sent = await counted.inject(zoomUrl)
    expect(sent.statusCode).toBe(200)
    expect(sent.headers['content-type']).toBe('image/jpeg')
    expect(sent.rawPayload.length).toBe(created.json().zoom.bytes)

    for (const forged of [
      url.replace('/file?', '/zoom?'),
      zoomUrl.replace('/zoom?', '/file?'),
    ]) {
      expect((await counted.inject(forged)).statusCode).toBe(403)
    }
    expect((await counted.inject(`/images/${id}/zoom`)).statusCode).toBe(400)
    expect(
      (await counted.inject('/images/nope/zoom?exp=1&sig=a')).statusCode,
    ).toBe(400)
    // A photo without a zoom file.
    const none = signImagePath(
      little.json().id,
      config.AUTH_SECRET,
      now,
      'zoom',
    )
    expect((await counted.inject(none)).statusCode).toBe(404)

    now = new Date(start.getTime() + 11 * 60 * 1000)
    expect((await counted.inject(zoomUrl)).statusCode).toBe(403)
    expect((await counted.inject(url)).statusCode).toBe(403)

    await counted.close()
    const counters = await db.pool.query(
      `SELECT sum(image_reads)::int AS reads, sum(image_bytes_served)::int AS bytes
       FROM ops_counters`,
    )
    expect(counters.rows[0]).toEqual({
      reads: 1,
      bytes: created.json().zoom.bytes,
    })
    app = await build()
  })

  it('T-67-09 sends the original to its uploader only', async () => {
    const counted = await build()
    const { owner, tripId, spotId } = await scene()
    const planner = await member(tripId, '100000000000006792', 'planner')
    const stranger = await login('100000000000006793')
    const png = await plain(32, 32).png().toBuffer()
    const created = await upload(planner, { spotId }, png, {
      compress: 'false',
    })
    const compressed = await upload(planner, { spotId }, png, {
      compress: 'true',
    })
    const id = created.json().id as string
    const ask = (who: Who | null, photo = id) =>
      counted.inject({
        url: `/images/${photo}/original`,
        headers: who ? { cookie: who.cookie } : {},
      })
    await db.pool.query('DELETE FROM ops_counters')

    const sent = await ask(planner)
    expect(sent.statusCode).toBe(200)
    expect(sent.rawPayload.equals(png)).toBe(true)
    expect(sent.headers).toMatchObject({
      'content-type': 'image/png',
      'content-disposition': `attachment; filename="${id}.png"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    })
    expect((await ask(null)).statusCode).toBe(401)
    expect((await ask(planner, 'nope')).statusCode).toBe(400)
    expect((await ask(owner)).statusCode).toBe(403)
    expect((await ask(stranger)).statusCode).toBe(404)
    expect(
      (await ask(planner, '99999999-9999-4999-8999-999999999999')).statusCode,
    ).toBe(404)
    expect((await ask(planner, compressed.json().id)).statusCode).toBe(404)

    await db.pool.query('DELETE FROM trip_members WHERE user_id = $1', [
      planner.user.id,
    ])
    expect((await ask(planner)).statusCode).toBe(404)

    await counted.close()
    const counters = await db.pool.query(
      `SELECT sum(image_reads)::int AS reads, sum(image_bytes_served)::int AS bytes
       FROM ops_counters`,
    )
    expect(counters.rows[0]).toEqual({ reads: 1, bytes: png.length })
  })

  it('T-67-17 has compressing on for a new user and lets only that user change it', async () => {
    const owner = await login('100000000000006717')
    const other = await login('100000000000006718')
    expect(owner.user.compressPhotos).toBe(true)
    expect((await get('/me', owner)).json().compressPhotos).toBe(true)

    const change = (payload: object, headers = jsonHeaders(owner.cookie)) =>
      app.inject({ method: 'PATCH', url: '/me', headers, payload })
    const off = await change({ compressPhotos: false })
    expect(off.statusCode).toBe(200)
    expect(off.json().compressPhotos).toBe(false)
    // The same value again records nothing.
    expect((await change({ compressPhotos: false })).statusCode).toBe(200)
    expect((await get('/me', owner)).json().compressPhotos).toBe(false)
    expect((await get('/me', other)).json().compressPhotos).toBe(true)

    const events = await db.pool.query(
      `SELECT actor_id, entity_id, metadata FROM activity_events
       WHERE action = 'user.compress_photos_update'`,
    )
    expect(events.rows).toEqual([
      {
        actor_id: owner.user.id,
        entity_id: owner.user.id,
        metadata: { enabled: false },
      },
    ])

    expect((await change({ compressPhotos: 'false' })).statusCode).toBe(400)
    expect(
      (
        await change({ compressPhotos: true }, {
          origin: WEB_ORIGIN,
          'content-type': 'application/json',
        } as never)
      ).statusCode,
    ).toBe(401)
    expect(
      (
        await change(
          { compressPhotos: true },
          { ...jsonHeaders(owner.cookie), origin: 'http://evil.test' },
        )
      ).statusCode,
    ).toBe(403)
    expect((await get('/me', owner)).json().compressPhotos).toBe(false)
  })

  it.each<[Route]>([['spot'], ['trip']])(
    'T-67-17 lets the field win over the setting (%s route)',
    async (route) => {
      const { owner, tripId, spotId } = await scene()
      const target = route === 'spot' ? { spotId } : { tripId }
      // [setting, fields, the original is kept]
      const cases: [boolean, Fields, boolean][] = [
        [true, {}, false],
        [false, {}, true],
        [true, { compress: 'false' }, true],
        [false, { compress: 'true' }, false],
        [false, { fromWeb: 'true', compress: 'false', spotId }, false],
      ]
      for (const [setting, fields, kept] of cases) {
        // A web photo needs a spot; the spot route has one already.
        if (route === 'spot') delete fields.spotId
        await db.pool.query(
          'UPDATE users SET compress_photos = $2 WHERE id = $1',
          [owner.user.id, setting],
        )
        const created = await upload(owner, target, large, fields)
        expect(created.statusCode, created.body).toBe(201)
        const stored = await row(created.json().id)
        expect(stored.original_key !== null).toBe(kept)
        expect(stored.zoom_key !== null).toBe(kept)
      }
      for (const value of ['maybe', '']) {
        const bad = await upload(owner, target, small, { compress: value })
        expect(bad.statusCode).toBe(400)
        expect(bad.json()).toMatchObject({
          error: 'invalid_request',
          fields: { compress: 'invalid' },
        })
      }
      expect(await count('images')).toBe(cases.length)
    },
  )

  // Helpers ------------------------------------------------------------------

  /** An owner with a trip and a spot; compressing is left on by default. */
  async function scene(compress = true) {
    const owner = await login('100000000000006781')
    if (!compress) {
      await db.pool.query(
        'UPDATE users SET compress_photos = false WHERE id = $1',
        [owner.user.id],
      )
    }
    const trip = await app.inject({
      method: 'POST',
      url: '/trips',
      headers: jsonHeaders(owner.cookie),
      payload: {
        name: 'Honshu',
        timezone: 'Asia/Tokyo',
        region: {
          bbox: { minLng: 132, minLat: 34, maxLng: 142, maxLat: 41 },
        },
      },
    })
    expect(trip.statusCode).toBe(201)
    const tripId = trip.json().id as string
    const spot = await app.inject({
      method: 'POST',
      url: `/trips/${tripId}/spots`,
      headers: jsonHeaders(owner.cookie),
      payload: { title: 'Temple', ...point, baseCategory: 'must_go' },
    })
    expect(spot.statusCode).toBe(201)
    return { owner, tripId, spotId: spot.json().id as string }
  }

  async function login(discordId: string): Promise<Who> {
    const response = await app.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
      payload: { discordId },
    })
    expect(response.statusCode).toBe(200)
    const raw = response.headers['set-cookie']
    const cookie = (Array.isArray(raw) ? raw[0] : raw) ?? ''
    return { cookie: cookie.split(';')[0]!, user: response.json() }
  }

  async function member(tripId: string, discordId: string, role: string) {
    const who = await login(discordId)
    await db.pool.query(
      'INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, $3)',
      [tripId, who.user.id, role],
    )
    return who
  }

  function get(url: string, who: Who): Promise<LightMyRequestResponse> {
    return app.inject({ url, headers: { cookie: who.cookie } })
  }

  function upload(
    who: Who,
    target: { spotId: string } | { tripId: string },
    file: Buffer,
    fields: Fields = {},
  ): Promise<LightMyRequestResponse> {
    const boundary = '----tripboard'
    const text = Object.entries(fields)
      .map(
        ([name, value]) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      )
      .join('')
    const head = Buffer.from(
      `${text}--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    )
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`)
    return app.inject({
      method: 'POST',
      url:
        'spotId' in target
          ? `/spots/${target.spotId}/images`
          : `/trips/${target.tripId}/photos`,
      headers: {
        cookie: who.cookie,
        origin: WEB_ORIGIN,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: Buffer.concat([head, file, tail]),
    })
  }

  async function row(id: string) {
    const result = await db.pool.query<{
      spot_id: string | null
      storage_key: string
      bytes: number
      original_key: string | null
      original_bytes: number | null
      original_mime: string | null
      zoom_key: string | null
      zoom_bytes: number | null
      full_width: number | null
      full_height: number | null
      from_web: boolean
    }>('SELECT * FROM images WHERE id = $1', [id])
    return result.rows[0]!
  }

  async function count(table: 'images'): Promise<number> {
    const result = await db.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${table}`,
    )
    return result.rows[0]!.n
  }

  async function clearBlobs() {
    const keys = await storage.list()
    await Promise.all(keys.map((key) => storage.delete(key)))
  }
})

function plain(
  width: number,
  height: number,
  background = { r: 12, g: 80, b: 140 },
) {
  return sharp({ create: { width, height, channels: 3, background } })
}

async function pixel(image: Buffer, left: number, top: number) {
  const data = await sharp(image)
    .extract({ left, top, width: 1, height: 1 })
    .raw()
    .toBuffer()
  return [...data.subarray(0, 3)]
}

/** A valid JPEG grown to `size` bytes with COM segments right after SOI. */
function padded(jpeg: Buffer, size: number): Buffer {
  const parts: Buffer[] = [jpeg.subarray(0, 2)]
  let left = size - jpeg.length
  while (left > 0) {
    let length = Math.min(left, 0xffff + 2)
    // A segment needs 4 bytes, so none may be left over below that.
    if (left - length > 0 && left - length < 4) length -= 4
    const segment = Buffer.alloc(length, 0x20)
    segment.writeUInt16BE(0xfffe, 0)
    segment.writeUInt16BE(length - 2, 2)
    parts.push(segment)
    left -= length
  }
  parts.push(jpeg.subarray(2))
  return Buffer.concat(parts)
}

function ids(records: { id: string }[]): string[] {
  return records.map((record) => record.id).sort()
}

function jsonHeaders(cookie: string) {
  return { cookie, origin: WEB_ORIGIN, 'content-type': 'application/json' }
}
