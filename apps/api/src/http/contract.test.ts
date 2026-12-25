import {
  activityListSchema,
  adminKindLimitRequestListSchema,
  adminKindLimitSchema,
  adminMetricsSchema,
  adminOpsSchema,
  adminStatsSchema,
  adminStorageBackendSchema,
  adminStorageSchema,
  adminTripDetailSchema,
  adminTripListSchema,
  adminUserDetailSchema,
  adminUserListSchema,
  appSettingsSchema,
  auditListSchema,
  commentListSchema,
  commentSchema,
  devUsersResponseSchema,
  geocodePlaceSchema,
  geocodeSearchSchema,
  healthResponseSchema,
  imageListSchema,
  imageSchema,
  inviteListSchema,
  inviteSchema,
  jobRunResponseSchema,
  joinPreviewSchema,
  joinResultSchema,
  kindLimitRequestSchema,
  kindListSchema,
  latestKindLimitRequestSchema,
  liveChangeSchema,
  meResponseSchema,
  memberListSchema,
  memberSchema,
  newsSchema,
  okReplySchema,
  openStreamsSchema,
  patchMeSchema,
  photoListSchema,
  photoSchema,
  photoSuggestionListSchema,
  placeFromLinkSchema,
  planEntrySchema,
  planEntryUpdateSchema,
  planLinkSchema,
  planListSchema,
  quotaRequestListSchema,
  quotaRequestSchema,
  quotaSchema,
  sharedPlanSchema,
  shareLinkSchema,
  spotDetailSchema,
  spotImportReplySchema,
  spotKindSchema,
  spotListSchema,
  spotSchema,
  tripListSchema,
  tripSchema,
  adminUserSchema,
  tripUpdateListSchema,
  tripUpdateSchema,
} from '@tripboard/shared'
import Fastify, { type FastifyInstance } from 'fastify'
import type { LightMyRequestResponse } from 'fastify'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { liveNoticeSchema } from '../activity/record.js'
import { buildApp } from '../app.js'
import { loadConfig, type AppConfig } from '../config.js'
import { testBucket } from '../images/test-bucket.js'
import { createTestDatabase, type TestDatabase } from '../db/test-db.js'
import { createTestStorage } from '../images/test-storage.js'

const WEB_ORIGIN = 'http://127.0.0.1:5180'

type Schema = z.ZodType
/** What a route answers on success (R-53-07). `error` is a route that only fails. */
type Reply =
  { schema: Schema } | 'empty' | 'file' | 'redirect' | 'stream' | 'error'
type Entry = {
  route: string
  reply: Reply
  /** Registered only with `NODE_ENV=test` or `DEV_LOGIN=1`. */
  only?: 'test' | 'dev'
}

const s = (schema: Schema): Reply => ({ schema })

