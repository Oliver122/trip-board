import type { Pool } from 'pg'
import type { AppConfig } from '../config.js'
import type { ObjectStorage } from '../images/storage.js'
import type { OpsCounters } from '../ops/counters.js'
import {
  buildMessage,
  snapshotSizes,
  type DmLocale,
  type DmThread,
  type SnapshotEntry,
} from './message.js'
import { loadSpotImage } from './image.js'
import { noopNotifier, type Notifier, type NotifyEvent } from './types.js'

/** R-60-09: per Discord call. */
const defaultTimeoutMs = 5000
/** R-60-10: a longer `retry_after` is skipped. */
const defaultMaxRetryWaitMs = 5000
/** R-60-09: at most one Messages DM per user and thread in this window. */
const guardMs = 10 * 60_000
/** Discord's "Cannot send messages to this user". */
const cannotDmCode = 50007

export type DiscordNotifierOptions = {
  pool: Pool
  config: AppConfig
  ops: OpsCounters
  storage: ObjectStorage
  now: () => Date
  /** Replaces `fetch` in tests. */
  fetch?: typeof fetch
  timeoutMs?: number
  maxRetryWaitMs?: number
  /** Gets one JSON line per failure; defaults to stderr. */
  logger?: (line: string) => void
}

type Recipient = {
  id: string
  discordId: string
  locale: DmLocale
  mention: boolean
}

type Outcome =
  { kind: 'sent' } | { kind: 'refused' | 'failed'; status: number | string }

/**
 * Sends the DMs of comments and trip updates (R-60-09, R-60-10, R-60-13).
 * Events and recipients are handled one after another. Without a bot token it
 * does nothing. A mention DM is never held back and does not touch the
 * 10-minute guard, which only remembers delivered Messages DMs.
 */
