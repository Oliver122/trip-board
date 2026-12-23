import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import { ipKey } from './client-key.js'
import { RequestLimiter } from './limit.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const now = new Date('2026-06-01T00:00:00.000Z')

describe('request limit keys', () => {
  let db: TestDatabase
  let app: FastifyInstance

  beforeAll(async () => {
    db = await createTestDatabase()
  })

  afterEach(async () => {
    await app.close()
  })

  afterAll(async () => {
    await db.pool.end()
    await db.drop()
  })

  async function start(limit: number) {
    app = await buildApp(db.pool, {
      config: loadConfig({
        DATABASE_URL: db.url,
        NODE_ENV: 'test',
        WEB_ORIGIN,
      }),
      now: () => now,
      limiter: new RequestLimiter(limit),
    })
  }

  const get = (url: string, cookie?: string, ip = '203.0.113.1') =>
    app.inject({
      method: 'GET',
      url,
      remoteAddress: ip,
      headers: cookie ? { cookie } : {},
    })

  async function login(discordId: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/test/login',
      remoteAddress: '198.51.100.7',
      headers: { origin: WEB_ORIGIN },
      payload: { discordId },
    })
    return String(response.headers['set-cookie']).split(';')[0]!
  }

  const madeUp = () => `tb_session=${randomBytes(32).toString('base64url')}`

  it('T-63-01 only the live events route is excluded from the limit', async () => {
    await start(2)
    const paths = ['/me?x=/trips/a/events', '/no/such/trips/a/events']
    for (const path of paths) {
      const ip = `203.0.113.${paths.indexOf(path) + 10}`
      expect((await get(path, undefined, ip)).statusCode).not.toBe(429)
      expect((await get(path, undefined, ip)).statusCode).not.toBe(429)
      expect((await get(path, undefined, ip)).statusCode).toBe(429)
    }
    const trip = '/trips/10000000-0000-0000-0000-000000000001/events'
    for (let i = 0; i < 4; i += 1) {
      expect((await get(trip)).statusCode).toBe(401)
    }
  })

  it('T-63-02 made-up cookies count under the address', async () => {
    await start(2)
    expect((await get('/health', madeUp())).statusCode).toBe(200)
    expect((await get('/health', madeUp())).statusCode).toBe(200)
    expect((await get('/health', madeUp())).statusCode).toBe(429)
  })

  it('T-63-02 sessions of one user share a count, an expired one does not get it, the lookup writes nothing', async () => {
    await start(2)
    const first = await login('100000000000006301')
    const second = await login('100000000000006301')
    const expired = await login('100000000000006302')
    await db.pool.query(
      `UPDATE sessions SET expires_at = $1 WHERE user_id =
         (SELECT id FROM users WHERE discord_id = '100000000000006302')`,
      [new Date(now.getTime() - 1000)],
    )
    const state = () =>
      db.pool.query(
        `SELECT s.expires_at, u.last_seen_at FROM sessions s
           JOIN users u ON u.id = s.user_id ORDER BY s.id`,
      )
    const before = (await state()).rows

    // /health reads no session itself, so only the limit lookup could write.
    expect((await get('/health', first)).statusCode).toBe(200)
    expect((await get('/health', second)).statusCode).toBe(200)
    expect((await get('/health', first)).statusCode).toBe(429)
    expect((await state()).rows).toEqual(before)

    // The address has its own count, which the expired session uses.
    expect((await get('/health', expired)).statusCode).toBe(200)
    expect((await get('/health')).statusCode).toBe(200)
    expect((await get('/health', expired)).statusCode).toBe(429)
  })

  it('T-63-03 an IPv6 address counts as its /64', async () => {
    await start(2)
    expect(ipKey('2001:db8:1:2::1')).toBe(ipKey('2001:db8:1:2:ffff:1:2:3'))
    expect(ipKey('2001:db8:1:2::1')).not.toBe(ipKey('2001:db8:1:3::1'))
    expect(ipKey('::ffff:192.0.2.1')).toBe('192.0.2.1')
    expect(ipKey('192.0.2.1')).toBe('192.0.2.1')
  })
})
