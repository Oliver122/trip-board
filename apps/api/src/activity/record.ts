import { liveChangeSchema, type LiveChange } from '@tripboard/shared'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { currentClientId } from './client.js'

const liveResources = new Set([
  'spot',
  'image',
  'plan',
  'home',
  'member',
  'trip',
  'comment',
  'kind',
  'vote',
])

/** The `trip_events` notification: a live change plus the trip it belongs to. */
export const liveNoticeSchema = liveChangeSchema.extend({ tripId: z.string() })

export type LiveNotice = LiveChange & { tripId: string }

type TripNotice = {
  tripId: string
  resource: string
  action: string
  id?: string | null
  actorId?: string | null
}

/** Live notice to a trip's open boards, without an activity row. */
export async function notifyTrip(
  tx: PoolClient,
  notice: TripNotice,
): Promise<void> {
  await pgNotify(tx, {
    tripId: notice.tripId,
    resource: notice.resource,
    id: notice.id ?? null,
    action: notice.action,
    actorId: notice.actorId ?? null,
    clientId: currentClientId(),
  })
}

async function pgNotify(tx: PoolClient, notice: LiveNotice): Promise<void> {
  await tx.query(`SELECT pg_notify('trip_events', $1)`, [
    JSON.stringify(notice),
  ])
}

type ActivityInput = {
  actor: string | null
  trip: string | null
  action: string
  entityId?: string | null
  metadata?: Record<string, unknown>
  resource?: string
}

async function record(tx: PoolClient, input: ActivityInput): Promise<void> {
  await tx.query(
    `
    INSERT INTO activity_events (actor_id, trip_id, action, entity_id, metadata)
    VALUES ($1, $2, $3, $4, $5::jsonb)
    `,
    [
      input.actor,
      input.trip,
      input.action,
      input.entityId ?? null,
      JSON.stringify(input.metadata ?? {}),
    ],
  )
  const resource = resourceFor(input.action, input.resource)
  if (!input.trip || !resource) return
  await pgNotify(tx, {
    tripId: input.trip,
    resource,
    id: input.entityId ?? null,
    action: input.action,
    actorId: input.actor,
    clientId: currentClientId(),
  })
}

function resourceFor(action: string, explicit?: string): string | null {
  if (explicit && liveResources.has(explicit)) return explicit
  const prefix = action.split('.')[0] ?? ''
  if (prefix === 'invite') return 'member'
  if (liveResources.has(prefix)) return prefix
  return null
}

export const activity = { record }