const contract: Entry[] = [
  { route: 'GET /health', reply: s(healthResponseSchema) },
  { route: 'GET /auth/discord', reply: 'redirect' },
  { route: 'GET /auth/discord/callback', reply: 'redirect' },
  { route: 'GET /me', reply: s(meResponseSchema) },
  { route: 'PATCH /me', reply: s(meResponseSchema) },
  { route: 'POST /auth/logout', reply: 'empty' },
  {
    route: 'GET /auth/dev/users',
    reply: s(devUsersResponseSchema),
    only: 'dev',
  },
  { route: 'POST /auth/dev/login', reply: s(meResponseSchema), only: 'dev' },
  { route: 'POST /test/login', reply: s(meResponseSchema), only: 'test' },
  { route: 'GET /trips', reply: s(tripListSchema) },
  { route: 'POST /trips', reply: s(tripSchema) },
  { route: 'GET /trips/:id', reply: s(tripSchema) },
  { route: 'PATCH /trips/:id', reply: s(tripSchema) },
  { route: 'POST /trips/:id/shift', reply: s(tripSchema) },
  { route: 'DELETE /trips/:id', reply: 'empty' },
  { route: 'GET /trips/:id/members', reply: s(memberListSchema) },
  { route: 'PATCH /trips/:id/members/:userId', reply: s(memberSchema) },
  { route: 'DELETE /trips/:id/members/:userId', reply: 'empty' },
  { route: 'POST /trips/:id/leave', reply: 'empty' },
  { route: 'POST /trips/:id/transfer', reply: s(memberListSchema) },
  { route: 'GET /trips/:id/invites', reply: s(inviteListSchema) },
  { route: 'POST /trips/:id/invites', reply: s(inviteSchema) },
  { route: 'DELETE /invites/:id', reply: 'empty' },
  { route: 'GET /join/:code', reply: s(joinPreviewSchema) },
  { route: 'POST /join/:code', reply: s(joinResultSchema) },
  { route: 'GET /trips/:id/share-link', reply: s(shareLinkSchema) },
  { route: 'POST /trips/:id/share-link', reply: s(shareLinkSchema) },
  { route: 'DELETE /trips/:id/share-link', reply: 'empty' },
  { route: 'GET /shared/:token', reply: s(sharedPlanSchema) },
  { route: 'GET /trips/:id/kinds', reply: s(kindListSchema) },
  { route: 'POST /trips/:id/kinds', reply: s(spotKindSchema) },
  { route: 'PUT /trips/:id/kinds/order', reply: s(kindListSchema) },
  { route: 'PATCH /trips/:id/kinds/:kindId', reply: s(spotKindSchema) },
  { route: 'DELETE /trips/:id/kinds/:kindId', reply: 'empty' },
  {
    route: 'POST /trips/:id/kind-limit-requests',
    reply: s(kindLimitRequestSchema),
  },
  {
    route: 'GET /trips/:id/kind-limit-requests/latest',
    reply: s(latestKindLimitRequestSchema),
  },
  { route: 'GET /trips/:id/spots', reply: s(spotListSchema) },
  { route: 'POST /trips/:id/spots', reply: s(spotSchema) },
  { route: 'POST /trips/:id/spots/import', reply: s(spotImportReplySchema) },
  { route: 'GET /spots/:id', reply: s(spotDetailSchema) },
  { route: 'PATCH /spots/:id', reply: s(spotSchema) },
  { route: 'DELETE /spots/:id', reply: 'empty' },
  { route: 'PUT /spots/:id/vote', reply: 'empty' },
  { route: 'DELETE /spots/:id/vote', reply: 'empty' },
  { route: 'GET /spots/:id/comments', reply: s(commentListSchema) },
  { route: 'POST /spots/:id/comments', reply: s(commentSchema) },
  { route: 'PATCH /comments/:id', reply: s(commentSchema) },
  { route: 'DELETE /comments/:id', reply: 'empty' },
  { route: 'PUT /spots/:id/comments/read', reply: 'empty' },
  { route: 'GET /trips/:id/news', reply: s(newsSchema) },
  { route: 'POST /trips/:id/news/read', reply: 'empty' },
  { route: 'GET /trips/:id/updates', reply: s(tripUpdateListSchema) },
  { route: 'POST /trips/:id/updates', reply: s(tripUpdateSchema) },
  { route: 'GET /trips/:id/events', reply: 'stream' },
  { route: 'GET /trips/:id/plan', reply: s(planListSchema) },
  { route: 'POST /trips/:id/plan', reply: s(planEntrySchema) },
  { route: 'PATCH /plan/:id', reply: s(planEntryUpdateSchema) },
  { route: 'DELETE /plan/:id', reply: 'empty' },
  { route: 'POST /plan/:id/spots', reply: s(planLinkSchema) },
  { route: 'PATCH /plan/:id/spots/:linkId', reply: s(planLinkSchema) },
  { route: 'DELETE /plan/:id/spots/:linkId', reply: 'empty' },
  { route: 'PUT /plan/:id/spots/order', reply: s(planEntrySchema) },
  { route: 'GET /trips/:id/export', reply: 'file' },
  { route: 'GET /geocode/search', reply: s(geocodeSearchSchema) },
  { route: 'GET /geocode/reverse', reply: s(geocodePlaceSchema) },
  { route: 'POST /trips/:id/places/from-link', reply: s(placeFromLinkSchema) },
  { route: 'GET /test/fixtures/:name', reply: 'file', only: 'test' },
  { route: 'GET /me/quota', reply: s(quotaSchema) },
  { route: 'GET /spots/:id/images', reply: s(imageListSchema) },
  { route: 'GET /images/:id', reply: s(imageSchema) },
  { route: 'GET /images/:id/file', reply: 'file' },
  { route: 'GET /images/:id/zoom', reply: 'file' },
  { route: 'GET /images/:id/original', reply: 'file' },
  { route: 'POST /spots/:id/images', reply: s(imageSchema) },
  { route: 'POST /trips/:id/photos', reply: s(photoSchema) },
  { route: 'GET /trips/:id/photos', reply: s(photoListSchema) },
  { route: 'PATCH /images/:id', reply: s(photoSchema) },
  { route: 'POST /spots/:id/images/from-url', reply: s(imageSchema) },
  { route: 'POST /spots/:id/images/from-commons', reply: s(imageSchema) },
  {
    route: 'GET /trips/:id/photo-suggestions',
    reply: s(photoSuggestionListSchema),
  },
  { route: 'DELETE /images/:id', reply: 'empty' },
  { route: 'GET /test/ping', reply: s(okReplySchema), only: 'test' },
  { route: 'GET /test/boom', reply: 'error', only: 'test' },
  { route: 'GET /me/quota-requests', reply: s(quotaRequestListSchema) },
  { route: 'POST /me/quota-requests', reply: s(quotaRequestSchema) },
  { route: 'GET /admin/streams', reply: s(openStreamsSchema) },
  { route: 'GET /admin/stats', reply: s(adminStatsSchema) },
  { route: 'GET /admin/metrics', reply: s(adminMetricsSchema) },
  { route: 'GET /admin/ops', reply: s(adminOpsSchema) },
  { route: 'POST /admin/ops/jobs/:job/run', reply: s(jobRunResponseSchema) },
  { route: 'GET /admin/activity', reply: s(activityListSchema) },
  { route: 'GET /admin/activity/export', reply: 'file' },
  { route: 'GET /admin/storage', reply: s(adminStorageSchema) },
  { route: 'GET /admin/storage/backend', reply: s(adminStorageBackendSchema) },
  { route: 'GET /admin/users', reply: s(adminUserListSchema) },
  { route: 'GET /admin/users/:id', reply: s(adminUserDetailSchema) },
  { route: 'PATCH /admin/users/:id/quota', reply: s(adminUserSchema) },
  { route: 'POST /admin/users/:id/suspend', reply: 'empty' },
  { route: 'POST /admin/users/:id/unsuspend', reply: 'empty' },
  { route: 'PATCH /admin/users/:id/role', reply: 'empty' },
  { route: 'POST /admin/users/:id/logout-all', reply: 'empty' },
  { route: 'GET /admin/trips', reply: s(adminTripListSchema) },
  { route: 'GET /admin/trips/:id', reply: s(adminTripDetailSchema) },
  { route: 'GET /admin/quota-requests', reply: s(quotaRequestListSchema) },
  { route: 'POST /admin/quota-requests/:id/approve', reply: 'empty' },
  { route: 'POST /admin/quota-requests/:id/reject', reply: 'empty' },
  {
    route: 'PATCH /admin/trips/:id/kind-limit',
    reply: s(adminKindLimitSchema),
  },
  {
    route: 'GET /admin/kind-limit-requests',
    reply: s(adminKindLimitRequestListSchema),
  },
  {
    route: 'POST /admin/kind-limit-requests/:id/approve',
    reply: s(okReplySchema),
  },
  {
    route: 'POST /admin/kind-limit-requests/:id/reject',
    reply: s(okReplySchema),
  },
  { route: 'GET /admin/settings', reply: s(appSettingsSchema) },
  { route: 'PATCH /admin/settings', reply: s(appSettingsSchema) },
  { route: 'GET /admin/audit', reply: s(auditListSchema) },
]

