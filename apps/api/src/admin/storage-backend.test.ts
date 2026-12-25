import { HeadBucketCommand, type S3Client } from '@aws-sdk/client-s3'
import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { loadConfig, type AppConfig } from '../config.js'
import { testBucket } from '../images/test-bucket.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import { createStorageProbe } from '../images/storage-backend.js'
import { createTestStorage } from '../images/test-storage.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'
const url = '/admin/storage/backend'

// G-3: success, 401 and the wrong role are tested. The route takes no input and
// names no record, so there is no 400 or 404 case of its own.
describe('admin storage backend', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let config: AppConfig
  let sven: string
  let tom: string

  beforeAll(async () => {
    db = await createTestDatabase()
    config = loadConfig({
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      WEB_ORIGIN,
      S3_BUCKET: testBucket('tripboard-test'),
      S3_ACCESS_KEY: 'tripboard',
      S3_SECRET_KEY: 'tripboard-secret',
    })
    // Makes sure the bucket exists.
    await createTestStorage(config, import.meta.url).list()
    app = await buildApp(db.pool, { config })
    sven = await login(app, '100000000000005901')
    tom = await login(app, '100000000000005902')
    await db.pool.query(
      `UPDATE users SET app_role = 'admin' WHERE discord_id = $1`,
      ['100000000000005901'],
    )
  })

  afterAll(async () => {
    await app?.close()
    await db?.pool.end()
    await db?.drop()
  })

  it('T-59-04 is refused without a session and for a normal user', async () => {
    const anonymous = await app.inject({ method: 'GET', url })
    expect(anonymous.statusCode).toBe(401)
    // C-ADMIN-01: a normal user gets 404, so the admin area is not revealed.
    expect((await get(app, tom)).statusCode).toBe(404)
  })

  it('T-59-04 reports MinIO as reachable and shows no key', async () => {
    const response = await get(app, sven)
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({
      provider: 'minio',
      endpointHost: 'localhost:9000',
      bucket: config.S3_BUCKET,
      region: 'us-east-1',
      reachable: true,
      latencyMs: expect.any(Number),
      error: null,
    })
    // The bucket name starts with the access key here, so compare whole values.
    expect(Object.values(response.json())).not.toContain(config.S3_ACCESS_KEY)
    expect(response.body).not.toContain(config.S3_SECRET_KEY)
  })

  it('T-59-04 reports a bucket that does not exist', async () => {
    const missing = { ...config, S3_BUCKET: 't59-does-not-exist' }
    const body = await ask(createStorageProbe(missing))
    expect(body).toMatchObject({ reachable: false, latencyMs: null })
    expect(['NoSuchBucket', 'NotFound']).toContain(body.error)
  })

  it('T-59-04 counts a refusal as reachable', async () => {
    const send = async () => {
      throw Object.assign(new Error('no'), { name: 'AccessDenied' })
    }
    const body = await ask(
      createStorageProbe(config, {
        client: { send: send as unknown as S3Client['send'] },
      }),
    )
    expect(body).toMatchObject({ reachable: true, error: 'AccessDenied' })
    expect(body.latencyMs).toEqual(expect.any(Number))
  })

  it('T-59-04 asks the bucket once in 30 s', async () => {
    let now = 0
    let heads = 0
    const send = async (command: object) => {
      if (command instanceof HeadBucketCommand) heads += 1
      return {}
    }
    const probe = createStorageProbe(config, {
      client: { send: send as unknown as S3Client['send'] },
      clock: () => now,
    })
    const cachedApp = await buildApp(db.pool, { config, storageProbe: probe })
    try {
      await Promise.all([get(cachedApp, sven), get(cachedApp, sven)])
      now = 29_999
      await get(cachedApp, sven)
      expect(heads).toBe(1)
      now = 30_000
      await get(cachedApp, sven)
      expect(heads).toBe(2)
    } finally {
      await cachedApp.close()
    }
  })

  async function ask(probe: ReturnType<typeof createStorageProbe>) {
    const other = await buildApp(db.pool, { config, storageProbe: probe })
    try {
      const response = await get(other, sven)
      expect(response.statusCode).toBe(200)
      return response.json()
    } finally {
      await other.close()
    }
  }
})

function get(app: FastifyInstance, cookie: string) {
  return app.inject({ method: 'GET', url, headers: { cookie } })
}

async function login(app: FastifyInstance, discordId: string) {
  const response: LightMyRequestResponse = await app.inject({
    method: 'POST',
    url: '/test/login',
    headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
    payload: { discordId },
  })
  expect(response.statusCode).toBe(200)
  const session = response.cookies.find((c) => c.name === 'tb_session')
  return `tb_session=${session?.value ?? ''}`
}