export function createDiscordNotifier(
  options: DiscordNotifierOptions,
): Notifier {
  const { pool, config, ops, storage, now } = options
  const token = config.DISCORD_BOT_TOKEN
  if (!token) return noopNotifier

  const send = options.fetch ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs
  const maxRetryWaitMs = options.maxRetryWaitMs ?? defaultMaxRetryWaitMs
  const logger = options.logger ?? ((line: string) => console.error(line))
  let queue: Promise<void> = Promise.resolve()

  function log(msg: string, fields: Record<string, unknown>): void {
    logger(JSON.stringify({ level: 'error', msg, ...fields }))
  }

  async function handle(event: NotifyEvent): Promise<void> {
    const recipients = await loadRecipients(pool, event)
    if (recipients.length === 0) return
    const thread = await loadThread(pool, event)
    if (!thread) return
    // Read and scaled once, and only when a DM really goes out.
    let image: Promise<Buffer | null> | undefined

    for (const recipient of recipients) {
      try {
        const held =
          !recipient.mention &&
          (await sentRecently(recipient.id, thread.key, now()))
        if (held) continue
        image ??= loadSpotImage(pool, storage, thread.spotId).catch(() => {
          log('discord dm image failed', { spotId: thread.spotId })
          return null
        })
        const body = buildMessage({
          thread,
          locale: recipient.locale,
          mention: recipient.mention,
          webOrigin: config.WEB_ORIGIN,
          image: await image,
          now: now(),
        })
        const outcome = await deliver(recipient.discordId, body)
        ops.recordDm(outcome.kind, now())
        if (outcome.kind !== 'sent') {
          log(`discord dm ${outcome.kind}`, {
            userId: recipient.id,
            status: outcome.status,
          })
        } else if (!recipient.mention) {
          await remember(recipient.id, thread, now())
        }
      } catch (error) {
        log('discord dm error', {
          userId: recipient.id,
          status: errorName(error),
        })
      }
    }
  }

  async function sentRecently(userId: string, key: string, at: Date) {
    const result = await pool.query(
      `SELECT 1 FROM notification_sends
        WHERE user_id = $1 AND thread_key = $2 AND sent_at > $3`,
      [userId, key, new Date(at.getTime() - guardMs)],
    )
    return result.rows.length > 0
  }

  async function remember(userId: string, thread: DmThread, at: Date) {
    await pool.query(
      `INSERT INTO notification_sends
         (user_id, thread_key, trip_id, spot_id, sent_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, thread_key) DO UPDATE SET sent_at = EXCLUDED.sent_at`,
      [userId, thread.key, thread.tripId, thread.spotId, at],
    )
  }

  /** Opens the DM channel and posts into it; never throws. */
  async function deliver(
    discordId: string,
    message: FormData | string,
  ): Promise<Outcome> {
    // R-60-10: one wait for a 429 per DM.
    const retry = { left: 1 }
    try {
      const channel = await call(
        '/api/v10/users/@me/channels',
        JSON.stringify({ recipient_id: discordId }),
        retry,
      )
      if (!channel.ok) return channel.outcome
      const channelId = channel.body.id
      if (typeof channelId !== 'string' || !/^\d+$/.test(channelId)) {
        return { kind: 'failed', status: 'bad_reply' }
      }
      const posted = await call(
        `/api/v10/channels/${channelId}/messages`,
        message,
        retry,
      )
      return posted.ok ? { kind: 'sent' } : posted.outcome
    } catch (error) {
      const name = errorName(error)
      return {
        kind: 'failed',
        status: name === 'TimeoutError' ? 'timeout' : 'network',
      }
    }
  }

  async function call(
    path: string,
    body: FormData | string,
    retry: { left: number },
  ): Promise<
    | { ok: true; body: Record<string, unknown> }
    | { ok: false; outcome: Outcome }
  > {
    const headers: Record<string, string> = { authorization: `Bot ${token}` }
    // For FormData fetch sets the multipart boundary itself.
    if (typeof body === 'string') headers['content-type'] = 'application/json'
    const response = await send(new URL(path, config.DISCORD_API_ORIGIN), {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    const reply = await readJson(response)
    if (response.ok) return { ok: true, body: reply }

    if (response.status === 429 && retry.left > 0) {
      const waitMs =
        Number(reply.retry_after ?? response.headers.get('retry-after')) * 1000
      if (waitMs >= 0 && waitMs <= maxRetryWaitMs) {
        retry.left -= 1
        await new Promise((resolve) => setTimeout(resolve, waitMs))
        return call(path, body, retry)
      }
    }
    const refused = response.status === 403 || reply.code === cannotDmCode
    return {
      ok: false,
      outcome: {
        kind: refused ? 'refused' : 'failed',
        status: response.status,
      },
    }
  }

  return {
    notify(event) {
      queue = queue
        .then(() => handle(event))
        .catch((error: unknown) => {
          log('discord notify failed', { status: errorName(error) })
        })
    },
    async idle() {
      // Events queued while waiting are waited for too.
      let seen: Promise<void>
      do {
        seen = queue
        await seen
      } while (seen !== queue)
    },
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown'
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text()
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value === 'object' && value !== null) {
      return value as Record<string, unknown>
    }
  } catch {
    // A proxy's error page; the status says enough.
  }
  return {}
}

/** R-60-09: current, unsuspended members who want this DM, never the author. */
async function loadRecipients(
  pool: Pool,
  event: NotifyEvent,
): Promise<Recipient[]> {
  const messages = !(event.kind === 'comment' && event.edit)
  const result = await pool.query<{
    id: string
    discord_id: string
    locale: DmLocale
    mention: boolean
  }>(
    `
    SELECT u.id, u.discord_id, u.locale,
           (u.notify_mentions AND u.id = ANY($3::uuid[])) AS mention
    FROM trip_members tm
    JOIN users u ON u.id = tm.user_id
    WHERE tm.trip_id = $1
      AND u.id <> $2
      AND u.suspended_at IS NULL
      AND ((u.notify_mentions AND u.id = ANY($3::uuid[]))
           OR ($4::boolean AND u.notify_messages))
    ORDER BY tm.joined_at, u.id
    `,
    [event.tripId, event.authorId, event.mentionedUserIds, messages],
  )
  return result.rows.map((row) => ({
    id: row.id,
    discordId: row.discord_id,
    locale: row.locale,
    mention: row.mention,
  }))
}

type EntryRow = {
  id: string
  name: string | null
  body: string
  created_at: Date
}

/** The thread up to the message of this event; null when it is gone already. */
async function loadThread(
  pool: Pool,
  event: NotifyEvent,
): Promise<DmThread | null> {
  return event.kind === 'comment'
    ? loadCommentThread(pool, event.commentId)
    : loadUpdateThread(pool, event.updateId)
}

async function loadCommentThread(
  pool: Pool,
  commentId: string,
): Promise<DmThread | null> {
  const head = await pool.query<{
    trip_id: string
    spot_id: string
    spot: string
    trip: string
    color: string | null
  }>(
    `
    SELECT s.trip_id, s.id AS spot_id, s.title AS spot, t.name AS trip,
           (SELECT k.color FROM spot_kind_links l
              JOIN spot_kinds k ON k.id = l.kind_id
             WHERE l.spot_id = s.id
             ORDER BY k.sort_order, k.created_at, k.id
             LIMIT 1) AS color
    FROM spot_comments c
    JOIN spots s ON s.id = c.spot_id
    JOIN trips t ON t.id = s.trip_id
    WHERE c.id = $1
    `,
    [commentId],
  )
  const spot = head.rows[0]
  if (!spot) return null
  const rows = await pool.query<EntryRow>(
    `
    SELECT c.id, COALESCE(u.display_name, u.username) AS name, c.body, c.created_at
    FROM spot_comments c
    LEFT JOIN users u ON u.id = c.author_id
    WHERE c.spot_id = $1
      AND (c.created_at, c.id) <=
          (SELECT created_at, id FROM spot_comments WHERE id = $2)
    ORDER BY c.created_at DESC, c.id DESC
    LIMIT $3
    `,
    [spot.spot_id, commentId, snapshotSizes.comment],
  )
  const entries = toEntries(rows.rows, commentId)
  if (!entries) return null
  return {
    key: `spot:${spot.spot_id}`,
    tripId: spot.trip_id,
    spotId: spot.spot_id,
    spotTitle: spot.spot,
    tripName: spot.trip,
    color: spot.color,
    entries,
  }
}

async function loadUpdateThread(
  pool: Pool,
  updateId: string,
): Promise<DmThread | null> {
  const head = await pool.query<{ trip_id: string; trip: string }>(
    `SELECT t.id AS trip_id, t.name AS trip
       FROM trip_updates x JOIN trips t ON t.id = x.trip_id
      WHERE x.id = $1`,
    [updateId],
  )
  const trip = head.rows[0]
  if (!trip) return null
  const rows = await pool.query<EntryRow>(
    `
    SELECT x.id, COALESCE(u.display_name, u.username) AS name, x.body, x.created_at
    FROM trip_updates x
    LEFT JOIN users u ON u.id = x.author_id
    WHERE x.trip_id = $1
      AND (x.created_at, x.id) <=
          (SELECT created_at, id FROM trip_updates WHERE id = $2)
    ORDER BY x.created_at DESC, x.id DESC
    LIMIT $3
    `,
    [trip.trip_id, updateId, snapshotSizes.update],
  )
  const entries = toEntries(rows.rows, updateId)
  if (!entries) return null
  return {
    key: `updates:${trip.trip_id}`,
    tripId: trip.trip_id,
    spotId: null,
    spotTitle: null,
    tripName: trip.trip,
    color: null,
    entries,
  }
}

/** Newest-first rows as an oldest-first snapshot with the new message marked. */
function toEntries(rows: EntryRow[], newId: string): SnapshotEntry[] | null {
  const id = newId.toLowerCase()
  if (!rows.some((row) => row.id === id)) return null
  return rows.reverse().map((row) => ({
    author: row.name,
    body: row.body,
    createdAt: row.created_at,
    isNew: row.id === id,
  }))
}
