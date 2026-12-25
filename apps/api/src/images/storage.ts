import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3'
import type { AppConfig } from '../config.js'

export type ObjectStorage = {
  /** `contentType` defaults to WebP, the type of the 2048 px file. */
  put(key: string, body: Buffer, contentType?: string): Promise<void>
  delete(key: string): Promise<void>
  get(key: string): Promise<Buffer>
  exists(key: string): Promise<boolean>
  list(): Promise<string[]>
}

/** R-44-05: connect 3 s, request 15 s (uploads of large blobs). */
const s3Timeouts = {
  connectionTimeout: 3000,
  requestTimeout: 15000,
  // Without this the handler only logs a warning when the timeout passes.
  throwOnRequestTimeout: true,
}

export function s3ClientConfig(config: AppConfig): S3ClientConfig {
  return {
    region: config.S3_REGION,
    endpoint: config.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY,
      secretAccessKey: config.S3_SECRET_KEY,
    },
    requestHandler: { ...s3Timeouts },
    // R-59-02: no CRC32 unless an operation demands it; some S3-compatible
    // services reject the SDK's WHEN_SUPPORTED default.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  }
}

type S3StorageOptions = {
  /** R-48-01: every key lives under this prefix; list() strips it again. */
  prefix?: string
  /** Replaces the S3 client in unit tests. */
  client?: Pick<S3Client, 'send'>
}

export function createS3Storage(
  config: AppConfig,
  options: S3StorageOptions = {},
): ObjectStorage {
  const prefix = options.prefix ?? ''
  const client = options.client ?? new S3Client(s3ClientConfig(config))
  const bucket = config.S3_BUCKET
  let ready: Promise<void> | undefined

  /** R-59-01: checks the bucket once; only a failed check is tried again. */
  function ensureBucket(): Promise<void> {
    ready ??= checkBucket().catch((error: unknown) => {
      ready = undefined
      throw error
    })
    return ready
  }

  async function checkBucket(): Promise<void> {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }))
    } catch (error) {
      // A bucket-limited key may lack the right to ask; the put or get that
      // follows shows the real error.
      if (isDenied(error)) {
        console.warn(
          JSON.stringify({
            level: 'warn',
            msg: 's3 bucket check denied, continuing',
            bucket,
          }),
        )
        return
      }
      if (!isMissingBucket(error)) throw error
      if (config.NODE_ENV === 'production') {
        throw new Error(
          `S3 bucket "${bucket}" does not exist. Create it first (docs/S3_STORAGE.md).`,
        )
      }
      await createBucket()
    }
  }

  async function createBucket(): Promise<void> {
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }))
    } catch (error) {
      if (!bucketExists(error)) throw error
    }
  }

  return {
    async put(key, body, contentType = 'image/webp') {
      await ensureBucket()
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: prefix + key,
          Body: body,
          ContentType: contentType,
        }),
      )
    },
    async delete(key) {
      await ensureBucket()
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: prefix + key,
        }),
      )
    },
    async get(key) {
      await ensureBucket()
      const result = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: prefix + key }),
      )
      if (!result.Body) throw new Error('empty object')
      return Buffer.from(await result.Body.transformToByteArray())
    },
    async exists(key) {
      await ensureBucket()
      try {
        await client.send(
          new HeadObjectCommand({ Bucket: bucket, Key: prefix + key }),
        )
        return true
      } catch (error) {
        if (isMissing(error)) return false
        throw error
      }
    },
    async list() {
      await ensureBucket()
      const keys: string[] = []
      let token: string | undefined
      do {
        const page = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix || undefined,
            ContinuationToken: token,
          }),
        )
        for (const item of page.Contents ?? []) {
          if (item.Key) keys.push(item.Key.slice(prefix.length))
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined
      } while (token)
      return keys
    },
  }
}

function bucketExists(error: unknown): boolean {
  const name = errorName(error)
  return name === 'BucketAlreadyOwnedByYou' || name === 'BucketAlreadyExists'
}

function isMissing(error: unknown): boolean {
  const name = errorName(error)
  return name === 'NotFound' || name === 'NoSuchKey'
}

/** A `HEAD` reply has no body, so the status is as telling as the name. */
export function isDenied(error: unknown): boolean {
  return errorName(error) === 'AccessDenied' || errorStatus(error) === 403
}

function isMissingBucket(error: unknown): boolean {
  const name = errorName(error)
  return name === 'NotFound' || name === 'NoSuchBucket'
}

function errorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  return (error as { $metadata?: { httpStatusCode?: number } }).$metadata
    ?.httpStatusCode
}

export function errorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return String(error.name)
  }
  return ''
}
