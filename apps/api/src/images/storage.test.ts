import { randomUUID } from 'node:crypto'
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../config.js'
import { createS3Storage, s3ClientConfig } from './storage.js'

describe('s3 timeouts', () => {
  const config = loadConfig({
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    NODE_ENV: 'test',
    WEB_ORIGIN: 'http://127.0.0.1:5180',
  })

  it('T-44-05 configures a 3 s connection and 15 s request timeout', async () => {
    const client = new S3Client(s3ClientConfig(config))
    // The plain object becomes a NodeHttpHandler; read what it resolved to.
    const handler = client.config.requestHandler as unknown as {
      configProvider: Promise<{
        connectionTimeout?: number
        requestTimeout?: number
        throwOnRequestTimeout?: boolean
      }>
    }
    expect(await handler.configProvider).toMatchObject({
      connectionTimeout: 3000,
      requestTimeout: 15000,
      throwOnRequestTimeout: true,
    })
    expect(() => createS3Storage(config)).not.toThrow()
  })
})

const base = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  WEB_ORIGIN: 'http://127.0.0.1:5180',
}

describe('bucket check', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const testConfig = loadConfig({ ...base, NODE_ENV: 'test' })
  const productionConfig = loadConfig({
    ...base,
    NODE_ENV: 'production',
    DISCORD_CLIENT_ID: 'id',
    DISCORD_CLIENT_SECRET: 'secret',
    AUTH_SECRET: 'test-auth-secret-value',
    S3_ENDPOINT: 'https://s3.example.org',
    S3_BUCKET: 'photos-vault',
    S3_ACCESS_KEY: 'access-key-value',
    S3_SECRET_KEY: 'secret-key-value',
  })

  it('T-59-01 does not create a bucket that answers', async () => {
    const s3 = fakeS3()
    const storage = createS3Storage(testConfig, { client: s3.client })
    await Promise.all([
      storage.put('a', Buffer.from('a')),
      storage.put('b', Buffer.from('b')),
    ])
    expect(s3.count(HeadBucketCommand)).toBe(1)
    expect(s3.count(CreateBucketCommand)).toBe(0)
    expect(s3.count(PutObjectCommand)).toBe(2)
  })

  it.each(['NotFound', 'NoSuchBucket'])(
    'T-59-01 creates a missing bucket outside production (%s)',
    async (name) => {
      const s3 = fakeS3(s3Error(name, 404))
      const storage = createS3Storage(testConfig, { client: s3.client })
      await storage.put('a', Buffer.from('a'))
      await storage.put('b', Buffer.from('b'))
      expect(s3.count(CreateBucketCommand)).toBe(1)
      expect(s3.count(PutObjectCommand)).toBe(2)
    },
  )

  it('T-59-01 names a missing bucket in production, without keys', async () => {
    const s3 = fakeS3(s3Error('NotFound', 404))
    const storage = createS3Storage(productionConfig, { client: s3.client })
    const error = await storage
      .put('a', Buffer.from('a'))
      .catch((caught: unknown) => caught as Error)
    expect(error?.message).toContain('photos-vault')
    expect(error?.message).not.toContain('access-key-value')
    expect(error?.message).not.toContain('secret-key-value')
    expect(s3.count(CreateBucketCommand)).toBe(0)
    expect(s3.count(PutObjectCommand)).toBe(0)
  })

  it.each([
    ['AccessDenied', 403],
    ['Forbidden', 403],
  ])(
    'T-59-01 warns once and continues when refused (%s)',
    async (name, status) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const s3 = fakeS3(s3Error(name, status))
      const storage = createS3Storage(productionConfig, { client: s3.client })
      await storage.put('a', Buffer.from('a'))
      await storage.put('b', Buffer.from('b'))
      expect(s3.count(HeadBucketCommand)).toBe(1)
      expect(s3.count(PutObjectCommand)).toBe(2)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]?.[0]).toContain('photos-vault')
    },
  )

  it('T-59-01 throws a network error and checks again next time', async () => {
    const s3 = fakeS3(s3Error('TimeoutError'))
    const storage = createS3Storage(testConfig, { client: s3.client })
    await expect(storage.put('a', Buffer.from('a'))).rejects.toThrow(
      'TimeoutError',
    )
    expect(s3.count(PutObjectCommand)).toBe(0)
    await storage.put('a', Buffer.from('a'))
    expect(s3.count(HeadBucketCommand)).toBe(2)
    expect(s3.count(PutObjectCommand)).toBe(1)
  })
})

describe('bucket check against MinIO', () => {
  const bucket = `t59-${randomUUID()}`
  const config = loadConfig({ ...base, NODE_ENV: 'test', S3_BUCKET: bucket })
  const client = new S3Client(s3ClientConfig(config))

  it('T-59-02 creates a fresh bucket and round-trips a photo', async () => {
    expect(s3ClientConfig(config)).toMatchObject({
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    })
    const head = () => client.send(new HeadBucketCommand({ Bucket: bucket }))
    await expect(head()).rejects.toMatchObject({ name: 'NotFound' })

    const storage = createS3Storage(config)
    const photo = Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256))
    try {
      await storage.put('photo.webp', photo)
      await expect(head()).resolves.toBeDefined()
      expect((await storage.get('photo.webp')).equals(photo)).toBe(true)
      await storage.delete('photo.webp')
      expect(await storage.exists('photo.webp')).toBe(false)
    } finally {
      await storage.delete('photo.webp').catch(() => {})
      await client
        .send(new DeleteBucketCommand({ Bucket: bucket }))
        .catch(() => {})
    }
  })
})

function s3Error(name: string, httpStatusCode?: number): Error {
  return Object.assign(new Error(name), {
    name,
    $metadata: { httpStatusCode },
  })
}

/** Records every command; the first `HeadBucket` fails with `headError`. */
function fakeS3(headError?: Error) {
  const sent: object[] = []
  let failure = headError
  const send = async (command: object) => {
    sent.push(command)
    if (command instanceof HeadBucketCommand && failure) {
      const error = failure
      failure = undefined
      throw error
    }
    return {}
  }
  return {
    client: { send: send as unknown as S3Client['send'] },
    count: (type: new (...args: never[]) => object) =>
      sent.filter((command) => command instanceof type).length,
  }
}
