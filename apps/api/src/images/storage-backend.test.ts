import type { S3Client } from '@aws-sdk/client-s3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../config.js'
import {
  createStorageProbe,
  endpointHost,
  storageProvider,
} from './storage-backend.js'

const config = loadConfig({
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  NODE_ENV: 'test',
  WEB_ORIGIN: 'http://127.0.0.1:5180',
})

describe('storage backend', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    ['https://s3.eu-central-003.backblazeb2.com', 'b2'],
    ['https://abc123.r2.cloudflarestorage.com', 'r2'],
    ['https://s3.eu-west-1.amazonaws.com', 'aws'],
    ['http://localhost:9000', 'minio'],
    ['http://127.0.0.1:9000', 'minio'],
    ['http://[::1]:9000', 'minio'],
    ['http://minio:9000', 'minio'],
    ['https://s3.example.org', 's3'],
    ['https://backblazeb2.com.example.org', 's3'],
  ])('T-59-03 reads the provider of %s as %s', (endpoint, provider) => {
    expect(storageProvider(endpoint)).toBe(provider)
  })

  it.each([
    ['https://user:pw@host:9000/path?x=1', 'host:9000'],
    ['http://[::1]:9000/', '[::1]:9000'],
    ['https://s3.example.org/bucket', 's3.example.org'],
  ])('T-59-03 keeps only host and port of %s', (endpoint, host) => {
    expect(endpointHost(endpoint)).toBe(host)
  })

  it('T-59-04 gives up after 5 s with TimeoutError', async () => {
    vi.useFakeTimers()
    const send = (_command: object, options: { abortSignal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        options.abortSignal.addEventListener('abort', () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        )
      })
    const probe = createStorageProbe(config, {
      client: { send: send as unknown as S3Client['send'] },
    })
    const result = probe.check()
    await vi.advanceTimersByTimeAsync(5000)
    expect(await result).toMatchObject({
      reachable: false,
      latencyMs: null,
      error: 'TimeoutError',
    })
  })
})
