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

const { sven, aiko, tom } = seedIds.users
const { fushimi } = seedIds.spots
const trip = seedIds.trip

describe('comment mentions', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let config: AppConfig
  const notices: NotifyEvent[] = []
  const notifier: Notifier = {
    notify: (event) => void notices.push(event),
    idle: () => Promise.resolve(),
  }

  beforeAll(async () => {
    db = await createTestDatabase()
    await seedDatabase(db.pool)
    config = loadConfig({ DATABASE_URL: db.url, NODE_ENV: 'test', WEB_ORIGIN })
    app = await buildApp(db.pool, { config, notifier })
  })

  afterAll(async () => {
    await app.close()
    await db.pool.end()
    await db.drop()
  })

  beforeEach(async () => {
    notices.length = 0
    await db.pool.query(`
      DELETE FROM spot_comments;
      DELETE FROM activity_events WHERE action LIKE 'comment.%';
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

  const post = (cookie: string, body: string) =>
    send('POST', `/spots/${fushimi}/comments`, cookie, { body })

  const mention = (userId: string, username: string, displayName: string) => ({
    userId,
    username,
    displayName,
  })

  it('T-60-06 replies with mentions and tells the notifier about members only', async () => {
    const cookie = await login(ids.aiko)
    const created = await post(cookie, '@Tom @sven @nobody @aiko look')
    expect(created.statusCode).toBe(201)
    const mentions = [
      mention(tom, 'tom', 'Tom'),
      mention(sven, 'sven', 'Sven'),
      mention(aiko, 'aiko', 'Aiko'),
    ]
    expect(created.json().mentions).toEqual(mentions)
    const listed = await get(`/spots/${fushimi}/comments`, cookie)
    expect(listed.json().comments[0].mentions).toEqual(mentions)
    expect(notices).toEqual([
      {
        kind: 'comment',
        tripId: trip,
        spotId: fushimi,
        commentId: created.json().id,
        authorId: aiko,
        edit: false,
        mentionedUserIds: [tom, sven],
      },
    ])
    const events = await db.pool.query(
      `SELECT action, metadata FROM activity_events WHERE action LIKE 'comment.%'`,
    )
    expect(events.rows).toEqual([
      {
        action: 'comment.create',
        metadata: { trip: 'Japan 2026', spot: expect.any(String) },
      },
    ])
  })

  it('T-60-07 an edit notifies only newly mentioned members', async () => {
    const cookie = await login(ids.aiko)
    const created = await post(cookie, '@tom look')
    notices.length = 0
    const edited = await send(
      'PATCH',
      `/comments/${created.json().id}`,
      cookie,
      { body: '@TOM @sven look' },
    )
    expect(edited.statusCode).toBe(200)
    expect(edited.json().mentions).toHaveLength(2)
    expect(notices).toEqual([
      expect.objectContaining({ edit: true, mentionedUserIds: [sven] }),
    ])
  })

  it('T-60-07 notifies at most 10 members and no removed member', async () => {
    const names: string[] = []
    const added: string[] = []
    for (let index = 0; index < 12; index += 1) {
      const name = `many${index}`
      const user = await db.pool.query<{ id: string }>(
        `INSERT INTO users (discord_id, username) VALUES ($1, $2) RETURNING id`,
        [`70000000000000${String(index).padStart(4, '0')}`, name],
      )
      const id = user.rows[0]!.id
      await db.pool.query(
        `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, 'visitor')`,
        [trip, id],
      )
      names.push(`@${name}`)
      added.push(id)
    }
    const cookie = await login(ids.aiko)
    const created = await post(cookie, names.join(' '))
    expect(created.json().mentions).toHaveLength(12)
    expect(notices[0]?.mentionedUserIds).toEqual(added.slice(0, 10))

    await db.pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [added])
    await db.pool.query(
      `DELETE FROM trip_members WHERE trip_id = $1 AND user_id = $2`,
      [trip, tom],
    )
    notices.length = 0
    const gone = await post(cookie, '@tom still there?')
    expect(gone.json().mentions).toEqual([])
    expect(notices[0]?.mentionedUserIds).toEqual([])
    await db.pool.query(
      `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, 'visitor')`,
      [trip, tom],
    )
  })

  it('T-60-10 stores mentions and counts nothing without a token', async () => {
    const plain = await buildApp(db.pool, { config })
    const counted = () =>
      db.pool.query(
        `SELECT COALESCE(sum(discord_dm_sent + discord_dm_refused + discord_dm_failed), 0)::int AS total
         FROM ops_counters`,
      )
    const before = (await counted()).rows
    const cookie = await login(ids.aiko, plain)
    const created = await send(
      'POST',
      `/spots/${fushimi}/comments`,
      cookie,
      { body: '@tom hi' },
      plain,
    )
    expect(created.statusCode).toBe(201)
    expect(created.json().mentions).toEqual([mention(tom, 'tom', 'Tom')])
    await plain.close()
    expect((await counted()).rows).toEqual(before)
  })
})
