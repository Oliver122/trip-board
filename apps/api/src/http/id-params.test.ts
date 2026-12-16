import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const GOOD = '00000000-0000-4000-8000-000000000000'
const BAD = 'not-a-uuid'

type Row = { route: string; params: Record<string, string>; key: string }

// Member, invite and kind routes with the field key each answers with.
const rows: Row[] = [
  { route: 'GET /trips/:id/members', params: { id: BAD }, key: 'id' },
  { route: 'GET /trips/:id/invites', params: { id: BAD }, key: 'id' },
  { route: 'POST /trips/:id/invites', params: { id: BAD }, key: 'id' },
  { route: 'POST /trips/:id/leave', params: { id: BAD }, key: 'id' },
  { route: 'POST /trips/:id/transfer', params: { id: BAD }, key: 'id' },
  { route: 'DELETE /invites/:id', params: { id: BAD }, key: 'id' },
  ...(['PATCH', 'DELETE'] as const).flatMap((method) => [
    {
      route: `${method} /trips/:id/members/:userId`,
      params: { id: BAD, userId: GOOD },
      key: 'id',
    },
    {
      route: `${method} /trips/:id/members/:userId`,
      params: { id: GOOD, userId: BAD },
      key: 'id',
    },
  ]),
  { route: 'GET /trips/:id/kinds', params: { id: BAD }, key: 'id' },
  { route: 'POST /trips/:id/kinds', params: { id: BAD }, key: 'id' },
  { route: 'PUT /trips/:id/kinds/order', params: { id: BAD }, key: 'id' },
  {
    route: 'POST /trips/:id/kind-limit-requests',
    params: { id: BAD },
    key: 'id',
  },
  {
    route: 'GET /trips/:id/kind-limit-requests/latest',
    params: { id: BAD },
    key: 'id',
  },
  ...(['PATCH', 'DELETE'] as const).flatMap((method) => [
    {
      route: `${method} /trips/:id/kinds/:kindId`,
      params: { id: BAD, kindId: GOOD },
      key: 'id',
    },
    {
      route: `${method} /trips/:id/kinds/:kindId`,
      params: { id: GOOD, kindId: BAD },
      key: 'kindId',
    },
    {
      route: `${method} /trips/:id/kinds/:kindId`,
      params: { id: BAD, kindId: BAD },
      key: 'id',
    },
  ]),
]

describe('id parameters of member, invite and kind routes', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let cookie: string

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
    const login = await app.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
      payload: { discordId: '100000000000005306' },
    })
    expect(login.statusCode).toBe(200)
    cookie = sessionCookie(login)
  })

  afterAll(async () => {
    await app.close()
    await db.pool.end()
    await db.drop()
  })

  function url(route: string, params: Record<string, string>) {
    return (route.split(' ')[1] ?? '').replace(
      /:(\w+)/g,
      (_, key: string) => params[key] ?? '',
    )
  }

  function send(
    row: Row,
    headers: Record<string, string>,
  ): Promise<LightMyRequestResponse> {
    const method = row.route.split(' ')[0] ?? 'GET'
    return app.inject({
      method: method as 'GET',
      url: url(row.route, row.params),
      headers: { ...headers, 'content-type': 'application/json' },
      payload: method === 'GET' ? undefined : {},
    })
  }

  it('T-53-06 answers 400 with the full body naming the bad key', async () => {
    for (const row of rows) {
      const write = !row.route.startsWith('GET')
      const response = await send(row, {
        cookie,
        ...(write ? { origin: WEB_ORIGIN } : {}),
      })
      const label = `${row.route} ${JSON.stringify(row.params)}`
      expect(response.statusCode, label).toBe(400)
      expect(response.json(), label).toEqual({
        error: 'invalid_request',
        fields: { [row.key]: 'invalid' },
      })
    }
  })

  it('T-53-06 checks the session before the id', async () => {
    for (const row of rows) {
      const response = await send(row, { origin: WEB_ORIGIN })
      const label = `${row.route} ${JSON.stringify(row.params)}`
      expect(response.statusCode, label).toBe(401)
      expect(response.json(), label).toEqual({ error: 'unauthenticated' })
    }
  })

  it('T-53-06 checks the origin before the id on writes', async () => {
    for (const row of rows.filter((r) => !r.route.startsWith('GET'))) {
      const response = await send(row, {
        cookie,
        origin: 'https://evil.example',
      })
      const label = `${row.route} ${JSON.stringify(row.params)}`
      expect(response.statusCode, label).toBe(403)
      expect(response.json(), label).toEqual({ error: 'forbidden_origin' })
    }
  })

  it('T-53-06 answers 400 for a malformed moveTo of a kind delete', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/trips/${GOOD}/kinds/${GOOD}?moveTo=${BAD}`,
      headers: { cookie, origin: WEB_ORIGIN },
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({
      error: 'invalid_request',
      fields: { moveTo: 'invalid' },
    })
  })
})

function sessionCookie(response: LightMyRequestResponse): string {
  const raw = response.headers['set-cookie']
  const first = Array.isArray(raw) ? raw[0] : raw
  return (first ?? '').split(';')[0] ?? ''
}
