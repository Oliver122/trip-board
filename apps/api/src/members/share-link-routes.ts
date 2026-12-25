import { sharedPlanSchema, shareLinkSchema } from '@tripboard/shared'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { secureCookies } from '../auth/cookies.js'
import { originAllowed, requireUser } from '../auth/require-user.js'
import type { AppConfig } from '../config.js'
import { ipKey } from '../http/client-key.js'
import { sendError } from '../http/errors.js'
import { idParams, parseParams } from '../http/params.js'
import { deny } from '../http/validate.js'
import type { JoinLimiter } from './limit.js'
import {
  readShareLink,
  readSharedPlan,
  removeShareLink,
  writeShareLink,
} from './share-link.js'

export function registerShareLinkRoutes(
  app: FastifyInstance,
  options: {
    pool: Pool
    config: AppConfig
    now: () => Date
    limiter: JoinLimiter
  },
): void {
  const { pool, config, now, limiter } = options
  const secure = secureCookies(config)

  app.get('/trips/:id/share-link', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const result = await readShareLink(pool, params.id, user.id)
    if (!result.ok) return deny(reply, result.status)
    return shareLinkSchema.parse({ token: result.token })
  })

  app.post('/trips/:id/share-link', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    if (!originAllowed(request, config)) {
      return sendError(reply, 403, 'forbidden_origin')
    }
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const result = await writeShareLink(pool, user.id, params.id, now())
    if (!result.ok) return deny(reply, result.status)
    return reply.code(201).send(shareLinkSchema.parse({ token: result.token }))
  })

  app.delete('/trips/:id/share-link', async (request, reply) => {
    const user = await requireUser(request, reply, pool, now(), secure)
    if (!user) return
    if (!originAllowed(request, config)) {
      return sendError(reply, 403, 'forbidden_origin')
    }
    const params = parseParams(idParams, request.params, reply)
    if (!params) return
    const result = await removeShareLink(pool, user.id, params.id)
    if (!result.ok) return deny(reply, result.status)
    return reply.code(204).send()
  })

  app.get<{ Params: { token: string } }>(
    '/shared/:token',
    async (request, reply) => {
      reply.header('cache-control', 'no-store')
      reply.header('x-robots-tag', 'noindex, nofollow')
      if (!limiter.allow(ipKey(request.ip), now())) {
        return sendError(reply, 429, 'rate_limited')
      }
      const plan = await readSharedPlan(pool, request.params.token)
      if (!plan) return deny(reply, 404)
      return sharedPlanSchema.parse(plan)
    },
  )
}
