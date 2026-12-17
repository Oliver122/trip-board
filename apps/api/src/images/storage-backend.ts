import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3'
import type { AdminStorageBackend, StorageProvider } from '@tripboard/shared'
import type { AppConfig } from '../config.js'
import { errorName, isDenied, s3ClientConfig } from './storage.js'

const checkTimeoutMs = 5000
const cacheMs = 30_000

/**
 * R-59-03 / R-59-04: which S3 storage the API uses and whether it answers.
 */
export type StorageProbe = {
  /** Live `HeadBucket` (5 s limit), cached for 30 s per process. */
  check(): Promise<AdminStorageBackend>
}

/** Provider from the endpoint host only (R-59-03). */
export function storageProvider(endpoint: string): StorageProvider {
  const host = new URL(endpoint).hostname
  if (host.endsWith('.backblazeb2.com')) return 'b2'
  if (host.endsWith('.r2.cloudflarestorage.com')) return 'r2'
  if (host.endsWith('.amazonaws.com')) return 'aws'
  // URL keeps the brackets of an IPv6 address.
  if (['localhost', '127.0.0.1', '[::1]', 'minio'].includes(host)) {
    return 'minio'
  }
  return 's3'
}

/** Host and port of the endpoint, without user, password, path or query. */
export function endpointHost(endpoint: string): string {
  return new URL(endpoint).host
}

type StorageProbeOptions = {
  /** Replaces the S3 client in tests. */
  client?: Pick<S3Client, 'send'>
  /** Milliseconds, for the latency and the 30 s cache. */
  clock?: () => number
}

export function createStorageProbe(
  config: AppConfig,
  options: StorageProbeOptions = {},
): StorageProbe {
  const client = options.client ?? new S3Client(s3ClientConfig(config))
  const clock = options.clock ?? (() => performance.now())
  let cached: { result: Promise<AdminStorageBackend>; until: number } | null =
    null

  /** R-59-04: one `HeadBucket`; only the error's name leaves this function. */
  async function probe(): Promise<AdminStorageBackend> {
    const backend = {
      provider: storageProvider(config.S3_ENDPOINT),
      endpointHost: endpointHost(config.S3_ENDPOINT),
      bucket: config.S3_BUCKET,
      region: config.S3_REGION,
    }
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), checkTimeoutMs)
    const started = clock()
    const latency = () => Math.max(0, Math.round(clock() - started))
    try {
      await client.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }), {
        abortSignal: abort.signal,
      })
      return { ...backend, reachable: true, latencyMs: latency(), error: null }
    } catch (error) {
      // The endpoint answered and knows the key, it only refuses the question.
      if (isDenied(error)) {
        return {
          ...backend,
          reachable: true,
          latencyMs: latency(),
          error: 'AccessDenied',
        }
      }
      return {
        ...backend,
        reachable: false,
        latencyMs: null,
        error: abort.signal.aborted
          ? 'TimeoutError'
          : errorName(error) || 'Error',
      }
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    check() {
      // Requests during a running check share it (until is still Infinity).
      if (cached && clock() < cached.until) return cached.result
      const entry = { result: probe(), until: Number.POSITIVE_INFINITY }
      cached = entry
      void entry.result.then(() => {
        entry.until = clock() + cacheMs
      })
      return entry.result
    },
  }
}