type Mode = 'production' | 'development' | 'dev-login' | 'test'

/** The table entries a build with this mode registers. */
function entriesFor(mode: Mode): string[] {
  return contract
    .filter((entry) => {
      if (entry.only === 'test') return mode === 'test'
      if (entry.only === 'dev') return mode === 'dev-login'
      return true
    })
    .map((entry) => entry.route)
}

/** Names the routes without an entry and the entries without a route. */
function compareRoutes(table: string[], registered: string[]): string[] {
  const problems: string[] = []
  for (const route of registered) {
    if (!table.includes(route)) problems.push(`route without entry: ${route}`)
  }
  for (const route of table) {
    if (!registered.includes(route))
      problems.push(`entry without route: ${route}`)
  }
  return problems
}

/** Registered routes as `METHOD /path`; Fastify's automatic HEAD twins are left out. */
function collector() {
  const routes: string[] = []
  return {
    routes,
    onRoute: (route: { method: string | string[]; url: string }) => {
      for (const method of [route.method].flat()) {
        if (method === 'HEAD') continue
        routes.push(`${method} ${route.url}`)
      }
    },
  }
}

describe('contract table', () => {
  it('T-53-07 fails naming a route without an entry and an entry without a route', async () => {
    const app = Fastify()
    const seen = collector()
    app.addHook('onRoute', seen.onRoute)
    app.get('/listed', async () => ({}))
    app.get('/unlisted', async () => ({}))
    await app.ready()
    expect(compareRoutes(['GET /listed'], seen.routes)).toEqual([
      'route without entry: GET /unlisted',
    ])
    expect(
      compareRoutes(['GET /listed', 'GET /gone'], ['GET /listed']),
    ).toEqual(['entry without route: GET /gone'])
    expect(compareRoutes(['GET /listed'], ['GET /listed'])).toEqual([])
    await app.close()
  })

  describe.each<[Mode, Record<string, string>]>([
    ['test', { NODE_ENV: 'test' }],
    ['dev-login', { NODE_ENV: 'development', DEV_LOGIN: '1' }],
    ['development', { NODE_ENV: 'development' }],
    [
      'production',
      {
        NODE_ENV: 'production',
        DISCORD_CLIENT_ID: '1',
        DISCORD_CLIENT_SECRET: 'secret',
        AUTH_SECRET: 'a'.repeat(32),
        S3_ENDPOINT: 'http://127.0.0.1:9000',
        S3_BUCKET: testBucket('tripboard-test'),
        S3_ACCESS_KEY: 'key',
        S3_SECRET_KEY: 'secret',
      },
    ],
  ])('%s build', (mode, env) => {
    it(`T-53-07 registers exactly the table's routes (${mode})`, async () => {
      const db = await createTestDatabase()
      const seen = collector()
      const app = await buildApp(db.pool, {
        config: loadConfig({
          DATABASE_URL: db.url,
          WEB_ORIGIN: WEB_ORIGIN,
          ...env,
        }),
        onRoute: seen.onRoute,
        logStream: { write: () => undefined },
      })
      try {
        expect(compareRoutes(entriesFor(mode), seen.routes)).toEqual([])
        expect(new Set(contract.map((entry) => entry.route)).size).toBe(
          contract.length,
        )
      } finally {
        await app.close()
        await db.pool.end()
        await db.drop()
      }
    })
  })
})

describe('four shared schemas (R-53-01)', () => {
  const live = {
    resource: 'spot',
    id: '00000000-0000-4000-8000-000000000001',
    action: 'spot.create',
    actorId: '00000000-0000-4000-8000-000000000002',
    clientId: 'client-1',
  }

  it('T-53-01 liveChangeSchema accepts a change and rejects a missing field', () => {
    expect(liveChangeSchema.parse(live)).toEqual(live)
    const missing: Partial<typeof live> = { ...live }
    delete missing.clientId
    expect(liveChangeSchema.safeParse(missing).success).toBe(false)
  })

  it('T-53-01 liveNoticeSchema accepts a trip notification', () => {
    const notice = { ...live, tripId: '00000000-0000-4000-8000-000000000003' }
    expect(liveNoticeSchema.parse(notice)).toEqual(notice)
    expect(liveNoticeSchema.safeParse(live).success).toBe(false)
  })

  it('T-53-01 patchMeSchema accepts a locale and rejects a missing one', () => {
    expect(patchMeSchema.parse({ locale: 'de' })).toEqual({ locale: 'de' })
    expect(patchMeSchema.safeParse({}).success).toBe(false)
  })

  it('T-53-01 openStreamsSchema accepts a count and rejects a missing one', () => {
    expect(openStreamsSchema.parse({ openStreams: 2 })).toEqual({
      openStreams: 2,
    })
    expect(openStreamsSchema.safeParse({}).success).toBe(false)
  })
})

type Session = { cookie: string; id: string }

