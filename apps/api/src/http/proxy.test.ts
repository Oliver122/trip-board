import type { FastifyInstance } from 'fastify'
import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import { JoinLimiter } from '../members/limit.js'
import { RequestLimiter } from './limit.js'

describe('T-55-06 trusted proxy hops (R-55-05)', () => {
  let db: TestDatabase
  let app: FastifyInstance | undefined

  beforeAll(async () => {
    db = await createTestDatabase()
  })

  afterEach(async () => {
    await app?.close()
    app = undefined
  })

  afterAll(async () => {
    await db.pool.end()
    await db.drop()
  })

  // The signed-out limit is 3 here; join tests raise it so only the join limit bites.
  async function start(hops: string | undefined, globalLimit = 3) {
    app = await buildApp(db.pool, {
      config: loadConfig({
        DATABASE_URL: db.url,
        NODE_ENV: 'test',
        ...(hops === undefined ? {} : { TRUST_PROXY_HOPS: hops }),
      }),
      joinLimiter: new JoinLimiter(),
      limiter: new RequestLimiter(globalLimit),
    })
    return app
  }

  const join = (a: FastifyInstance, xff: string) =>
    a.inject({
      method: 'POST',
      url: '/join/ABC-1234',
      headers: { 'x-forwarded-for': xff },
    })

  const health = (a: FastifyInstance, xff: string) =>
    a.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-forwarded-for': xff },
    })

  it('T-55-06 request.ip is the last entry with one hop, whatever the client put first', async () => {
    const a = await start('1')
    a.get('/_ip', async (request) => ({ ip: request.ip }))
    const res = await a.inject({
      method: 'GET',
      url: '/_ip',
      headers: { 'x-forwarded-for': '6.6.6.6, 7.7.7.7, 203.0.113.9' },
    })
    expect(res.json()).toEqual({ ip: '203.0.113.9' })
  })

  it('T-55-06 with one hop the 11th join from one address is 429 and another address is not', async () => {
    const a = await start('1', 10_000)
    for (let i = 0; i < 10; i += 1) {
      expect((await join(a, '203.0.113.1')).statusCode).toBe(401)
    }
    expect((await join(a, '203.0.113.1')).statusCode).toBe(429)
    expect((await join(a, '203.0.113.2')).statusCode).toBe(401)
  })

  it('T-55-06 a forged extra entry in front does not give a new join limit', async () => {
    const a = await start('1', 10_000)
    for (let i = 0; i < 10; i += 1) {
      await join(a, `10.0.0.${i}, 203.0.113.1`)
    }
    expect((await join(a, '1.2.3.4, 203.0.113.1')).statusCode).toBe(429)
  })

  it('T-55-06 with one hop the signed-out limit is per address and ignores forged entries', async () => {
    const a = await start('1')
    for (let i = 0; i < 3; i += 1) {
      expect((await health(a, `10.0.0.${i}, 203.0.113.1`)).statusCode).toBe(200)
    }
    expect((await health(a, '9.9.9.9, 203.0.113.1')).statusCode).toBe(429)
    expect((await health(a, '203.0.113.2')).statusCode).toBe(200)
  })

  it('T-55-06 with 0 hops, set or not, the header is ignored', async () => {
    for (const hops of [undefined, '0']) {
      const a = await start(hops)
      for (let i = 0; i < 3; i += 1) {
        expect((await health(a, `203.0.113.${i}`)).statusCode).toBe(200)
      }
      expect((await health(a, '203.0.113.99')).statusCode).toBe(429)
      await a.close()
      app = undefined
    }
  })

  it('T-55-06 an invalid value stops the start and names the variable', () => {
    for (const bad of ['-1', 'abc', '1.5', '', ' ']) {
      expect(() =>
        loadConfig({
          DATABASE_URL: 'postgres://localhost/tripboard',
          TRUST_PROXY_HOPS: bad,
        }),
      ).toThrow(/TRUST_PROXY_HOPS/)
    }
  })

  it('T-55-06 host and protocol follow the proxy only through trusted headers', async () => {
    const a = await start('1')
    a.get('/_h', async (request) => ({
      host: request.host,
      protocol: request.protocol,
    }))
    const res = await a.inject({
      method: 'GET',
      url: '/_h',
      headers: { host: 'api:4080' },
    })
    expect(res.json()).toEqual({ host: 'api:4080', protocol: 'http' })
  })
})
