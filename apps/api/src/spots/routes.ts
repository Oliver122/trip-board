import {
  createSpotSchema,
  patchSpotSchema,
  spotDetailSchema,
  spotImportReplySchema,
  spotImportSchema,
  spotListSchema,
  strictSpotListQuery,
} from '@tripboard/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Pool } from 'pg'
import { originAllowed, requireUser } from '../auth/require-user.js'
import type { AppConfig } from '../config.js'
import { deny, parseBody } from '../http/validate.js'
import { readExpected } from '../live/conflict.js'
import { invalidExpected } from '../live/routes.js'
import { listSpotPlans } from '../plan/store.js'
import {
  createSpot,
  deleteSpot,
  getSpot,
  importSpots,
  listSpots,
  updateSpot,
} from './store.js'
import { listVoters, setVote } from './votes.js'
import { sendError } from '../http/errors.js'
import { idParams, parseParams } from '../http/params.js'
import { secureCookies } from '../auth/cookies.js'

const importBodyLimit = 2 * 1024 * 1024

type SpotRouteOptions = {
  pool: Pool
  config: AppConfig
  now: () => Date
}

const knownMessages = new Set([
  'empty',
  'too_long',
  'invalid',
  'planned_automatic',
  'conflict',
  'count',
  'duplicate',
  'required',
  'home_only',
  'invalid_date',
  'before_start',
])

export function registerSpotRoutes(
  app: FastifyInstance,
  options: SpotRouteOptions,
): void {
  const { pool, config, now } = options
  const secure = secureCookies(config)

  app.get('/trips/:id/spots', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const filters = strictSpotListQuery(request.query)
    if (!filters.ok) {
      return sendError(reply, 400, 'invalid_request', {
        fields: filters.fields,
      })
    }
    const result = await listSpots(pool, params.id, user.id, filters.filters)
    if (!result.ok) return deny(reply, result.status)
    return spotListSchema.parse({ spots: result.spots, total: result.total })
  })

  app.post('/trips/:id/spots', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    if (!originAllowed(request, config)) {
      return sendError(reply, 403, 'forbidden_origin')
    }
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const input = parseBody(
      createSpotSchema,
      request.body,
      reply,
      knownMessages,
    )
    if (!input) return
    const result = await createSpot(pool, user.id, params.id, input)
    if (!result.ok) return spotFailure(reply, result)
    return reply.code(201).send(result.spot)
  })

  app.post(
    '/trips/:id/spots/import',
    { bodyLimit: importBodyLimit },
    async (request, reply) => {
      const user = await requireUser(request, reply, pool, now(), secure)
      if (!user) return
      if (!originAllowed(request, config)) {
        return sendError(reply, 403, 'forbidden_origin')
      }
      const params = parseParams(idParams, request.params, reply)
      if (!params) return
      const input = parseBody(
        spotImportSchema,
        request.body,
        reply,
        knownMessages,
      )
      if (!input) return
      const result = await importSpots(pool, user.id, params.id, input)
      if (!result.ok) return spotFailure(reply, result)
      return reply.code(201).send(
        spotImportReplySchema.parse({
          created: result.created,
          spots: result.spots,
        }),
      )
    },
  )

  app.get('/spots/:id', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const spot = await getSpot(pool, params.id, user.id)
    if (!spot) return deny(reply, 404)
    const [plans, voterIds] = await Promise.all([
      listSpotPlans(pool, spot.id),
      listVoters(pool, spot.id),
    ])
    return spotDetailSchema.parse({ ...spot, plans, voterIds })
  })

  app.patch('/spots/:id', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    if (!originAllowed(request, config)) {
      return sendError(reply, 403, 'forbidden_origin')
    }
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const input = parseBody(patchSpotSchema, request.body, reply, knownMessages)
    if (!input) return
    const expected = readExpected(request)
    if (!expected.ok) return invalidExpected(reply)
    const result = await updateSpot(
      pool,
      user.id,
      params.id,
      input,
      expected.at,
    )
    if (!result.ok) return spotFailure(reply, result)
    return result.spot
  })

  app.delete('/spots/:id', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    if (!originAllowed(request, config)) {
      return sendError(reply, 403, 'forbidden_origin')
    }
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const expected = readExpected(request)
    if (!expected.ok) return invalidExpected(reply)
    const result = await deleteSpot(pool, user.id, params.id, expected.at)
    if (!result.ok) return spotFailure(reply, result)
    return reply.code(204).send()
  })

  const vote =
    (wanted: boolean) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = await requireUser(request, reply, pool, now(), secure)
      if (!user) return
      if (!originAllowed(request, config)) {
        return sendError(reply, 403, 'forbidden_origin')
      }
      const params = parseParams(idParams, request.params, reply)
      if (!params) return
      const result = await setVote(pool, user.id, params.id, wanted)
      if (!result.ok) return deny(reply, result.status)
      return reply.code(204).send()
    }
  app.put('/spots/:id/vote', vote(true))
  app.delete('/spots/:id/vote', vote(false))
}

function spotFailure(
  reply: FastifyReply,
  result: {
    status: 400 | 403 | 404 | 409
    error?: string
    fields?: Record<string, string>
    current?: unknown
    updatedBy?: unknown
  },
) {
  if (result.status === 400) {
    return sendError(reply, 400, result.error ?? 'invalid_request', {
      fields: result.fields,
    })
  }
  if (result.status === 409) {
    return sendError(reply, 409, 'conflict', {
      updatedBy: result.updatedBy ?? null,
      current: result.current,
    })
  }
  return deny(reply, result.status)
}
