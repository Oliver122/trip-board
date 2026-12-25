import type { PlanEntry, Spot, Trip } from '@tripboard/shared'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const place = { lat: 35.68, lng: 139.76 }

describe('trip shift', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let owner: { cookie: string; id: string }
  let tripId: string

  beforeAll(async () => {
    db = await createTestDatabase()
    app = await buildApp(db.pool, {
      config: loadConfig({
        DATABASE_URL: db.url,
        NODE_ENV: 'test',
        WEB_ORIGIN,
      }),
      now: () => new Date('2026-06-01T00:00:00.000Z'),
    })
  })

  afterAll(async () => {
    await app.close()
    await db.pool.end()
    await db.drop()
  })

  /** A bucket, a single, timed and undated visits and two stays. */
  beforeEach(async () => {
    await db.pool.query(
      'DELETE FROM trips; DELETE FROM activity_events; DELETE FROM sessions; DELETE FROM users;',
    )
    owner = await login('100000000000008101')
    tripId = await create('/trips', {
      name: 'Japan',
      timezone: 'Asia/Tokyo',
      startDate: '2026-04-01',
      endDate: '2026-04-14',
      region: { bbox: { minLng: 122, minLat: 24, maxLng: 146, maxLat: 46 } },
    })
    const spot = await create(`/trips/${tripId}/spots`, {
      ...place,
      title: 'Tower',
      baseCategory: 'maybe',
    })
    for (const [title, stayFrom, stayTo] of [
      ['Hotel A', '2026-04-01', '2026-04-05'],
      ['Hotel B', '2026-04-05', null],
    ]) {
      await create(`/trips/${tripId}/spots`, {
        ...place,
        title,
        baseCategory: 'home',
        stayFrom,
        stayTo,
      })
    }
    const bucket = await create(`/trips/${tripId}/plan`, {
      type: 'bucket',
      title: 'Tokyo',
      startDate: '2026-04-02',
      endDate: '2026-04-06',
      startTime: '08:00',
      color: 3,
    })
    const single = await create(`/trips/${tripId}/plan`, {
      type: 'single',
      title: 'Dinner',
      date: '2026-04-07',
      startTime: '19:00',
      endTime: '21:00',
    })
    for (const [entry, visit] of [
      [bucket, { visitDate: '2026-04-06', visitTime: '10:15' }],
      [bucket, { visitDate: '2026-04-02' }],
      [bucket, {}],
      [single, { visitDate: '2026-04-07', visitTime: '19:30' }],
    ] as const) {
      await create(`/plan/${entry}/spots`, { spotId: spot, ...visit })
    }
  })

  it('T-81-01 moves every date by 7 days and back, and nothing else', async () => {
    const before = await dates()
    const response = await shift(owner.cookie, { days: 7 })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      startDate: '2026-04-08',
      endDate: '2026-04-21',
    })
    const later = (date: string | null) =>
      date &&
      new Date(Date.parse(date) + 7 * 86_400_000).toISOString().slice(0, 10)
    expect(await dates()).toEqual({
      trip: before.trip.map(later),
      entries: before.entries.map((entry) => ({
        ...entry,
        start: later(entry.start),
        end: later(entry.end),
        visits: entry.visits.map((visit) => ({
          ...visit,
          date: later(visit.date),
        })),
      })),
      stays: before.stays.map((stay) => ({
        ...stay,
        from: later(stay.from),
        to: later(stay.to),
      })),
    })

    expect((await shift(owner.cookie, { days: -7 })).statusCode).toBe(200)
    expect(await dates()).toEqual(before)

    // R-81-06: one event per shift
    const events = await db.pool.query(
      `SELECT action, metadata FROM activity_events
       WHERE created_at >= (SELECT min(created_at) FROM activity_events WHERE action = 'trip.shift')
       ORDER BY id`,
    )
    expect(events.rows).toEqual([
      { action: 'trip.shift', metadata: { trip: 'Japan', days: 7 } },
      { action: 'trip.shift', metadata: { trip: 'Japan', days: -7 } },
    ])
  })

  it('T-81-01 checks the role, the origin and the days', async () => {
    const before = await dates()
    const planner = await login('100000000000008102')
    const visitor = await login('100000000000008103')
    const stranger = await login('100000000000008104')
    await db.pool.query(
      `INSERT INTO trip_members (trip_id, user_id, role)
       VALUES ($1, $2, 'planner'), ($1, $3, 'visitor')`,
      [tripId, planner.id, visitor.id],
    )
    expect((await shift('', { days: 7 })).statusCode).toBe(401)
    expect((await shift(visitor.cookie, { days: 7 })).statusCode).toBe(403)
    expect((await shift(stranger.cookie, { days: 7 })).statusCode).toBe(404)
    const foreign = await app.inject({
      method: 'POST',
      url: `/trips/${tripId}/shift`,
      headers: { cookie: owner.cookie, origin: 'https://evil.example' },
      payload: { days: 7 },
    })
    expect(foreign.statusCode).toBe(403)
    for (const days of [0, 1.5, 3651, -3651, '7', null, undefined]) {
      const response = await shift(owner.cookie, { days })
      expect(response.statusCode, String(days)).toBe(400)
      expect(response.json().fields).toEqual({ days: 'invalid' })
    }
    expect(await dates()).toEqual(before)

    for (const days of [3650, -3650]) {
      expect((await shift(planner.cookie, { days })).statusCode).toBe(200)
    }
    expect(await dates()).toEqual(before)
  })

  it('T-81-02 answers a stale stamp with 409 and moves nothing', async () => {
    const seen = await trip()
    await app.inject({
      method: 'PATCH',
      url: `/trips/${tripId}`,
      headers: headers(owner.cookie),
      payload: { name: 'Japan again' },
    })
    const before = await dates()
    const stale = await shift(owner.cookie, {
      days: 7,
      expectedUpdatedAt: seen.updatedAt,
    })
    expect(stale.statusCode).toBe(409)
    expect(stale.json()).toMatchObject({
      error: 'conflict',
      current: { id: tripId, name: 'Japan again', startDate: '2026-04-01' },
      updatedBy: { id: owner.id },
    })
    expect(await dates()).toEqual(before)

    // Two people confirm the same move at once: it happens once.
    const { updatedAt } = await trip()
    const both = await Promise.all(
      [1, 2].map(() =>
        shift(owner.cookie, { days: 7, expectedUpdatedAt: updatedAt }),
      ),
    )
    expect(both.map((response) => response.statusCode).sort()).toEqual([
      200, 409,
    ])
    expect((await trip()).startDate).toBe('2026-04-08')
  })

  it('T-81-02 rolls everything back when a later write fails', async () => {
    const before = await dates()
    await db.owner.query(`
      CREATE FUNCTION fail_stays() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'stays failed'; END $$;
      CREATE TRIGGER fail_stays BEFORE UPDATE OF stay_from ON spots
        FOR EACH ROW EXECUTE FUNCTION fail_stays();
    `)
    try {
      expect((await shift(owner.cookie, { days: 7 })).statusCode).toBe(500)
    } finally {
      await db.owner.query('DROP FUNCTION fail_stays() CASCADE')
    }
    expect(await dates()).toEqual(before)
    const events = await db.pool.query(
      `SELECT 1 FROM activity_events WHERE action = 'trip.shift'`,
    )
    expect(events.rowCount).toBe(0)
  })

  async function login(discordId: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN },
      payload: { discordId },
    })
    expect(response.statusCode).toBe(200)
    const session = response.cookies.find(({ name }) => name === 'tb_session')
    return {
      cookie: `tb_session=${session?.value}`,
      id: response.json().id as string,
    }
  }

  async function create(url: string, payload: object): Promise<string> {
    const response = await app.inject({
      method: 'POST',
      url,
      headers: headers(owner.cookie),
      payload,
    })
    expect(response.statusCode, response.body).toBe(201)
    return response.json().id as string
  }

  function shift(cookie: string, payload: object) {
    return app.inject({
      method: 'POST',
      url: `/trips/${tripId}/shift`,
      headers: headers(cookie),
      payload,
    })
  }

  async function get<T>(url: string): Promise<T> {
    const response = await app.inject({
      method: 'GET',
      url,
      headers: { cookie: owner.cookie },
    })
    expect(response.statusCode).toBe(200)
    return response.json() as T
  }

  const trip = () => get<Trip>(`/trips/${tripId}`)

  /** Every date of the trip, with what must stay the same beside it. */
  async function dates() {
    const { startDate, endDate } = await trip()
    const { entries } = await get<{ entries: PlanEntry[] }>(
      `/trips/${tripId}/plan`,
    )
    const { spots } = await get<{ spots: Spot[] }>(`/trips/${tripId}/spots`)
    return {
      trip: [startDate, endDate],
      entries: entries.map((entry) => ({
        id: entry.id,
        start: entry.startDate,
        end: entry.endDate,
        times: [entry.startTime, entry.endTime],
        color: entry.color,
        home: entry.home,
        outside: entry.outsideTripDates,
        visits: entry.spots.map((visit) => ({
          id: visit.id,
          date: visit.visitDate,
          time: visit.visitTime,
          order: visit.sortOrder,
        })),
      })),
      stays: spots
        .filter((spot) => spot.stayFrom)
        .map((spot) => ({ id: spot.id, from: spot.stayFrom, to: spot.stayTo }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    }
  }
})

function headers(cookie: string) {
  return { ...(cookie && { cookie }), origin: WEB_ORIGIN }
}
