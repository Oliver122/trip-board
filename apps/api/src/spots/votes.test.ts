import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { seedDatabase, seedIds } from '../db/seed.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const { sven, aiko, tom } = seedIds.users
const { fushimi, nara, shibuya } = seedIds.spots
const seedTrip = seedIds.trip

type SpotVotes = {
  title: string
  voteCount: number
  voted: boolean
  voterIds?: string[]
}

describe('spot votes', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let owner: string
  let planner: string
  let visitor: string
  let outsider: string

  beforeAll(async () => {
    db = await createTestDatabase()
    await seedDatabase(db.pool)
    app = await buildApp(db.pool, {
      config: loadConfig({
        DATABASE_URL: db.url,
        NODE_ENV: 'test',
        WEB_ORIGIN,
      }),
    })
    owner = await login('100000000000000001')
    planner = await login('100000000000000002')
    visitor = await login('100000000000000003')
    outsider = await login('100000000000000777')
  })

  afterAll(async () => {
    await app.close()
    await db.pool.end()
    await db.drop()
  })

  beforeEach(async () => {
    await db.pool.query(`
      DELETE FROM spot_votes;
      DELETE FROM activity_events WHERE action LIKE 'vote.%';
    `)
  })

  async function login(discordId: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
      payload: { discordId },
    })
    expect(response.statusCode).toBe(200)
    const raw = response.headers['set-cookie']
    const cookies = Array.isArray(raw) ? raw : [raw ?? '']
    return cookies.find((value) => value.startsWith('tb_session='))!
  }

  function vote(method: 'PUT' | 'DELETE', cookie: string, spotId: string) {
    return app.inject({
      method,
      url: `/spots/${spotId}/vote`,
      headers: { cookie, origin: WEB_ORIGIN },
    })
  }

  function get(cookie: string, url: string) {
    return app.inject({ method: 'GET', url, headers: { cookie } })
  }

  async function detail(cookie: string, spotId: string) {
    const response = await get(cookie, `/spots/${spotId}`)
    expect(response.statusCode).toBe(200)
    const { voteCount, voted, voterIds } = response.json() as SpotVotes
    return { voteCount, voted, voterIds }
  }

  async function events() {
    const result = await db.pool.query(
      `SELECT action, actor_id, entity_id, metadata FROM activity_events
       WHERE action LIKE 'vote.%' ORDER BY id`,
    )
    return result.rows
  }

  it('T-83-01 owner and visitor vote, repeat and take it back, each with their own view', async () => {
    expect((await vote('PUT', owner, fushimi)).statusCode).toBe(204)
    expect((await vote('PUT', visitor, fushimi)).statusCode).toBe(204)
    expect((await vote('PUT', visitor, fushimi)).statusCode).toBe(204)

    const both = { voteCount: 2, voterIds: [sven, tom] }
    expect(await detail(owner, fushimi)).toEqual({ ...both, voted: true })
    expect(await detail(planner, fushimi)).toEqual({ ...both, voted: false })
    expect(await detail(planner, nara)).toEqual({
      voteCount: 0,
      voted: false,
      voterIds: [],
    })
    for (const [cookie, voted] of [
      [visitor, true],
      [planner, false],
    ] as const) {
      const list = await get(cookie, `/trips/${seedTrip}/spots`)
      const spots = list.json().spots as SpotVotes[]
      expect(spots.filter((spot) => spot.voteCount > 0)).toMatchObject([
        { title: 'Fushimi Inari', voteCount: 2, voted },
      ])
    }

    expect((await vote('DELETE', visitor, fushimi)).statusCode).toBe(204)
    expect((await vote('DELETE', visitor, fushimi)).statusCode).toBe(204)
    expect(await detail(visitor, fushimi)).toEqual({
      voteCount: 1,
      voted: false,
      voterIds: [sven],
    })

    // Only the calls that changed something are recorded.
    const metadata = { trip: 'Japan 2026', spot: 'Fushimi Inari' }
    expect(await events()).toEqual([
      { action: 'vote.add', actor_id: sven, entity_id: fushimi, metadata },
      { action: 'vote.add', actor_id: tom, entity_id: fushimi, metadata },
      { action: 'vote.remove', actor_id: tom, entity_id: fushimi, metadata },
    ])
  })

  it('T-83-01 answers 404 to outsiders, 401 signed out, 400 for a bad id and 403 for a foreign origin', async () => {
    const unknown = '20000000-0000-0000-0000-00000000ffff'
    for (const method of ['PUT', 'DELETE'] as const) {
      expect((await vote(method, outsider, fushimi)).statusCode).toBe(404)
      expect((await vote(method, owner, unknown)).statusCode).toBe(404)
      expect((await vote(method, '', fushimi)).statusCode).toBe(401)
      expect((await vote(method, owner, 'nope')).statusCode).toBe(400)
      const foreign = await app.inject({
        method,
        url: `/spots/${fushimi}/vote`,
        headers: { cookie: owner, origin: 'https://evil.example' },
      })
      expect(foreign.statusCode).toBe(403)
    }
    expect(await events()).toEqual([])
  })

  it('T-83-02 a vote leaves updated_at alone and goes away with the membership and the spot', async () => {
    const stamp = async () =>
      (
        await db.pool.query<{ updated_at: Date }>(
          'SELECT updated_at FROM spots WHERE id = $1',
          [shibuya],
        )
      ).rows[0]!.updated_at.toISOString()
    const voters = async () =>
      (
        await db.pool.query<{ user_id: string }>(
          'SELECT user_id FROM spot_votes WHERE spot_id = $1 ORDER BY user_id',
          [shibuya],
        )
      ).rows.map((row) => row.user_id)

    const before = await stamp()
    await vote('PUT', planner, shibuya)
    await vote('PUT', visitor, shibuya)
    await vote('PUT', owner, shibuya)
    await vote('DELETE', owner, shibuya)
    expect(await stamp()).toBe(before)

    // The stamp still fits: an edit opened before the votes saves.
    const saved = await app.inject({
      method: 'PATCH',
      url: `/spots/${shibuya}`,
      headers: {
        cookie: owner,
        origin: WEB_ORIGIN,
        'content-type': 'application/json',
      },
      payload: { info: 'At sunset', expectedUpdatedAt: before },
    })
    expect(saved.statusCode).toBe(200)
    expect(saved.json()).toMatchObject({ voteCount: 2, voted: false })

    // A later vote does not make the voter the one who changed the spot.
    await vote('PUT', owner, shibuya)
    await vote('DELETE', visitor, shibuya)
    await vote('PUT', visitor, shibuya)
    const conflict = await app.inject({
      method: 'PATCH',
      url: `/spots/${shibuya}`,
      headers: {
        cookie: planner,
        origin: WEB_ORIGIN,
        'content-type': 'application/json',
      },
      payload: { info: 'At noon', expectedUpdatedAt: before },
    })
    expect(conflict.statusCode).toBe(409)
    expect(conflict.json().updatedBy.id).toBe(sven)

    expect(await voters()).toEqual([sven, aiko, tom])
    const leave = await app.inject({
      method: 'POST',
      url: `/trips/${seedTrip}/leave`,
      headers: { cookie: visitor, origin: WEB_ORIGIN },
    })
    expect(leave.statusCode).toBe(204)
    expect(await voters()).toEqual([sven, aiko])
    const removed = await app.inject({
      method: 'DELETE',
      url: `/trips/${seedTrip}/members/${aiko}`,
      headers: { cookie: owner, origin: WEB_ORIGIN },
    })
    expect(removed.statusCode).toBe(204)
    expect(await voters()).toEqual([sven])

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/spots/${shibuya}`,
      headers: { cookie: owner, origin: WEB_ORIGIN },
    })
    expect(deleted.statusCode).toBe(204)
    expect(await voters()).toEqual([])

    // Back to the seeded members for the tests after this one.
    await db.pool.query(
      `INSERT INTO trip_members (trip_id, user_id, role)
       VALUES ($1, $2, 'planner'), ($1, $3, 'visitor')`,
      [seedTrip, aiko, tom],
    )
  })

  it('T-83-03 sort=votes orders the list and the CSV export alike, ties by title', async () => {
    await vote('PUT', owner, nara)
    await vote('PUT', planner, nara)
    await vote('PUT', visitor, fushimi)

    const list = await get(owner, `/trips/${seedTrip}/spots?sort=votes`)
    expect(list.statusCode).toBe(200)
    const titles = (list.json().spots as SpotVotes[]).map((spot) => spot.title)
    expect(titles.slice(0, 2)).toEqual(['Nara Park', 'Fushimi Inari'])
    const rest = titles.slice(2)
    expect(rest).toEqual(
      [...rest].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())),
    )

    const csv = await get(
      owner,
      `/trips/${seedTrip}/export?format=csv&sort=votes`,
    )
    expect(csv.statusCode).toBe(200)
    // A spot with several visits has one row for each.
    const rows = csv.body
      .split('\r\n')
      .slice(1)
      .flatMap((line) => titles.filter((title) => line.startsWith(title)))
    expect([...new Set(rows)]).toEqual(titles)
  })

  it('T-83-04 sends one live notice of the kind vote for each change', async () => {
    const client = await db.pool.connect()
    const notices: Array<Record<string, unknown>> = []
    client.on('notification', (message) => {
      notices.push(JSON.parse(message.payload ?? '{}'))
    })
    try {
      await client.query('LISTEN trip_events')
      await vote('PUT', visitor, fushimi)
      await vote('PUT', visitor, fushimi)
      await vote('DELETE', visitor, fushimi)
      await expect.poll(() => notices.length).toBe(2)
      expect(notices).toMatchObject(
        ['vote.add', 'vote.remove'].map((action) => ({
          resource: 'vote',
          action,
          tripId: seedTrip,
          id: fushimi,
          actorId: tom,
        })),
      )
    } finally {
      await client.query('UNLISTEN trip_events')
      client.release()
    }
  })
})
