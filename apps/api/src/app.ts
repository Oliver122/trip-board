import { randomUUID } from 'node:crypto'
import { enterClientId } from './activity/client.js'
import {
  fileSizeLimits,
  healthResponseSchema,
  okReplySchema,
} from '@tripboard/shared'
import Fastify from 'fastify'
import type { Pool } from 'pg'
import { readCookie, SESSION_COOKIE } from './auth/cookies.js'
import { registerAdminRoutes } from './admin/routes.js'
import { sessionUserId } from './auth/login.js'
import { registerAuthRoutes } from './auth/routes.js'
import { registerExportRoutes } from './export/routes.js'
import { loadConfig, type AppConfig } from './config.js'
import { pingDatabase } from './db.js'
import { NominatimClient } from './geocode/nominatim.js'
import { registerGeocodeRoutes } from './geocode/routes.js'
import { createGeocodeService } from './geocode/store.js'
import { applySecurityHeaders, blobOrigin } from './http/headers.js'
import { ipKey } from './http/client-key.js'
import { RequestLimiter } from './http/limit.js'
import { TripHub } from './live/hub.js'
import { liveEventsRoute, registerLiveRoutes } from './live/routes.js'
import { registerImageRoutes } from './images/routes.js'
import type { WebFetchOptions } from './images/web-fetch.js'
import { registerPlaceRoutes } from './places/routes.js'
import { registerPlanRoutes } from './plan/routes.js'
import { UploadLimiter } from './images/limit.js'
import { createS3Storage, type ObjectStorage } from './images/storage.js'
import {
  createStorageProbe,
  type StorageProbe,
} from './images/storage-backend.js'
import { JoinLimiter, joinRateLimit } from './members/limit.js'
import { registerMemberRoutes } from './members/routes.js'
import { registerShareLinkRoutes } from './members/share-link-routes.js'
import { registerCommentRoutes } from './comments/routes.js'
import { createDiscordNotifier } from './notify/discord.js'
import type { Notifier } from './notify/types.js'
import { registerUpdateRoutes } from './updates/routes.js'
import { registerKindRoutes } from './kinds/routes.js'
import { registerSpotRoutes } from './spots/routes.js'
import { registerTripRoutes } from './trips/routes.js'
import { sendError } from './http/errors.js'
import { housekeepingJobs } from './housekeeping/jobs.js'
import { OpsCounters } from './ops/counters.js'

type BuildAppOptions = {
  config?: AppConfig
  now?: () => Date
  geocodeFetch?: typeof fetch
  /** Abort-signal factory for the Nominatim fetch (step 44). */
  geocodeTimeout?: (ms: number) => AbortSignal
  /** Follows Google Maps short links (step 33). */
  placeLinkFetch?: typeof fetch
  /** Downloads photos from the web (step 34). */
  webFetch?: WebFetchOptions
  /** Talks to the Wikimedia Commons API (step 34). */
  commonsFetch?: typeof fetch
  storage?: ObjectStorage
  /** Reachability of the S3 storage for `GET /admin/storage/backend` (R-59-04). */
  storageProbe?: StorageProbe
  beforeImageInsert?: () => Promise<void>
  beforeAdminCommit?: () => Promise<void>
  webhookFetch?: typeof fetch
  joinLimiter?: JoinLimiter
  /** Opens of a read-only link per IP address (R-85-04). */
  sharedLimiter?: JoinLimiter
  limiter?: RequestLimiter
  /** Pool for the service-health counters; tests pass a failing one (R-45-06). */
  opsPool?: Pool
  logStream?: { write: (message: string) => void }
  /** Discord DMs for comments and updates; tests pass one with a fake Discord (R-60-09). */
  notifier?: Notifier
  /** Called for every route the app registers; the contract test lists them (R-53-07). */
  onRoute?: (route: { method: string; url: string }) => void
}