describe('every JSON reply equals its schema (R-53-07)', () => {
  let db: TestDatabase
  let app: FastifyInstance
  let config: AppConfig
  let png: Buffer
  const checked = new Set<string>()
  const now = new Date('2026-06-01T00:00:00.000Z')

  beforeAll(async () => {
    png = await sharp({
      create: {
        width: 64,
        height: 48,
        channels: 3,
        background: { r: 30, g: 90, b: 160 },
      },
    })
      .png()
      .toBuffer()
    db = await createTestDatabase()
    config = loadConfig({
      DATABASE_URL: db.url,
      NODE_ENV: 'test',
      WEB_ORIGIN,
      S3_BUCKET: testBucket('tripboard-test'),
      ADMIN_DISCORD_IDS: '100000000000005301',
    })
    app = await buildApp(db.pool, {
      config,
      now: () => now,
      storage: createTestStorage(config, import.meta.url),
      geocodeFetch: async (input) => {
        const url = new URL(String(input))
        if (url.pathname.endsWith('/reverse')) {
          return json({
            display_name: 'Kyoto, Japan',
            lat: '35.0116',
            lon: '135.7681',
            boundingbox: ['34.9', '35.1', '135.6', '135.8'],
          })
        }
        return json([
          {
            display_name: url.searchParams.get('q') ?? '',
            lat: '35.0',
            lon: '135.0',
            boundingbox: ['34.9', '35.1', '134.9', '135.1'],
          },
        ])
      },
      placeLinkFetch: async () =>
        new Response(null, {
          status: 302,
          headers: {
            location:
              'https://www.google.com/maps/place/Kinkaku-ji/@35.0394,135.7292,17z',
          },
        }),
      webhookFetch: async () => new Response(null, { status: 204 }),
    })
  })

  afterAll(async () => {
    await app.close()
    await db.pool.end()
    await db.drop()
  })

  it('T-53-07 calls every JSON route once and parses its reply', async () => {
    const owner = await login('100000000000005302')
    const planner = await login('100000000000005303')
    const leaver = await login('100000000000005304')
    const admin = await login('100000000000005301')
    await db.pool.query(`UPDATE users SET app_role = 'admin' WHERE id = $1`, [
      admin.id,
    ])

    // Session and me
    await ok('GET /health', 'GET', '/health', undefined, {})
    const me = await ok('GET /me', 'GET', '/me', owner)
    expect(me.id).toBe(owner.id)
    await ok('PATCH /me', 'PATCH', '/me', owner, { locale: 'de' })
    await ok('POST /test/login', 'POST', '/test/login', undefined, {
      discordId: '100000000000005302',
    })
    await ok('GET /test/ping', 'GET', '/test/ping')

    // Trips
    const trip = await ok('POST /trips', 'POST', '/trips', owner, japan, 201)
    const tripId = trip.id as string
    await ok('GET /trips', 'GET', '/trips', owner)
    await ok('GET /trips/:id', 'GET', `/trips/${tripId}`, owner)
    await ok('PATCH /trips/:id', 'PATCH', `/trips/${tripId}`, owner, {
      name: 'Japan again',
    })
    await ok('POST /trips/:id/shift', 'POST', `/trips/${tripId}/shift`, owner, {
      days: 7,
    })

    // Invites and members
    const invite = await ok(
      'POST /trips/:id/invites',
      'POST',
      `/trips/${tripId}/invites`,
      owner,
      { role: 'planner' },
      201,
    )
    await ok('GET /trips/:id/invites', 'GET', `/trips/${tripId}/invites`, owner)
    await ok('GET /join/:code', 'GET', `/join/${invite.code}`, planner)
    await ok(
      'POST /join/:code',
      'POST',
      `/join/${invite.code}`,
      planner,
      undefined,
    )
    await ok('GET /trips/:id/members', 'GET', `/trips/${tripId}/members`, owner)
    await ok(
      'PATCH /trips/:id/members/:userId',
      'PATCH',
      `/trips/${tripId}/members/${planner.id}`,
      owner,
      { role: 'admin' },
    )
    const spare = await ok(
      'POST /trips/:id/invites',
      'POST',
      `/trips/${tripId}/invites`,
      owner,
      { role: 'visitor' },
      201,
    )
    await ok('POST /join/:code', 'POST', `/join/${spare.code}`, leaver)
    await ok(
      'DELETE /invites/:id',
      'DELETE',
      `/invites/${
        (
          await ok(
            'POST /trips/:id/invites',
            'POST',
            `/trips/${tripId}/invites`,
            owner,
            {},
            201,
          )
        ).id
      }`,
      owner,
      undefined,
      204,
    )

    // Kinds
    const kinds = await ok(
      'GET /trips/:id/kinds',
      'GET',
      `/trips/${tripId}/kinds`,
      owner,
    )
    const kindList = kinds.kinds as Array<{ id: string }>
    const kind = await ok(
      'POST /trips/:id/kinds',
      'POST',
      `/trips/${tripId}/kinds`,
      owner,
      { name: 'Ramen', color: '#0F766E', symbol: 'dot' },
      201,
    )
    await ok(
      'PUT /trips/:id/kinds/order',
      'PUT',
      `/trips/${tripId}/kinds/order`,
      owner,
      { ids: [kind.id, ...kindList.map((k) => k.id)] },
    )
    await ok(
      'PATCH /trips/:id/kinds/:kindId',
      'PATCH',
      `/trips/${tripId}/kinds/${kind.id}`,
      owner,
      { name: 'Ramen shops' },
    )
    await ok(
      'GET /trips/:id/kind-limit-requests/latest',
      'GET',
      `/trips/${tripId}/kind-limit-requests/latest`,
      owner,
    )
    const limitRequest = await ok(
      'POST /trips/:id/kind-limit-requests',
      'POST',
      `/trips/${tripId}/kind-limit-requests`,
      owner,
      { requestedMax: 16, message: 'More please' },
      201,
    )
    await ok(
      'GET /trips/:id/kind-limit-requests/latest',
      'GET',
      `/trips/${tripId}/kind-limit-requests/latest`,
      owner,
    )

    // Spots
    const spot = await ok(
      'POST /trips/:id/spots',
      'POST',
      `/trips/${tripId}/spots`,
      owner,
      {
        title: 'Kinkaku-ji',
        lat: 35.0394,
        lng: 135.7292,
        kindIds: [kind.id],
        address: 'Kyoto',
        info: 'Golden pavilion',
        link: 'https://example.com/kinkakuji',
      },
      201,
    )
    const spotId = spot.id as string
    await ok('GET /trips/:id/spots', 'GET', `/trips/${tripId}/spots`, owner)
    await ok('PATCH /spots/:id', 'PATCH', `/spots/${spotId}`, owner, {
      info: 'Golden pavilion, early',
    })
    const imported = await ok(
      'POST /trips/:id/spots/import',
      'POST',
      `/trips/${tripId}/spots/import`,
      owner,
      {
        source: 'google_csv',
        kindIds: [kind.id],
        spots: [{ title: 'Nishiki Market', lat: 35.005, lng: 135.764 }],
      },
      201,
    )
    const importedId = (imported.spots as Array<{ id: string }>)[0]?.id ?? ''
    // T-53-01: the real import reply is the sample; a missing field fails.
    expect(spotImportReplySchema.parse(imported)).toEqual(imported)
    expect(
      spotImportReplySchema.safeParse({ spots: imported.spots }).success,
    ).toBe(false)
    expect(
      spotImportReplySchema.safeParse({ created: 1, spots: [{ title: 'x' }] })
        .success,
    ).toBe(false)

    // Plan
    const entry = await ok(
      'POST /trips/:id/plan',
      'POST',
      `/trips/${tripId}/plan`,
      owner,
      { type: 'single', title: 'Temples', date: '2026-04-03', info: 'Morning' },
      201,
    )
    const entryId = entry.id as string
    const link = await ok(
      'POST /plan/:id/spots',
      'POST',
      `/plan/${entryId}/spots`,
      owner,
      { spotId, visitDate: '2026-04-03', visitTime: '09:00' },
      201,
    )
    await ok(
      'POST /plan/:id/spots',
      'POST',
      `/plan/${entryId}/spots`,
      owner,
      { spotId: importedId },
      201,
    )
    await ok(
      'PUT /spots/:id/vote',
      'PUT',
      `/spots/${spotId}/vote`,
      owner,
      undefined,
      204,
    )
    await ok('GET /spots/:id', 'GET', `/spots/${spotId}`, owner)
    await ok(
      'DELETE /spots/:id/vote',
      'DELETE',
      `/spots/${spotId}/vote`,
      owner,
      undefined,
      204,
    )
    await ok('GET /trips/:id/plan', 'GET', `/trips/${tripId}/plan`, owner)
    await ok('PATCH /plan/:id', 'PATCH', `/plan/${entryId}`, owner, {
      title: 'Temples and markets',
    })
    await ok(
      'PATCH /plan/:id/spots/:linkId',
      'PATCH',
      `/plan/${entryId}/spots/${link.id}`,
      owner,
      { info: 'Arrive early' },
    )
    await ok(
      'PUT /plan/:id/spots/order',
      'PUT',
      `/plan/${entryId}/spots/order`,
      owner,
      {
        linkIds: (
          (await call('GET', `/trips/${tripId}/plan`, owner)).json() as {
            entries: Array<{ id: string; spots: Array<{ id: string }> }>
          }
        ).entries
          .find((e) => e.id === entryId)
          ?.spots.map((x) => x.id)
          .reverse(),
      },
    )

    // Read-only link
    const share = await ok(
      'POST /trips/:id/share-link',
      'POST',
      `/trips/${tripId}/share-link`,
      owner,
      undefined,
      201,
    )
    await ok(
      'GET /trips/:id/share-link',
      'GET',
      `/trips/${tripId}/share-link`,
      owner,
    )
    await ok('GET /shared/:token', 'GET', `/shared/${share.token}`)
    await ok(
      'DELETE /trips/:id/share-link',
      'DELETE',
      `/trips/${tripId}/share-link`,
      owner,
      undefined,
      204,
    )

    // Comments and news
    const comment = await ok(
      'POST /spots/:id/comments',
      'POST',
      `/spots/${spotId}/comments`,
      planner,
      { body: 'Worth it @u100000000000005302' },
      201,
    )
    await ok(
      'GET /spots/:id/comments',
      'GET',
      `/spots/${spotId}/comments`,
      owner,
    )
    await ok(
      'PATCH /comments/:id',
      'PATCH',
      `/comments/${comment.id}`,
      planner,
      {
        body: 'Worth it, really @u100000000000005302',
      },
    )
    await ok('GET /trips/:id/news', 'GET', `/trips/${tripId}/news`, owner)
    await ok(
      'POST /trips/:id/updates',
      'POST',
      `/trips/${tripId}/updates`,
      planner,
      { body: 'Booked @u100000000000005302' },
      201,
    )
    await ok('GET /trips/:id/updates', 'GET', `/trips/${tripId}/updates`, owner)
    await ok(
      'PUT /spots/:id/comments/read',
      'PUT',
      `/spots/${spotId}/comments/read`,
      owner,
      { upTo: now.toISOString() },
      204,
    )
    await ok(
      'POST /trips/:id/news/read',
      'POST',
      `/trips/${tripId}/news/read`,
      owner,
      { upTo: now.toISOString() },
      204,
    )

    // Images and photos
    await ok('GET /me/quota', 'GET', '/me/quota', owner)
    const image = await upload(`/spots/${spotId}/images`, owner, {})
    checkJson('POST /spots/:id/images', 201, image)
    await ok('GET /spots/:id/images', 'GET', `/spots/${spotId}/images`, owner)
    await ok('GET /images/:id', 'GET', `/images/${image.json().id}`, owner)
    const signed = String(image.json().url).replace(/^\/api/, '')
    const file = await call('GET', signed, owner)
    expect(file.statusCode, file.body).toBe(200)
    expect(file.headers['content-type']).toMatch(/^image\//)
    checked.add('GET /images/:id/file')
    // Step 67: only a large original has a zoom file.
    const large = await sharp({
      create: {
        width: 2100,
        height: 100,
        channels: 3,
        background: { r: 1, g: 2, b: 3 },
      },
    })
      .jpeg()
      .toBuffer()
    const kept = await upload(
      `/spots/${spotId}/images`,
      owner,
      { compress: 'false' },
      large,
    )
    checkJson('POST /spots/:id/images', 201, kept)
    for (const [route, url] of [
      [
        'GET /images/:id/zoom',
        String(kept.json().zoom.url).replace(/^\/api/, ''),
      ],
      ['GET /images/:id/original', `/images/${kept.json().id}/original`],
    ] as const) {
      const sent = await call('GET', url, owner)
      expect(sent.statusCode, sent.body).toBe(200)
      expect(sent.headers['content-type']).toBe('image/jpeg')
      checked.add(route)
    }
    const photo = await upload(`/trips/${tripId}/photos`, owner, {
      lat: '35.0394',
      lng: '135.7292',
      caption: 'Golden',
    })
    checkJson('POST /trips/:id/photos', 201, photo)
    await ok('GET /trips/:id/photos', 'GET', `/trips/${tripId}/photos`, owner)
    await ok(
      'PATCH /images/:id',
      'PATCH',
      `/images/${photo.json().id}`,
      owner,
      {
        caption: 'Golden hour',
      },
    )
    await ok(
      'POST /spots/:id/images/from-url',
      'POST',
      `/spots/${spotId}/images/from-url`,
      owner,
      { url: 'http://fixtures.tripboard.test/photo.png' },
      201,
    )
    await ok(
      'POST /spots/:id/images/from-commons',
      'POST',
      `/spots/${spotId}/images/from-commons`,
      owner,
      { fileTitle: 'File:Kinkaku-ji Golden Pavilion.jpg' },
      201,
    )
    await ok(
      'GET /trips/:id/photo-suggestions',
      'GET',
      `/trips/${tripId}/photo-suggestions?lat=35.0394&lng=135.7292`,
      owner,
    )

    // Search and places
    await ok('GET /geocode/search', 'GET', '/geocode/search?q=Kyoto', owner)
    await ok(
      'GET /geocode/reverse',
      'GET',
      '/geocode/reverse?lat=35.0116&lng=135.7681',
      owner,
    )
    await ok(
      'POST /trips/:id/places/from-link',
      'POST',
      `/trips/${tripId}/places/from-link`,
      owner,
      {
        url: 'https://www.google.com/maps/place/Kinkaku-ji/@35.0394,135.7292,17z',
      },
    )
    await ok(
      'POST /trips/:id/places/from-link',
      'POST',
      `/trips/${tripId}/places/from-link`,
      owner,
      { url: 'https://maps.app.goo.gl/abc123' },
    )

    // Export
    const exported = await call(
      'GET',
      `/trips/${tripId}/export?format=csv`,
      owner,
    )
    expect(exported.statusCode).toBe(200)
    checked.add('GET /trips/:id/export')

    // Auth redirects and the logout
    const start = await app.inject({ method: 'GET', url: '/auth/discord' })
    expect(start.statusCode).toBe(302)
    checked.add('GET /auth/discord')
    const denied = await app.inject({
      method: 'GET',
      url: '/auth/discord/callback?error=access_denied',
    })
    expect(denied.statusCode).toBe(302)
    checked.add('GET /auth/discord/callback')
    const fixture = await app.inject({
      method: 'GET',
      url: '/test/fixtures/photo.png',
    })
    expect(fixture.statusCode).toBe(200)
    expect(fixture.headers['content-type']).toBe('image/png')
    checked.add('GET /test/fixtures/:name')
    const boom = await app.inject({ method: 'GET', url: '/test/boom' })
    expect(boom.statusCode).toBe(500)
    checked.add('GET /test/boom')

    // Live events: the stream itself is covered by live.test.ts
    checked.add('GET /trips/:id/events')

    // Quota requests
    await ok(
      'POST /me/quota-requests',
      'POST',
      '/me/quota-requests',
      owner,
      { images: 10, message: 'More photos' },
      201,
    )
    const requests = await ok(
      'GET /me/quota-requests',
      'GET',
      '/me/quota-requests',
      owner,
    )
    await ok('GET /admin/quota-requests', 'GET', '/admin/quota-requests', admin)
    const quotaRequestId = (requests.requests as Array<{ id: string }>)[0]?.id
    await ok(
      'POST /admin/quota-requests/:id/approve',
      'POST',
      `/admin/quota-requests/${quotaRequestId}/approve`,
      admin,
      {},
      204,
    )
    await ok(
      'POST /me/quota-requests',
      'POST',
      '/me/quota-requests',
      owner,
      { bytes: 1000000 },
      201,
    )
    const second = (
      (await call('GET', '/admin/quota-requests', admin)).json() as {
        requests: Array<{ id: string; status: string }>
      }
    ).requests.find((r) => r.status === 'pending')
    await ok(
      'POST /admin/quota-requests/:id/reject',
      'POST',
      `/admin/quota-requests/${second?.id}/reject`,
      admin,
      {},
      204,
    )

    // Admin
    await ok('GET /admin/streams', 'GET', '/admin/streams', admin)
    await ok('GET /admin/stats', 'GET', '/admin/stats?range=30d', admin)
    await ok(
      'POST /admin/ops/jobs/:job/run',
      'POST',
      '/admin/ops/jobs/metrics/run',
      admin,
      {},
    )
    await ok(
      'GET /admin/metrics',
      'GET',
      '/admin/metrics?from=2026-05-01&to=2026-06-01',
      admin,
    )
    await ok('GET /admin/ops', 'GET', '/admin/ops?range=30d', admin)
    await ok('GET /admin/activity', 'GET', '/admin/activity', admin)
    const csv = await call('GET', '/admin/activity/export', admin)
    expect(csv.statusCode).toBe(200)
    expect(csv.headers['content-type']).toMatch(/^text\/csv/)
    checked.add('GET /admin/activity/export')
    await ok('GET /admin/storage', 'GET', '/admin/storage', admin)
    await ok(
      'GET /admin/storage/backend',
      'GET',
      '/admin/storage/backend',
      admin,
    )
    await ok('GET /admin/users', 'GET', '/admin/users', admin)
    await ok('GET /admin/users/:id', 'GET', `/admin/users/${owner.id}`, admin)
    await ok(
      'PATCH /admin/users/:id/quota',
      'PATCH',
      `/admin/users/${owner.id}/quota`,
      admin,
      { maxImages: 100, reason: 'test' },
    )
    await ok('GET /admin/trips', 'GET', '/admin/trips', admin)
    await ok('GET /admin/trips/:id', 'GET', `/admin/trips/${tripId}`, admin)
    await ok(
      'PATCH /admin/trips/:id/kind-limit',
      'PATCH',
      `/admin/trips/${tripId}/kind-limit`,
      admin,
      { maxKinds: 20, reason: 'test' },
    )
    await ok(
      'GET /admin/kind-limit-requests',
      'GET',
      '/admin/kind-limit-requests',
      admin,
    )
    await ok(
      'POST /admin/kind-limit-requests/:id/approve',
      'POST',
      `/admin/kind-limit-requests/${limitRequest.id}/approve`,
      admin,
      {},
    )
    const again = await ok(
      'POST /trips/:id/kind-limit-requests',
      'POST',
      `/trips/${tripId}/kind-limit-requests`,
      owner,
      { requestedMax: 40 },
      201,
    )
    await ok(
      'POST /admin/kind-limit-requests/:id/reject',
      'POST',
      `/admin/kind-limit-requests/${again.id}/reject`,
      admin,
      {},
    )
    const settings = await ok(
      'GET /admin/settings',
      'GET',
      '/admin/settings',
      admin,
    )
    await ok(
      'PATCH /admin/settings',
      'PATCH',
      '/admin/settings',
      admin,
      settings,
    )
    await ok('GET /admin/audit', 'GET', '/admin/audit', admin)
    await ok(
      'POST /admin/users/:id/suspend',
      'POST',
      `/admin/users/${leaver.id}/suspend`,
      admin,
      { reason: 'test' },
      204,
    )
    await ok(
      'POST /admin/users/:id/unsuspend',
      'POST',
      `/admin/users/${leaver.id}/unsuspend`,
      admin,
      {},
      204,
    )
    await ok(
      'PATCH /admin/users/:id/role',
      'PATCH',
      `/admin/users/${leaver.id}/role`,
      admin,
      { appRole: 'user' },
      204,
    )
    await ok(
      'POST /admin/users/:id/logout-all',
      'POST',
      `/admin/users/${leaver.id}/logout-all`,
      admin,
      {},
      204,
    )

    // Deletes and the rest of the membership routes
    await ok(
      'DELETE /comments/:id',
      'DELETE',
      `/comments/${comment.id}`,
      planner,
      undefined,
      204,
    )
    await ok(
      'DELETE /plan/:id/spots/:linkId',
      'DELETE',
      `/plan/${entryId}/spots/${link.id}`,
      owner,
      undefined,
      204,
    )
    await ok(
      'DELETE /plan/:id',
      'DELETE',
      `/plan/${entryId}`,
      owner,
      undefined,
      204,
    )
    await ok(
      'DELETE /images/:id',
      'DELETE',
      `/images/${image.json().id}`,
      owner,
      undefined,
      204,
    )
    await ok(
      'DELETE /spots/:id',
      'DELETE',
      `/spots/${importedId}`,
      owner,
      undefined,
      204,
    )
    await ok(
      'DELETE /trips/:id/kinds/:kindId',
      'DELETE',
      `/trips/${tripId}/kinds/${kind.id}?moveTo=${kindList[0]?.id}`,
      owner,
      undefined,
      204,
    )
    const leaverLogin = await login('100000000000005304')
    await ok(
      'POST /trips/:id/leave',
      'POST',
      `/trips/${tripId}/leave`,
      leaverLogin,
      undefined,
      204,
    )
    const extra = await ok(
      'POST /trips/:id/invites',
      'POST',
      `/trips/${tripId}/invites`,
      owner,
      { role: 'visitor' },
      201,
    )
    await ok('POST /join/:code', 'POST', `/join/${extra.code}`, leaverLogin)
    await ok(
      'DELETE /trips/:id/members/:userId',
      'DELETE',
      `/trips/${tripId}/members/${leaver.id}`,
      owner,
      undefined,
      204,
    )
    await ok(
      'POST /trips/:id/transfer',
      'POST',
      `/trips/${tripId}/transfer`,
      owner,
      { userId: planner.id },
    )
    await ok(
      'DELETE /trips/:id',
      'DELETE',
      `/trips/${tripId}`,
      planner,
      undefined,
      204,
    )
    await ok('POST /auth/logout', 'POST', '/auth/logout', owner, undefined, 204)

    const notChecked = contract
      .filter((entry) => entry.only !== 'dev')
      .map((entry) => entry.route)
      .filter((route) => !checked.has(route))
    expect(notChecked).toEqual([])
  })

  it('T-53-07 answers a bot preview of a join link with HTML', async () => {
    const owner = await login('100000000000005311')
    const trip = await ok('POST /trips', 'POST', '/trips', owner, japan, 201)
    const invite = await ok(
      'POST /trips/:id/invites',
      'POST',
      `/trips/${trip.id}/invites`,
      owner,
      {},
      201,
    )
    const response = await app.inject({
      method: 'GET',
      url: `/join/${invite.code}`,
      headers: { 'user-agent': 'Discordbot/2.0' },
    })
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toMatch(/^text\/html/)
  })

  // The DEV_LOGIN routes need their own build; see below.

  function call(
    method: string,
    url: string,
    who?: Session,
    payload?: unknown,
  ): Promise<LightMyRequestResponse> {
    const write = method !== 'GET'
    return app.inject({
      method: method as 'GET',
      url,
      headers: {
        ...(who ? { cookie: who.cookie } : {}),
        ...(write ? { origin: WEB_ORIGIN } : {}),
        ...(payload !== undefined
          ? { 'content-type': 'application/json' }
          : {}),
      },
      payload: payload as object | undefined,
    })
  }

  /** Calls a route, expects its status, and parses the JSON with the table's schema. */
  async function ok(
    route: string,
    method: string,
    url: string,
    who?: Session,
    payload?: unknown,
    status = 200,
  ): Promise<Record<string, unknown>> {
    const response = await call(
      method,
      url,
      who,
      // Writes without a body still need a JSON body for the content type.
      payload === undefined && method !== 'GET' && method !== 'DELETE'
        ? {}
        : payload,
    )
    if (status === 204) {
      expect(response.statusCode, `${route} ${response.body}`).toBe(204)
      expect(response.body, route).toBe('')
      checked.add(route)
      return {}
    }
    return checkJson(route, status, response)
  }

  function checkJson(
    route: string,
    status: number,
    response: LightMyRequestResponse,
  ): Record<string, unknown> {
    expect(response.statusCode, `${route} ${response.body}`).toBe(status)
    const entry = contract.find((candidate) => candidate.route === route)
    if (!entry || typeof entry.reply !== 'object') {
      throw new Error(`no schema entry for ${route}`)
    }
    const body: unknown = response.json()
    expect(entry.reply.schema.parse(body), route).toEqual(body)
    expect(emptyLists(body), `${route} has an empty list`).toEqual(
      allowedEmpty[route] ?? [],
    )
    checked.add(route)
    return body as Record<string, unknown>
  }

  async function upload(
    url: string,
    who: Session,
    fields: Record<string, string>,
    file: Buffer = png,
  ): Promise<LightMyRequestResponse> {
    const boundary = '----tripboard'
    const text = Object.entries(fields)
      .map(
        ([name, value]) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      )
      .join('')
    const head = Buffer.from(
      `${text}--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    )
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`)
    return app.inject({
      method: 'POST',
      url,
      headers: {
        cookie: who.cookie,
        origin: WEB_ORIGIN,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: Buffer.concat([head, file, tail]),
    })
  }

  async function login(discordId: string): Promise<Session> {
    const response = await app.inject({
      method: 'POST',
      url: '/test/login',
      headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
      payload: { discordId },
    })
    expect(response.statusCode).toBe(200)
    const raw = response.headers['set-cookie']
    const first = Array.isArray(raw) ? raw[0] : raw
    return {
      cookie: (first ?? '').split(';')[0] ?? '',
      id: (response.json() as { id: string }).id,
    }
  }
})

describe('dev login routes (R-53-07)', () => {
  it('T-53-07 answers the dev login routes with their schemas', async () => {
    const db = await createTestDatabase()
    const app = await buildApp(db.pool, {
      config: loadConfig({
        DATABASE_URL: db.url,
        NODE_ENV: 'development',
        DEV_LOGIN: '1',
        WEB_ORIGIN,
      }),
      logStream: { write: () => undefined },
    })
    try {
      await db.pool.query(
        `INSERT INTO users (discord_id, username) VALUES ('100000000000005399', 'sven')`,
      )
      const users = await app.inject({ method: 'GET', url: '/auth/dev/users' })
      expect(users.statusCode).toBe(200)
      const list: unknown = users.json()
      expect(devUsersResponseSchema.parse(list)).toEqual(list)
      expect((list as { users: unknown[] }).users.length).toBeGreaterThan(0)
      const login = await app.inject({
        method: 'POST',
        url: '/auth/dev/login',
        headers: { origin: WEB_ORIGIN, 'content-type': 'application/json' },
        payload: { discordId: '100000000000005399' },
      })
      expect(login.statusCode).toBe(200)
      const me: unknown = login.json()
      expect(meResponseSchema.parse(me)).toEqual(me)
    } finally {
      await app.close()
      await db.pool.end()
      await db.drop()
    }
  })
})

/** JSON paths whose array is empty: an empty list proves nothing about its items. */
function emptyLists(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return [path || '$']
    return value.flatMap((item) => emptyLists(item, `${path}[]`))
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) =>
      emptyLists(item, path ? `${path}.${key}` : key),
    )
  }
  return []
}

/** Empty lists a reply may legitimately carry in this scenario, by route. */
// A new plan entry has no spots yet; the list routes and the order reply carry them.
const allowedEmpty: Record<string, string[]> = {
  'POST /trips/:id/plan': ['spots'],
}

const japan = {
  name: 'Japan 2026',
  timezone: 'Asia/Tokyo',
  startDate: '2026-04-01',
  endDate: '2026-04-14',
  region: {
    bbox: { minLng: 122.94, minLat: 24.4, maxLng: 145.82, maxLat: 45.55 },
  },
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}
