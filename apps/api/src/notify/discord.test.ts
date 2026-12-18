import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig, type AppConfig } from '../config.js'
import { seedDatabase, seedIds } from '../db/seed.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import type { ObjectStorage } from '../images/storage.js'
import { OpsCounters } from '../ops/counters.js'
import {
  createDiscordNotifier,
  type DiscordNotifierOptions,
} from './discord.js'
import { startFakeBot, type FakeBot } from './fake-bot.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const TOKEN = 'bot-token-very-secret'
const { sven, aiko, tom } = seedIds.users
const { fushimi, shibuya } = seedIds.spots
const trip = seedIds.trip
const discord = {
  sven: '100000000000000001',
  aiko: '100000000000000002',
  tom: '100000000000000003',
}
const start = new Date('2026-06-15T12:00:00.000Z')
const minutes = (count: number) => new Date(start.getTime() + count * 60_000)

describe.skipIf(!process.env.DATABASE_URL)('discord notifier', () => {
  let db: TestDatabase
  let bot: FakeBot
  let config: AppConfig
  let clock: Date
  let lines: string[]
  let ops: OpsCounters
  const objects = new Map<string, Buffer>()
  const storage: ObjectStorage = {
    put: async (key, body) => void objects.set(key, body),
    delete: async (key) => void objects.delete(key),
    get: async (key) => {
      const found = objects.get(key)
      if (!found) throw new Error('storage down')
      return found
    },
    exists: async (key) => objects.has(key),
    list: async () => [...objects.keys()],
  }

  beforeAll(async () => {
    db = await createTestDatabase()
    await seedDatabase(db.pool)
    bot = await startFakeBot()
    config = loadConfig({
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      WEB_ORIGIN,
      DISCORD_API_ORIGIN: bot.origin,
      DISCORD_BOT_TOKEN: TOKEN,
    })
  })

  afterAll(async () => {
    await bot?.close()
    await db?.drop()
  })

  beforeEach(async () => {
    bot.reset()
    objects.clear()
    lines = []
    clock = start
    ops = new OpsCounters(db.pool)
    await db.pool.query(`
      DELETE FROM spot_comments;
      DELETE FROM trip_updates;
      DELETE FROM notification_sends;
      DELETE FROM images;
      DELETE FROM ops_counters;
      UPDATE users SET notify_messages = false, notify_mentions = false,
        suspended_at = NULL, locale = 'en';
    `)
    await db.pool.query(
      `INSERT INTO trip_members (trip_id, user_id, role)
       VALUES ($1, $2, 'visitor') ON CONFLICT DO NOTHING`,
      [trip, tom],
    )
  })

  function notifier(extra: Partial<DiscordNotifierOptions> = {}) {
    return createDiscordNotifier({
      pool: db.pool,
      config,
      ops,
      storage,
      now: () => clock,
      logger: (line) => lines.push(line),
      ...extra,
    })
  }

  async function turnOn(
    userId: string,
    flags: { messages?: boolean; mentions?: boolean },
  ) {
    await db.pool.query(
      'UPDATE users SET notify_messages = $2, notify_mentions = $3 WHERE id = $1',
      [userId, flags.messages ?? false, flags.mentions ?? false],
    )
  }

  async function comment(
    body: string,
    spotId: string = fushimi,
    authorId: string = aiko,
    at: Date = clock,
  ): Promise<string> {
    const result = await db.pool.query<{ id: string }>(
      `INSERT INTO spot_comments (trip_id, spot_id, author_id, body, created_at)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [trip, spotId, authorId, body, at],
    )
    return result.rows[0]!.id
  }

  async function notifyComment(
    target: ReturnType<typeof notifier>,
    commentId: string,
    mentioned: string[] = [],
    options: { spotId?: string; edit?: boolean; authorId?: string } = {},
  ) {
    target.notify({
      kind: 'comment',
      tripId: trip,
      spotId: options.spotId ?? fushimi,
      commentId,
      authorId: options.authorId ?? aiko,
      edit: options.edit ?? false,
      mentionedUserIds: mentioned,
    })
    await target.idle()
  }

  async function counters() {
    await ops.flush()
    const result = await db.pool.query<{
      sent: number
      refused: number
      failed: number
    }>(
      `SELECT COALESCE(sum(discord_dm_sent), 0)::int AS sent,
              COALESCE(sum(discord_dm_refused), 0)::int AS refused,
              COALESCE(sum(discord_dm_failed), 0)::int AS failed
         FROM ops_counters`,
    )
    return result.rows[0]!
  }

  const recipients = () => bot.messages().map((entry) => entry.recipientId)

  async function addPhoto(sortOrder: number, width: number, color: string) {
    const key = `photo-${sortOrder}`
    const bytes = await sharp({
      create: { width, height: 400, channels: 3, background: color },
    })
      .webp()
      .toBuffer()
    objects.set(key, bytes)
    await db.pool.query(
      `INSERT INTO images
         (trip_id, spot_id, storage_key, bytes, width, height, sort_order)
       VALUES ($1, $2, $3, $4, $5, 400, $6)`,
      [trip, fushimi, key, bytes.length, width, sortOrder],
    )
  }

  it('T-60-06 sends one mention DM with title, link and the marked comment', async () => {
    await turnOn(tom, { mentions: true })
    const target = notifier()
    await notifyComment(target, await comment('@tom @sven look'), [tom, sven])

    expect(bot.requests.map((entry) => entry.path)).toEqual([
      '/api/v10/users/@me/channels',
      `/api/v10/channels/9${discord.tom}/messages`,
    ])
    expect(bot.requests[0]!.payload).toEqual({ recipient_id: discord.tom })
    for (const request of bot.requests) {
      expect(request.authorization).toBe(`Bot ${TOKEN}`)
    }
    const [message] = bot.messages()
    expect(message!.content).toBe('Aiko mentioned you')
    expect(message!.embed.title).toBe('Fushimi Inari · Japan 2026')
    expect(message!.embed.url).toBe(
      `${WEB_ORIGIN}/trips/${trip}?spot=${fushimi}`,
    )
    expect(message!.embed.description).toBe('▶ **Aiko** · now\n@tom @sven look')
    expect(await counters()).toEqual({ sent: 1, refused: 0, failed: 0 })
  })

  it('T-60-09 counts refused, failed, timed out and retried DMs and logs no secret', async () => {
    await turnOn(tom, { mentions: true })
    const replies = [
      [{ status: 400, body: { code: 50007 } }],
      [{ status: 500 }],
      [{ status: 200, hang: true }],
      [{ status: 429, body: { retry_after: 1 } }],
    ]
    const target = notifier({ timeoutMs: 200 })
    for (const script of replies) {
      bot.respond = () => script.shift()
      await notifyComment(target, await comment('@tom private words'), [tom])
    }
    expect(await counters()).toEqual({ sent: 1, refused: 1, failed: 2 })
    expect(lines).toHaveLength(3)
    expect(lines.map((line) => JSON.parse(line).status)).toEqual([
      400,
      500,
      'timeout',
    ])
    for (const line of lines) {
      expect(JSON.parse(line).userId).toBe(tom)
      expect(line).not.toContain(TOKEN)
      expect(line).not.toContain('private words')
    }
  }, 15_000)

  it('T-60-09 skips a 429 that asks for more than 5 s and counts 403 as refused', async () => {
    await turnOn(tom, { mentions: true })
    const target = notifier()
    bot.respond = () => ({ status: 429, body: { retry_after: 6 } })
    await notifyComment(target, await comment('@tom'), [tom])
    expect(bot.requests).toHaveLength(1)
    bot.respond = () => ({ status: 403 })
    await notifyComment(target, await comment('@tom'), [tom])
    expect(await counters()).toEqual({ sent: 0, refused: 1, failed: 1 })
  })

  it('T-60-09 writes German for a de user, stays under 4096 characters and pings nobody', async () => {
    await turnOn(tom, { mentions: true })
    await db.pool.query(`UPDATE users SET locale = 'de' WHERE id = $1`, [tom])
    let last = ''
    for (let index = 0; index < 5; index += 1) {
      last = await comment('*'.repeat(2000), fushimi, aiko, minutes(index - 10))
    }
    await notifyComment(notifier(), last, [tom])
    const [message] = bot.messages()
    expect(message!.content).toBe('Aiko hat dich erwähnt')
    expect(message!.embed.description.length).toBeLessThan(4096)
    expect(message!.embed.description).toContain('…')
    expect(message!.payload.allowed_mentions).toEqual({ parse: [] })
  })

  it('T-60-10 without a token sends no request and counts nothing', async () => {
    await turnOn(tom, { mentions: true, messages: true })
    const target = notifier({
      config: { ...config, DISCORD_BOT_TOKEN: undefined },
    })
    await notifyComment(target, await comment('@tom'), [tom])
    expect(bot.requests).toEqual([])
    expect(await counters()).toEqual({ sent: 0, refused: 0, failed: 0 })
  })

  it('T-60-17 holds back Messages DMs for 10 minutes per thread, never mentions', async () => {
    await turnOn(sven, { messages: true })
    await turnOn(tom, { messages: true, mentions: true })
    const target = notifier()
    const step = async (
      at: number,
      body: string,
      spotId: string = fushimi,
      mentioned: string[] = [],
    ) => {
      clock = minutes(at)
      bot.reset()
      await notifyComment(target, await comment(body, spotId), mentioned, {
        spotId,
      })
      return recipients().sort()
    }
    const both = [discord.sven, discord.tom]
    expect(await step(0, 'one')).toEqual(both)
    expect(bot.messages()[0]!.content).toBe('New message from Aiko')
    expect(await step(2, 'two')).toEqual([])
    expect(await step(2, 'other spot', shibuya)).toEqual(both)
    expect(await step(11, 'three')).toEqual(both)
    expect(await step(12, '@tom', fushimi, [tom])).toEqual([discord.tom])
    expect(bot.messages()[0]!.content).toBe('Aiko mentioned you')
    // The mention did not restart tom's window, and skips counted nothing.
    expect(await step(22, 'four')).toEqual(both)
    expect(await counters()).toEqual({ sent: 9, refused: 0, failed: 0 })
  })

  it('T-60-17 leaves out the author, suspended and removed members, and edits', async () => {
    for (const user of [sven, aiko, tom]) {
      await turnOn(user, { messages: true, mentions: true })
    }
    const target = notifier()
    await notifyComment(target, await comment('edited'), [], { edit: true })
    expect(bot.requests).toEqual([])

    await db.pool.query('UPDATE users SET suspended_at = now() WHERE id = $1', [
      sven,
    ])
    await db.pool.query(
      'DELETE FROM trip_members WHERE trip_id = $1 AND user_id = $2',
      [trip, tom],
    )
    await notifyComment(target, await comment('@sven @tom'), [sven, tom, aiko])
    expect(bot.requests).toEqual([])
  })

  it('T-60-07 an edit DMs only the newly mentioned members it is given', async () => {
    await turnOn(sven, { mentions: true, messages: true })
    await turnOn(tom, { mentions: true, messages: true })
    const id = await comment('@tom @sven')
    await notifyComment(notifier(), id, [sven], { edit: true })
    expect(recipients()).toEqual([discord.sven])
  })

  it('T-60-18 attaches the first photo, the kind colour and the last 5 comments', async () => {
    await turnOn(tom, { mentions: true })
    await addPhoto(2, 300, '#00ff00')
    await addPhoto(0, 1600, '#ff0000')
    await addPhoto(1, 300, '#0000ff')
    let last = ''
    for (let index = 1; index <= 7; index += 1) {
      last = await comment(
        `comment ${index}`,
        fushimi,
        aiko,
        minutes(index - 7),
      )
    }
    await notifyComment(notifier(), last, [tom])

    const [message] = bot.messages()
    expect(message!.file?.name).toBe('spot.webp')
    expect(message!.file!.bytes.length).toBeLessThanOrEqual(1024 * 1024)
    const { data, info } = await sharp(message!.file!.bytes)
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(info.width).toBe(800)
    expect(data[0]).toBeGreaterThan(200)
    expect(data[2]).toBeLessThan(60)
    expect(message!.embed.image).toEqual({ url: 'attachment://spot.webp' })

    const kind = await db.pool.query<{ color: string }>(
      `SELECT k.color FROM spot_kind_links l
         JOIN spot_kinds k ON k.id = l.kind_id
        WHERE l.spot_id = $1 ORDER BY k.sort_order, k.created_at, k.id LIMIT 1`,
      [fushimi],
    )
    expect(message!.embed.color).toBe(
      Number.parseInt(kind.rows[0]!.color.slice(1), 16),
    )
    expect(message!.embed.url).toBe(
      `${WEB_ORIGIN}/trips/${trip}?spot=${fushimi}`,
    )
    const description = message!.embed.description
    expect(description.match(/comment \d/g)).toEqual(
      [3, 4, 5, 6, 7].map((index) => `comment ${index}`),
    )
    expect(description.match(/▶/g)).toHaveLength(1)
    expect(description).toContain('▶ **Aiko** · now\ncomment 7')
  })

  it('T-60-18 keeps a photo of incompressible noise under 1 MB', async () => {
    await turnOn(tom, { mentions: true })
    const bytes = await sharp(randomBytes(2048 * 2048 * 3), {
      raw: { width: 2048, height: 2048, channels: 3 },
    })
      .webp({ quality: 100 })
      .toBuffer()
    objects.set('noise', bytes)
    await db.pool.query(
      `INSERT INTO images
         (trip_id, spot_id, storage_key, bytes, width, height)
       VALUES ($1, $2, 'noise', $3, 2048, 2048)`,
      [trip, fushimi, bytes.length],
    )
    await notifyComment(notifier(), await comment('@tom'), [tom])
    const { file } = bot.messages()[0]!
    expect(file!.bytes.length).toBeLessThanOrEqual(1024 * 1024)
    expect((await sharp(file!.bytes).metadata()).width).toBeLessThanOrEqual(800)
  })

  it('T-60-18 sends no attachment without a photo or when reading it fails', async () => {
    await turnOn(tom, { mentions: true })
    const target = notifier()
    await notifyComment(target, await comment('@tom'), [tom])
    await addPhoto(0, 300, '#ff0000')
    objects.clear()
    await notifyComment(target, await comment('@tom'), [tom])
    const messages = bot.messages()
    expect(messages).toHaveLength(2)
    for (const message of messages) {
      expect(message.file).toBeNull()
      expect(message.embed.image).toBeUndefined()
    }
    expect(await counters()).toEqual({ sent: 2, refused: 0, failed: 0 })
  })

  it('T-60-18 an update DM links the news and shows the last 3 updates', async () => {
    await turnOn(tom, { messages: true })
    await addPhoto(0, 300, '#ff0000')
    let last = ''
    for (let index = 1; index <= 4; index += 1) {
      const result = await db.pool.query<{ id: string }>(
        `INSERT INTO trip_updates (trip_id, author_id, body, created_at)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [trip, aiko, `update ${index}`, minutes(index - 4)],
      )
      last = result.rows[0]!.id
    }
    const target = notifier()
    target.notify({
      kind: 'update',
      tripId: trip,
      updateId: last,
      authorId: aiko,
      mentionedUserIds: [],
    })
    await target.idle()

    const [message] = bot.messages()
    expect(message!.content).toBe('New message from Aiko in an update')
    expect(message!.embed.title).toBe('Updates · Japan 2026')
    expect(message!.embed.url).toBe(`${WEB_ORIGIN}/trips/${trip}?news=1`)
    expect(message!.embed.description.match(/update \d/g)).toEqual([
      'update 2',
      'update 3',
      'update 4',
    ])
    expect(message!.file).toBeNull()
    const sends = await db.pool.query(
      'SELECT thread_key, spot_id FROM notification_sends',
    )
    expect(sends.rows).toEqual([
      { thread_key: `updates:${trip}`, spot_id: null },
    ])
  })

  describe('through the comment routes', () => {
    async function build() {
      const target = notifier({ timeoutMs: 6000, now: () => new Date() })
      const own = await buildApp(db.pool, { config, notifier: target })
      return { own, target }
    }

    async function login(on: FastifyInstance, discordId: string) {
      const response = await on.inject({
        method: 'POST',
        url: '/test/login',
        headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
        payload: { discordId },
      })
      expect(response.statusCode).toBe(200)
      const cookie = response.cookies.find((c) => c.name === 'tb_session')
      return {
        cookie: `tb_session=${cookie!.value}`,
        origin: WEB_ORIGIN,
        'content-type': 'application/json',
      }
    }

    async function write(
      on: FastifyInstance,
      method: 'POST' | 'PATCH',
      url: string,
      body: string,
    ) {
      return on.inject({
        method,
        url,
        headers: await login(on, discord.aiko),
        payload: { body },
      })
    }

    it('T-60-06 a posted comment DMs the mentioned member who opted in', async () => {
      await turnOn(tom, { mentions: true })
      const { own, target } = await build()
      const response = await write(
        own,
        'POST',
        `/spots/${fushimi}/comments`,
        '@tom @sven @nobody @aiko look',
      )
      expect(response.statusCode).toBe(201)
      await target.idle()
      expect(recipients()).toEqual([discord.tom])
      expect(bot.messages()[0]!.embed.description).toContain('▶ **Aiko**')
      await own.close()
    })

    it('T-60-07 an edit DMs the newly mentioned only; 12 mentions send 10', async () => {
      await turnOn(tom, { mentions: true })
      await turnOn(sven, { mentions: true })
      const { own, target } = await build()
      const created = await write(
        own,
        'POST',
        `/spots/${fushimi}/comments`,
        '@tom hi',
      )
      await target.idle()
      bot.reset()
      const edited = await write(
        own,
        'PATCH',
        `/comments/${created.json().id}`,
        '@tom @sven hi',
      )
      expect(edited.statusCode).toBe(200)
      await target.idle()
      expect(recipients()).toEqual([discord.sven])

      const names = Array.from({ length: 12 }, (_, index) => `many${index}`)
      await db.pool.query(
        `WITH added AS (
           INSERT INTO users (discord_id, username, notify_mentions)
           SELECT '2000000000000000' || (10 + i), 'many' || i, true
             FROM generate_series(0, 11) AS i
           RETURNING id)
         INSERT INTO trip_members (trip_id, user_id, role)
         SELECT $1, id, 'visitor' FROM added`,
        [trip],
      )
      bot.reset()
      await write(
        own,
        'POST',
        `/spots/${fushimi}/comments`,
        names.map((name) => `@${name}`).join(' '),
      )
      await target.idle()
      expect(bot.messages()).toHaveLength(10)
      await db.pool.query(`DELETE FROM users WHERE username LIKE 'many%'`)
      await own.close()
    })

    it('T-60-09 a comment answers 201 in under 1 s while Discord hangs', async () => {
      await turnOn(tom, { mentions: true })
      const target = notifier({ timeoutMs: 1500 })
      const own = await buildApp(db.pool, { config, notifier: target })
      const headers = await login(own, discord.aiko)
      bot.respond = () => ({ status: 200, hang: true })
      const before = performance.now()
      const response = await own.inject({
        method: 'POST',
        url: `/spots/${fushimi}/comments`,
        headers,
        payload: { body: '@tom' },
      })
      expect(response.statusCode).toBe(201)
      expect(performance.now() - before).toBeLessThan(1000)
      await target.idle()
      expect(await counters()).toEqual({ sent: 0, refused: 0, failed: 1 })
      await own.close()
    })

    it('T-60-09 the app’s own notifier counts into ops_counters on shutdown', async () => {
      await turnOn(tom, { mentions: true })
      const own = await buildApp(db.pool, { config })
      await write(own, 'POST', `/spots/${fushimi}/comments`, '@tom')
      await own.close()
      expect(await counters()).toEqual({ sent: 1, refused: 0, failed: 0 })
    })
  })
})
