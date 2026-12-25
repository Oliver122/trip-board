import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import { RequestLimiter } from '../http/limit.js'
import { JoinLimiter, joinRateLimit } from './limit.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const unknownId = '00000000-0000-4000-8000-000000000085'

type Session = { cookie: string; id: string }

describe('read-only link (step 85)', () => {
  let db: TestDatabase
  let app: FastifyInstance
  const now = new Date('2026-06-01T00:00:00.000Z')
  const limiter = new JoinLimiter()
  const joinLimiter = new JoinLimiter()
  let owner: Session
  let tripId: string
  let serial = 8500

  beforeAll(async () => {
    db = await createTestDatabase()
    app = await buildApp(db.pool, {
      config: loadConfig({
        DATABASE_URL: db.url,
        NODE_ENV: 'test',
        WEB_ORIGIN,
      }),
      now: () => now,
      limiter: new RequestLimiter(10_000),
      sharedLimiter: limiter,
      joinLimiter,
    })
  })

  afterAll(async () => {
    await app.close()
    await db.pool.end()
    await db.drop()
  })

  beforeEach(async () => {
    limiter.clear()
    joinLimiter.clear()
    owner = await login()
    const trip = await send('POST', '/trips', owner, {
      name: 'Japan 2026',
      timezone: 'Asia/Tokyo',
      startDate: '2026-04-12',
      endDate: '2026-04-20',
      region: {
        bbox: { minLng: 122.94, minLat: 24.4, maxLng: 145.82, maxLat: 45.55 },
      },
    })
    expect(trip.statusCode, trip.body).toBe(201)
    tripId = trip.json().id
  })

  it('T-85-01 the owner creates, renews and turns off the link; old and unknown tokens give the same 404', async () => {
    expect((await link('GET', owner)).json()).toEqual({ token: null })

    const created = await link('POST', owner)
    expect(created.statusCode).toBe(201)
    const first = created.json().token as string
    // 32 base64url characters are 192 random bits, at least the 128 asked for.
    expect(first).toMatch(/^[A-Za-z0-9_-]{32}$/)
    expect((await link('GET', owner)).json()).toEqual({ token: first })

    const opened = await open(first)
    expect(opened.statusCode).toBe(200)
    expect(opened.headers['cache-control']).toBe('no-store')
    expect(opened.headers['x-robots-tag']).toBe('noindex, nofollow')

    const second = (await link('POST', owner)).json().token as string
    expect(second).not.toBe(first)
    expect((await open(second)).statusCode).toBe(200)
    const renewed = await open(first)

    expect((await link('DELETE', owner)).statusCode).toBe(204)
    expect((await link('GET', owner)).json()).toEqual({ token: null })
    const off = await open(second)
    const unknown = await open('x'.repeat(32))
    const malformed = await open('nope%00')
    for (const reply of [renewed, off, unknown, malformed]) {
      expect(reply.statusCode).toBe(404)
      expect(reply.json()).toEqual({ error: 'not_found' })
      expect(reply.headers['cache-control']).toBe('no-store')
    }

    // Turning it off again changes nothing and leaves no trace.
    expect((await link('DELETE', owner)).statusCode).toBe(204)
    const events = await db.pool.query<{ action: string; metadata: unknown }>(
      `SELECT action, metadata FROM activity_events
       WHERE trip_id = $1 AND action LIKE 'share_link.%' ORDER BY id`,
      [tripId],
    )
    expect(events.rows).toEqual([
      { action: 'share_link.create', metadata: {} },
      { action: 'share_link.renew', metadata: {} },
      { action: 'share_link.revoke', metadata: {} },
    ])
  })

  it('T-85-01 only the owner manages the link', async () => {
    const token = (await link('POST', owner)).json().token as string
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      for (const role of ['admin', 'planner', 'visitor']) {
        const member = await login()
        await addMember(member.id, role)
        const refused = await link(method, member)
        expect(refused.statusCode, `${method} ${role}`).toBe(403)
        expect(refused.body).not.toContain(token)
      }
      const path = (id: string) => `/trips/${id}/share-link`
      expect((await link(method, await login())).statusCode).toBe(404)
      expect((await link(method)).statusCode).toBe(401)
      expect((await send(method, path(unknownId), owner)).statusCode).toBe(404)
      expect((await send(method, path('nope'), owner)).statusCode).toBe(400)
    }
    const foreign = await app.inject({
      method: 'DELETE',
      url: `/trips/${tripId}/share-link`,
      headers: { cookie: owner.cookie, origin: 'https://evil.example' },
    })
    expect(foreign.statusCode).toBe(403)
    expect((await open(token)).statusCode).toBe(200)
  })

  it('T-85-01 the link is limited per IP address, apart from joining', async () => {
    const token = (await link('POST', owner)).json().token as string
    for (let index = 0; index < joinRateLimit; index += 1) {
      const reply = await open(index % 2 ? token : 'x'.repeat(32))
      expect(reply.statusCode).toBe(index % 2 ? 200 : 404)
    }
    const limited = await open(token)
    expect(limited.statusCode).toBe(429)
    expect(limited.json()).toEqual({ error: 'rate_limited' })
    expect(limited.headers['cache-control']).toBe('no-store')
    const join = await app.inject({ method: 'GET', url: '/join/JPN-NONE' })
    expect(join.statusCode).toBe(404)
  })

  it('T-85-02 the reply holds exactly the listed fields and nothing of the hotel', async () => {
    const member = await login()
    await addMember(member.id, 'planner')
    const shrine = await spot({
      title: 'Meiji Shrine',
      address: '1-1 Yoyogi',
      lat: 35.6764,
      lng: 139.6993,
      info: 'SPOT-NOTE',
      link: 'https://example.com/shrine',
    })
    const market = await spot({ title: 'Market', lat: 35.7, lng: 139.77 })
    await spot({ title: 'UNPLANNED', lat: 35.6, lng: 139.7 })
    const hotel = await spot({
      title: 'HOTEL',
      address: 'HOTEL-STREET',
      lat: 35.1234,
      lng: 139.4321,
      baseCategory: 'home',
      stayFrom: '2026-04-12',
      stayTo: '2026-04-16',
      primary: true,
    })
    const bucket = await created(`/trips/${tripId}/plan`, {
      type: 'bucket',
      title: 'Tokyo',
      startDate: '2026-04-12',
      endDate: '2026-04-16',
      info: 'Buy a Suica card',
      color: 3,
    })
    await created(`/trips/${tripId}/plan`, {
      type: 'single',
      title: 'Flight home',
      date: '2026-04-20',
      startTime: '10:30',
      endTime: '12:00',
    })
    for (const visit of [
      {
        spotId: shrine,
        visitDate: '2026-04-13',
        visitTime: '09:00',
        info: 'Go early',
      },
      { spotId: hotel, visitDate: '2026-04-12', info: 'HOTEL-CHECKIN' },
      { spotId: market },
    ]) {
      await created(`/plan/${bucket}/spots`, visit)
    }
    await created(`/spots/${shrine}/comments`, { body: 'COMMENT' })
    const invite = await send('POST', `/trips/${tripId}/invites`, owner, {})
    await db.pool.query(
      `INSERT INTO images (trip_id, spot_id, uploaded_by, storage_key, bytes, width, height, caption)
       VALUES ($1, $2, $3, 'PHOTO-KEY', 10, 1, 1, 'PHOTO')`,
      [tripId, shrine, owner.id],
    )
    // The board's own plan does name the hotel, so its absence means something.
    const board = await send('GET', `/trips/${tripId}/plan`, owner)
    expect(board.body).toContain('HOTEL')

    const token = (await link('POST', owner)).json().token as string
    const reply = await open(token)
    expect(reply.statusCode, reply.body).toBe(200)
    expect(reply.json()).toEqual({
      trip: {
        name: 'Japan 2026',
        startDate: '2026-04-12',
        endDate: '2026-04-20',
      },
      entries: [
        {
          title: 'Tokyo',
          startDate: '2026-04-12',
          endDate: '2026-04-16',
          startTime: null,
          endTime: null,
          info: 'Buy a Suica card',
          color: 3,
          visits: [
            {
              title: 'Meiji Shrine',
              address: '1-1 Yoyogi',
              lat: 35.6764,
              lng: 139.6993,
              visitDate: '2026-04-13',
              visitTime: '09:00',
              info: 'Go early',
            },
            {
              title: 'Market',
              address: null,
              lat: 35.7,
              lng: 139.77,
              visitDate: null,
              visitTime: null,
              info: null,
            },
          ],
        },
        {
          title: 'Flight home',
          startDate: '2026-04-20',
          endDate: null,
          startTime: '10:30',
          endTime: '12:00',
          info: null,
          color: null,
          visits: [],
        },
      ],
    })
    for (const secret of [
      'HOTEL',
      '35.1234',
      'UNPLANNED',
      'COMMENT',
      'PHOTO',
      'SPOT-NOTE',
      'example.com',
      invite.json().code,
      tripId,
      shrine,
      bucket,
      owner.id,
    ]) {
      expect(reply.body).not.toContain(secret)
    }
  })

  async function login(): Promise<Session> {
    serial += 1
    const response = await app.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN },
      payload: { discordId: `10000000000000${serial}` },
    })
    const cookie = String(response.headers['set-cookie']).split(';')[0] ?? ''
    return { cookie, id: response.json().id }
  }

  function send(
    method: 'GET' | 'POST' | 'DELETE',
    url: string,
    who?: Session,
    payload?: object,
  ) {
    return app.inject({
      method,
      url,
      headers: {
        origin: WEB_ORIGIN,
        ...(who ? { cookie: who.cookie } : {}),
      },
      ...(payload ? { payload } : {}),
    })
  }

  function link(method: 'GET' | 'POST' | 'DELETE', who?: Session) {
    return send(method, `/trips/${tripId}/share-link`, who)
  }

  function open(token: string) {
    return app.inject({ method: 'GET', url: `/shared/${token}` })
  }

  async function created(url: string, payload: object): Promise<string> {
    const response = await send('POST', url, owner, payload)
    expect(response.statusCode, response.body).toBe(201)
    return response.json().id
  }

  async function spot(body: object): Promise<string> {
    return created(`/trips/${tripId}/spots`, {
      baseCategory: 'maybe',
      ...body,
    })
  }

  async function addMember(userId: string, role: string) {
    await db.pool.query(
      `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, $3)`,
      [tripId, userId, role],
    )
  }
})
