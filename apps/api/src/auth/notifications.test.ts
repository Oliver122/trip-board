import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig } from '../config.js'
import { seedDatabase, seedIds } from '../db/seed.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const ids = {
  sven: '100000000000000001',
  aiko: '100000000000000002',
  tom: '100000000000000003',
  outsider: '900000000000000009',
}
const token = 'fake-bot-token-60-secret'

describe('notification switches', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let withToken: FastifyInstance

  beforeAll(async () => {
    db = await createTestDatabase()
    await seedDatabase(db.pool)
    const env = { DATABASE_URL: db.url, NODE_ENV: 'test', WEB_ORIGIN } as const
    app = await buildApp(db.pool, { config: loadConfig(env) })
    withToken = await buildApp(db.pool, {
      config: loadConfig({
        ...env,
        DISCORD_BOT_TOKEN: token,
        DISCORD_API_ORIGIN: 'http://127.0.0.1:1',
      }),
    })
  })

  afterAll(async () => {
    await app.close()
    await withToken.close()
    await db.pool.end()
    await db.drop()
  })

  beforeEach(async () => {
    await db.pool.query(`
      UPDATE users SET notify_messages = false, notify_mentions = false, locale = 'en';
      DELETE FROM activity_events
      WHERE action IN ('user.notifications_update', 'user.locale_update');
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

  async function events() {
    const result = await db.pool.query<{ action: string; metadata: object }>(
      `SELECT action, metadata FROM activity_events
       WHERE action IN ('user.notifications_update', 'user.locale_update')
       ORDER BY action, metadata->>'kind'`,
    )
    return result.rows
  }

  async function flags(discordId: string) {
    const result = await db.pool.query(
      `SELECT notify_messages, notify_mentions FROM users WHERE discord_id = $1`,
      [discordId],
    )
    return result.rows[0]
  }

  const off = { notifyMessages: false, notifyMentions: false }

  it('T-60-03 has both switches off for existing and new users', async () => {
    for (const id of [ids.tom, ids.outsider]) {
      const me = await get('/me', await login(id))
      expect(me.statusCode).toBe(200)
      expect(me.json()).toMatchObject({
        ...off,
        discordNotificationsAvailable: false,
      })
    }
  })

  it('T-60-03 discordNotificationsAvailable follows the token', async () => {
    const cookie = await login(ids.tom, withToken)
    const me = await get('/me', cookie, withToken)
    expect(me.json().discordNotificationsAvailable).toBe(true)
  })

  it('T-60-03 stores one flag and records one event per change', async () => {
    const cookie = await login(ids.tom)
    const one = await send('PATCH', '/me', cookie, { notifyMentions: true })
    expect(one.statusCode).toBe(200)
    expect(one.json()).toMatchObject({
      notifyMessages: false,
      notifyMentions: true,
    })
    expect(await flags(ids.tom)).toEqual({
      notify_messages: false,
      notify_mentions: true,
    })
    const mentions = {
      action: 'user.notifications_update',
      metadata: { kind: 'mentions', enabled: true },
    }
    expect(await events()).toEqual([mentions])

    // An unchanged value records nothing.
    await send('PATCH', '/me', cookie, { notifyMentions: true })
    expect(await events()).toEqual([mentions])
  })

  it('T-60-03 setting both records two events', async () => {
    const cookie = await login(ids.tom)
    await send('PATCH', '/me', cookie, {
      notifyMessages: true,
      notifyMentions: true,
    })
    expect((await events()).map((event) => event.metadata)).toEqual([
      { kind: 'mentions', enabled: true },
      { kind: 'messages', enabled: true },
    ])
  })

  it('T-60-03 rejects bad bodies with 400 and stores nothing', async () => {
    const cookie = await login(ids.tom)
    for (const body of [
      { notifyMessages: 'yes' },
      {},
      { notifyMentions: true, appRole: 'admin' },
    ]) {
      const response = await send('PATCH', '/me', cookie, body)
      expect(response.statusCode).toBe(400)
    }
    expect(await flags(ids.tom)).toEqual({
      notify_messages: false,
      notify_mentions: false,
    })
    expect(await events()).toEqual([])
  })

  it('T-60-03 keeps {locale} alone working as before', async () => {
    const cookie = await login(ids.tom)
    const response = await send('PATCH', '/me', cookie, { locale: 'de' })
    expect(response.json()).toMatchObject({ locale: 'de', ...off })
    expect(await events()).toEqual([
      { action: 'user.locale_update', metadata: { locale: 'de' } },
    ])
  })

  it('T-60-03 answers 401 without a session and 403 for a foreign origin', async () => {
    const anonymous = await send('PATCH', '/me', '', { notifyMentions: true })
    expect(anonymous.statusCode).toBe(401)
    expect((await get('/me', '')).statusCode).toBe(401)
    const foreign = await app.inject({
      method: 'PATCH',
      url: '/me',
      headers: { cookie: await login(ids.tom), origin: 'http://evil.test' },
      payload: { notifyMentions: true },
    })
    expect(foreign.statusCode).toBe(403)
  })

  it('T-60-10 never puts the bot token in a reply', async () => {
    const cookie = await login(ids.sven, withToken)
    for (const url of ['/me', '/admin/settings', '/admin/ops']) {
      const response = await get(url, cookie, withToken)
      expect(response.statusCode, url).toBe(200)
      expect(response.body).not.toContain(token)
    }
    const patched = await send(
      'PATCH',
      '/me',
      cookie,
      { notifyMentions: true },
      withToken,
    )
    expect(patched.statusCode).toBe(200)
    expect(patched.body).not.toContain(token)
    expect(seedIds.users.sven).toBe(patched.json().id)
  })
})
