import { createTripUpdateSchema } from '@tripboard/shared'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { secureCookies } from '../auth/cookies.js'
import { originAllowed, requireUser } from '../auth/require-user.js'
import type { AppConfig } from '../config.js'
import { sendError } from '../http/errors.js'
import { idParams, parseParams } from '../http/params.js'
import { deny, parseBody } from '../http/validate.js'
import type { Notifier } from '../notify/types.js'
import { requireTripRole } from '../trips/roles.js'
import { UpdateLimiter } from './limit.js'
import { createUpdate, listUpdates } from './store.js'

export type UpdateRouteOptions = {
  pool: Pool
  config: AppConfig
  now: () => Date
  notifier: Notifier
}

const knownMessages = new Set(['empty', 'too_long', 'invalid'])

/** R-60-06: short messages to the trip. */
export function registerUpdateRoutes(
  app: FastifyInstance,
  options: UpdateRouteOptions,
): void {
  const { pool, config, now, notifier } = options
  const limiter = new UpdateLimiter()
  const secure = secureCookies(config)

  app.get('/trips/:id/updates', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const result = await listUpdates(pool, user.id, params.id)
    if (!result.ok) return deny(reply, result.status)
    return { updates: result.updates }
  })

  app.post('/trips/:id/updates', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    if (!originAllowed(request, config)) {
      return sendError(reply, 403, 'forbidden_origin')
    }
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const input = parseBody(
      createTripUpdateSchema,
      request.body,
      reply,
      knownMessages,
    )
    if (!input) return
    // Checked before the limit, so refused callers use up none of it.
    const access = await requireTripRole(pool, params.id, user.id, 'planner')
    if (!access.ok) return deny(reply, access.status)
    const decision = limiter.check(user.id, params.id, now())
    if (!decision.ok) {
      reply.header('retry-after', String(decision.retryAfter))
      return sendError(reply, 429, 'rate_limited')
    }
    const result = await createUpdate(pool, user.id, params.id, input.body)
    if (!result.ok) return deny(reply, result.status)
    notifier.notify({
      kind: 'update',
      tripId: result.update.tripId,
      updateId: result.update.id,
      authorId: user.id,
      mentionedUserIds: result.mentionedUserIds,
    })
    return reply.code(201).send(result.update)
  })
}