export async function buildApp(pool: Pool, options: BuildAppOptions = {}) {
  const config = options.config ?? loadConfig(process.env)
  const now = options.now ?? (() => new Date())
  const limiter = options.limiter ?? new RequestLimiter()
  // Shown as "up since" on the admin dashboard (R-45-08).
  const startedAt = now()
  const storage = options.storage ?? createS3Storage(config)
  const app = Fastify({
    logger: options.logStream
      ? { level: 'info', stream: options.logStream }
      : config.NODE_ENV === 'test'
        ? false
        : { level: 'info' },
    genReqId: () => randomUUID(),
    // R-55-05: trust that many proxies counted from the socket, so request.ip
    // is the entry nginx appended, whatever the client sent. Not a plain
    // number: Fastify 5.12 treats a number as "trust nothing".
    trustProxy:
      config.TRUST_PROXY_HOPS > 0
        ? (_address: string, hop: number) => hop < config.TRUST_PROXY_HOPS
        : false,
    bodyLimit: fileSizeLimits.default + 2 * 1024 * 1024,
  })

  const onRoute = options.onRoute
  if (onRoute) {
    app.addHook('onRoute', (route) => {
      const methods = Array.isArray(route.method)
        ? route.method
        : [route.method]
      for (const method of methods) onRoute({ method, url: route.url })
    })
  }

  app.setErrorHandler((error: unknown, request, reply) => {
    const statusCode = statusCodeOf(error)
    if (statusCode < 500) {
      const message = error instanceof Error ? error.message : 'error'
      return sendError(reply, statusCode, message)
    }
    request.log.error({ requestId: request.id, err: error }, 'internal')
    return sendError(reply, 500, 'internal', { requestId: request.id })
  })

  app.addHook('onRequest', async (request, reply) => {
    const rawClient = request.headers['x-client-id']
    enterClientId(typeof rawClient === 'string' ? rawClient.slice(0, 80) : null)
    reply.header('x-request-id', request.id)
    applySecurityHeaders(reply, {
      production: config.NODE_ENV === 'production',
      blobOrigin: blobOrigin(config.S3_ENDPOINT),
    })
    // R-63-01: by the matched route, never by the text of the URL.
    if (request.routeOptions.url === liveEventsRoute) return
    // R-63-02: only a real session gets its own count. A failing lookup falls
    // back to the address, so /health still answers when the database is down.
    const token = readCookie(request.headers.cookie, SESSION_COOKIE)
    const userId = token
      ? await sessionUserId(pool, token, now()).catch(() => null)
      : null
    const key = userId ? `user:${userId}` : `ip:${ipKey(request.ip)}`
    const decision = limiter.check(key, now())
    if (!decision.ok) {
      reply.header('retry-after', String(decision.retryAfter))
      return sendError(reply, 429, 'rate_limited')
    }
  })

  const hub = new TripHub(
    config.DATABASE_URL,
    (message) => {
      app.log.info(message)
    },
    now,
  )
  await hub.start()
  app.decorate('tripHub', hub)
  app.addHook('onClose', async () => {
    await hub.stop()
  })

  // R-45-06: starts, 5xx and 429 per UTC day in ops_counters, best-effort.
  const ops = new OpsCounters(options.opsPool ?? pool)
  app.addHook('onResponse', async (_request, reply) => {
    ops.recordResponse(reply.statusCode, now())
  })
  app.addHook('onClose', async () => {
    await ops.stop()
  })
  await ops.recordStart(now())
  ops.startTimer()

  // R-60-09: DMs after the write committed; shutdown waits for queued ones.
  const notifier =
    options.notifier ??
    createDiscordNotifier({ pool, config, ops, storage, now })
  app.addHook('onClose', async () => {
    await notifier.idle()
  })

  app.get('/health', async (_request, reply) => {
    const dbUp = await pingDatabase(pool)
    const body = healthResponseSchema.parse({
      status: 'ok',
      db: dbUp ? 'ok' : 'down',
    })
    if (!dbUp) reply.code(503)
    return body
  })

  registerAuthRoutes(app, { pool, config, now })
  registerTripRoutes(app, { pool, config, now })
  registerMemberRoutes(app, {
    pool,
    config,
    now,
    limiter:
      options.joinLimiter ??
      new JoinLimiter(config.NODE_ENV === 'test' ? 10_000 : joinRateLimit),
  })
  // Its own count: reading a shared plan never uses up attempts to join.
  registerShareLinkRoutes(app, {
    pool,
    config,
    now,
    limiter:
      options.sharedLimiter ??
      new JoinLimiter(config.NODE_ENV === 'test' ? 10_000 : joinRateLimit),
  })
  registerKindRoutes(app, { pool, config, now })
  registerSpotRoutes(app, { pool, config, now })
  registerCommentRoutes(app, { pool, config, now, notifier })
  registerUpdateRoutes(app, { pool, config, now, notifier })
  registerLiveRoutes(app, { pool, config, now, hub })
  registerPlanRoutes(app, { pool, config, now })
  registerExportRoutes(app, { pool, config, now })
  // One service, so the board's search and the place links share Nominatim's
  // one-request-per-second gate and the cache.
  const geocode = createGeocodeService(
    pool,
    new NominatimClient({
      fetch: options.geocodeFetch ?? globalThis.fetch,
      baseUrl: config.NOMINATIM_BASE_URL,
      userAgent: config.NOMINATIM_USER_AGENT,
      referer: config.WEB_ORIGIN,
      timeout: options.geocodeTimeout,
    }),
  )
  registerGeocodeRoutes(app, { pool, config, now, service: geocode })
  registerPlaceRoutes(app, {
    pool,
    config,
    now,
    geocode,
    fetch: options.placeLinkFetch,
  })
  await registerImageRoutes(app, {
    pool,
    config,
    now,
    storage,
    ops,
    limiter: new UploadLimiter(),
    beforeImageInsert: options.beforeImageInsert,
    webFetch: options.webFetch,
    commonsFetch: options.commonsFetch,
  })

  if (config.NODE_ENV === 'test') {
    app.get('/test/ping', async () => okReplySchema.parse({ ok: true }))
    app.get('/test/boom', async () => {
      throw new Error('boom secret')
    })
  }

  registerAdminRoutes(app, {
    pool,
    config,
    now,
    hooks: { beforeCommit: options.beforeAdminCommit },
    webhookFetch: options.webhookFetch,
    startedAt,
    storageProbe: options.storageProbe ?? createStorageProbe(config),
    // Same functions as the timers in server.ts, for "Run now" (R-45-10).
    jobs: housekeepingJobs({
      pool,
      storage,
      now,
      webhook: {
        url: config.ADMIN_DISCORD_WEBHOOK_URL,
        fetchImpl: options.webhookFetch,
      },
    }),
  })

  return app
}

function statusCodeOf(error: unknown): number {
  if (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof error.statusCode === 'number'
  ) {
    return error.statusCode
  }
  return 500
}
