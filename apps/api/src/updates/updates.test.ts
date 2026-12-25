import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig, type AppConfig } from '../config.js'
import { seedDatabase, seedIds } from '../db/seed.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import type { NotifyEvent, Notifier } from '../notify/types.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const ids = {
  sven: '100000000000000001',
  aiko: '100000000000000002',
  tom: '100000000000000003',
  outsider: '900000000000000009',
}

const { aiko, tom, sven } = seedIds.users
const trip = seedIds.trip
const url = `/trips/${trip}/updates`
const unknown = '00000000-0000-4000-8000-000000000000'

describe('trip updates', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let config: AppConfig
  let clock = new Date()
  const notices: NotifyEvent[] = []
  const notifier: Notifier = {
    notify: (event) => void notices.push(event),
    idle: () => Promise.resolve(),
  }

  beforeAll(async () => {
    db = await createTestDatabase()
    await seedDatabase(db.pool)
    config = loadConfig({ DATABASE_URL: db.url, NODE_ENV: 'test', WEB_ORIGIN })
    app = await buildApp(db.pool, { config, notifier, now: () => clock })
  })

  afterAll(async () => {
    await app.close()
    await db.pool.end()
    await db.drop()
  })

  beforeEach(async () => {
    // Past every earlier post, so the hourly limit starts empty.
    clock = new Date(clock.getTime() + 2 * 3_600_000)
    notices.length = 0
    await db.pool.query(`
      DELETE FROM trip_updates;
      DELETE FROM activity_events WHERE action = 'update.create';
    `)
  })

  async function login(discordId: string, on: FastifyInstance = app) {
    const response = await on.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN },
      payload: { discordId },
    })
    expect(response.statusCode).toBe(200)
    return String(response.headers['set-cookie']).split(';')[0]!
  }

  function send(
    method: 'POST' | 'PATCH' | 'DELETE',
    url: string,
    cookie: string,
    payload?: object,
    on: FastifyInstance = app,
  ) {
    return on.inject({
      method,
      url,
      headers: { cookie, origin: WEB_ORIGIN },
      payload,
    })
  }

  const get = (url: string, cookie: string, on: FastifyInstance = app) =>
    on.inject({ method: 'GET', url, headers: { cookie } })

  const count = async (sql: string) =>
    (await db.pool.query<{ n: number }>(sql)).rows[0]!.n
  const updates = () => count('SELECT count(*)::int AS n FROM trip_updates')
  const events = () =>
    count(
      `SELECT count(*)::int AS n FROM activity_events WHERE action = 'update.create'`,
    )

  it('T-60-08 posts an update with mentions, activity and notice', async () => {
    const listener = await db.pool.connect()
    const live: string[] = []
    listener.on('notification', (message) => live.push(message.payload ?? ''))
    await listener.query('LISTEN trip_events')
    try {
      const cookie = await login(ids.aiko)
      const created = await send('POST', url, cookie, {
        body: '  @tom secret plan  ',
      })
      expect(created.statusCode).toBe(201)
      expect(created.json()).toEqual({
        id: expect.any(String),
        tripId: trip,
        body: '@tom secret plan',
        createdAt: expect.any(String),
        author: { id: aiko, displayName: 'Aiko', avatarUrl: null },
        mentions: [{ userId: tom, username: 'tom', displayName: 'Tom' }],
      })
      const recorded = await db.pool.query(
        `SELECT actor_id, trip_id, entity_id, metadata FROM activity_events
         WHERE action = 'update.create'`,
      )
      expect(recorded.rows).toEqual([
        {
          actor_id: aiko,
          trip_id: trip,
          entity_id: created.json().id,
          metadata: { trip: 'Japan 2026' },
        },
      ])
      await listener.query('SELECT 1')
      await expect.poll(() => live.length).toBe(1)
      expect(JSON.parse(live[0]!)).toMatchObject({
        tripId: trip,
        resource: 'update',
        id: trip,
        action: 'create',
        actorId: aiko,
      })
      expect(notices).toEqual([
        {
          kind: 'update',
          tripId: trip,
          updateId: created.json().id,
          authorId: aiko,
          mentionedUserIds: [tom],
        },
      ])
    } finally {
      listener.release(true)
    }
  })

  it('T-60-08 refuses 400, 401, 403 and 404', async () => {
    const planner = await login(ids.aiko)
    for (const [body, error] of [
      ['   ', 'empty'],
      ['x'.repeat(1001), 'too_long'],
    ]) {
      const response = await send('POST', url, planner, { body })
      expect(response.statusCode).toBe(400)
      expect(response.json()).toMatchObject({ fields: { body: error } })
    }
    expect((await send('POST', url, planner, {})).statusCode).toBe(400)
    expect(
      (await send('POST', '/trips/nope/updates', planner, { body: 'a' }))
        .statusCode,
    ).toBe(400)
    expect((await get('/trips/nope/updates', planner)).statusCode).toBe(400)

    expect((await send('POST', url, '', { body: 'a' })).statusCode).toBe(401)
    expect((await get(url, '')).statusCode).toBe(401)

    const visitor = await login(ids.tom)
    expect((await send('POST', url, visitor, { body: 'a' })).statusCode).toBe(
      403,
    )
    const foreign = await app.inject({
      method: 'POST',
      url,
      headers: { cookie: planner, origin: 'http://evil.test' },
      payload: { body: 'a' },
    })
    expect(foreign.statusCode).toBe(403)

    const outsider = await login(ids.outsider)
    for (const target of [url, `/trips/${unknown}/updates`]) {
      expect((await get(target, outsider)).statusCode).toBe(404)
      expect(
        (await send('POST', target, outsider, { body: 'a' })).statusCode,
      ).toBe(404)
    }
    expect(await updates()).toBe(0)
    expect(await events()).toBe(0)
    expect(notices).toEqual([])
  })

  it('T-60-08 stores neither the update nor the event when one insert fails', async () => {
    const cookie = await login(ids.aiko)
    for (const table of ['activity_events', 'trip_updates']) {
      await db.owner.query(`
        CREATE FUNCTION refuse_insert() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$;
        CREATE TRIGGER refuse BEFORE INSERT ON ${table}
          FOR EACH ROW EXECUTE FUNCTION refuse_insert();
      `)
      try {
        const response = await send('POST', url, cookie, { body: 'a' })
        expect(response.statusCode).toBe(500)
      } finally {
        await db.owner.query(
          `DROP TRIGGER refuse ON ${table}; DROP FUNCTION refuse_insert();`,
        )
      }
      expect(await updates()).toBe(0)
      expect(await events()).toBe(0)
    }
    expect(notices).toEqual([])
  })

  it('T-60-08 lists the 20 newest first for any member', async () => {
    await db.pool.query(
      `INSERT INTO trip_updates (trip_id, author_id, body, created_at)
       SELECT $1, $2, 'update ' || n, now() - interval '1 day' + n * interval '1 minute'
       FROM generate_series(1, 22) AS n`,
      [trip, sven],
    )
    const response = await get(url, await login(ids.tom))
    expect(response.statusCode).toBe(200)
    const bodies = response
      .json()
      .updates.map((update: { body: string }) => update.body)
    expect(bodies).toHaveLength(20)
    expect(bodies[0]).toBe('update 22')
    expect(bodies[19]).toBe('update 3')
  })

  it('T-60-08 answers the 11th post in an hour with 429', async () => {
    const cookie = await login(ids.aiko)
    const post = () => send('POST', url, cookie, { body: 'again' })
    for (let index = 0; index < 10; index += 1) {
      expect((await post()).statusCode).toBe(201)
    }
    clock = new Date(clock.getTime() + 60_000)
    const limited = await post()
    expect(limited.statusCode).toBe(429)
    expect(limited.headers['retry-after']).toBe('3540')
    // Another member has their own allowance.
    const owner = await login(ids.sven)
    expect((await send('POST', url, owner, { body: 'a' })).statusCode).toBe(201)
    clock = new Date(clock.getTime() + 3_540_000)
    expect((await post()).statusCode).toBe(201)
  })

  // Last: it removes the seeded trip.
  it('T-60-08 deletes the updates with the trip', async () => {
    const owner = await login(ids.sven)
    expect((await send('POST', url, owner, { body: 'a' })).statusCode).toBe(201)
    await db.pool.query('DELETE FROM trips WHERE id = $1', [trip])
    expect(await updates()).toBe(0)
  })
})
