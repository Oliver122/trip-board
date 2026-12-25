import { createHash, randomBytes } from 'node:crypto'
import { inviteCodeFromPath, type MeResponse } from '@tripboard/shared'
import type { Pool, PoolClient } from 'pg'
import type { AppConfig } from '../config.js'
import {
  SEEN_INTERVAL,
  SESSION_TTL_MS,
  SLIDE_IF_REMAINING_UNDER_MS,
} from './cookies.js'
import { avatarUrl, type DiscordProfile } from './discord.js'

type Queryable = Pool | PoolClient

/** `GET /me` without the one field that comes from the server config. */
export type SessionUser = Omit<MeResponse, 'discordNotificationsAvailable'>

type MePatch = {
  locale?: 'en' | 'de'
  notifyMessages?: boolean
  notifyMentions?: boolean
  compressPhotos?: boolean
}

type UserRow = {
  id: string
  discord_id: string
  username: string
  display_name: string | null
  avatar_url: string | null
  locale: 'en' | 'de'
  app_role: 'user' | 'admin'
  suspended_at: Date | null
  suspended_reason: string | null
  notify_messages: boolean
  notify_mentions: boolean
  compress_photos: boolean
}

type AuthSession = {
  user: SessionUser
  slid: boolean
}

type LoginResult =
  | { kind: 'ok'; token: string; next: string }
  | { kind: 'suspended'; reason: string | null }
  | { kind: 'signups_disabled' }

const userColumns = `id, discord_id, username, display_name, avatar_url, locale, app_role, suspended_at, suspended_reason, notify_messages, notify_mentions, compress_photos`

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function toMe(row: UserRow): SessionUser {
  return {
    id: row.id,
    discordId: row.discord_id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    locale: row.locale,
    appRole: row.app_role,
    notifyMessages: row.notify_messages,
    notifyMentions: row.notify_mentions,
    compressPhotos: row.compress_photos,
  }
}

export async function loginWithDiscord(
  pool: Pool,
  config: AppConfig,
  profile: DiscordProfile,
  next: string,
  now: Date,
  userAgent: string | null,
): Promise<LoginResult> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const existing = await client.query<UserRow>(
      `SELECT ${userColumns} FROM users WHERE discord_id = $1 FOR UPDATE`,
      [profile.id],
    )
    const current = existing.rows[0]
    const promote = config.adminDiscordIds.includes(profile.id)

    if (current?.suspended_at) {
      await client.query(
        `
        UPDATE users
        SET username = $2,
            display_name = $3,
            avatar_url = $4,
            app_role = CASE
              WHEN $5::bool OR app_role = 'admin' THEN 'admin'::app_role
              ELSE app_role
            END
        WHERE id = $1
        `,
        [
          current.id,
          profile.username,
          profile.globalName,
          avatarUrl(profile),
          promote,
        ],
      )
      await client.query('COMMIT')
      return { kind: 'suspended', reason: current.suspended_reason }
    }

    if (!current) {
      const allowed = await signupAllowed(client, config, profile.id, next, now)
      if (!allowed) {
        await client.query('ROLLBACK')
        return { kind: 'signups_disabled' }
      }
    }

    const saved = current
      ? await updateUser(client, current.id, profile, now, promote)
      : await insertUser(client, profile, now, promote)
    const token = await insertSession(client, saved.id, now, userAgent)
    await client.query(
      `
      INSERT INTO activity_events (actor_id, action, entity_id, metadata)
      VALUES ($1, 'user.login', $1, $2::jsonb)
      `,
      [saved.id, JSON.stringify({ username: saved.username })],
    )
    await client.query('COMMIT')
    return { kind: 'ok', token, next }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function signupAllowed(
  client: PoolClient,
  config: AppConfig,
  discordId: string,
  next: string,
  now: Date,
): Promise<boolean> {
  if (config.adminDiscordIds.includes(discordId)) return true
  const settings = await client.query<{ signups_enabled: boolean }>(
    'SELECT signups_enabled FROM app_settings WHERE id = true',
  )
  if (settings.rows[0]?.signups_enabled !== false) return true
  const code = inviteCodeFromPath(next)
  if (!code) return false
  const invite = await client.query(
    `
    SELECT 1
    FROM trip_invites
    WHERE code = $1 AND used_at IS NULL AND revoked_at IS NULL
      AND expires_at > $2
    LIMIT 1
    `,
    [code, now],
  )
  return (invite.rowCount ?? 0) > 0
}

async function insertUser(
  client: PoolClient,
  profile: DiscordProfile,
  now: Date,
  promote: boolean,
): Promise<UserRow> {
  const result = await client.query<UserRow>(
    `
    INSERT INTO users (discord_id, username, display_name, avatar_url, last_login_at, app_role)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING ${userColumns}
    `,
    [
      profile.id,
      profile.username,
      profile.globalName,
      avatarUrl(profile),
      now,
      promote ? 'admin' : 'user',
    ],
  )
  const row = result.rows[0]
  if (!row) throw new Error('user insert failed')
  return row
}

async function updateUser(
  client: PoolClient,
  id: string,
  profile: DiscordProfile,
  now: Date,
  promote: boolean,
): Promise<UserRow> {
  const result = await client.query<UserRow>(
    `
    UPDATE users
    SET username = $2,
        display_name = $3,
        avatar_url = $4,
        last_login_at = $5,
        app_role = CASE
          WHEN $6::bool OR app_role = 'admin' THEN 'admin'::app_role
          ELSE app_role
        END
    WHERE id = $1
    RETURNING ${userColumns}
    `,
    [
      id,
      profile.username,
      profile.globalName,
      avatarUrl(profile),
      now,
      promote,
    ],
  )
  const row = result.rows[0]
  if (!row) throw new Error('user update failed')
  return row
}

async function insertSession(
  client: Queryable,
  userId: string,
  now: Date,
  userAgent: string | null,
): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS)
  await client.query(
    `
    INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent)
    VALUES ($1, $2, $3, $4, $5)
    `,
    [hashSessionToken(token), userId, now, expiresAt, userAgent],
  )
  return token
}

/** R-63-02: whose session this is, without sliding it or marking the user seen. */
export async function sessionUserId(
  pool: Pool,
  token: string,
  now: Date,
): Promise<string | null> {
  if (token.length < 32 || token.length > 128) return null
  const found = await pool.query<{ user_id: string }>(
    'SELECT user_id FROM sessions WHERE id = $1 AND expires_at > $2',
    [hashSessionToken(token), now],
  )
  return found.rows[0]?.user_id ?? null
}

export async function authenticate(
  pool: Pool,
  token: string,
  now: Date,
): Promise<AuthSession | null> {
  if (token.length < 32 || token.length > 128) return null
  const id = hashSessionToken(token)
  const found = await pool.query<UserRow & { expires_at: Date }>(
    `
    SELECT s.expires_at, u.id, u.discord_id, u.username, u.display_name,
           u.avatar_url, u.locale, u.app_role, u.suspended_at, u.suspended_reason,
           u.notify_messages, u.notify_mentions, u.compress_photos
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.id = $1
    `,
    [id],
  )
  const row = found.rows[0]
  if (!row) return null
  if (row.suspended_at || row.expires_at.getTime() <= now.getTime()) {
    await pool.query('DELETE FROM sessions WHERE id = $1', [id])
    return null
  }

  let slid = false
  const remaining = row.expires_at.getTime() - now.getTime()
  if (remaining < SLIDE_IF_REMAINING_UNDER_MS) {
    await pool.query('UPDATE sessions SET expires_at = $2 WHERE id = $1', [
      id,
      new Date(now.getTime() + SESSION_TTL_MS),
    ])
    slid = true
  }

  await pool.query(
    `
    UPDATE users
    SET last_seen_at = $2
    WHERE id = $1
      AND (last_seen_at IS NULL OR last_seen_at <= $2::timestamptz - $3::interval)
    `,
    [row.id, now, SEEN_INTERVAL],
  )

  return { user: toMe(row), slid }
}

const notifyFlags = [
  { key: 'notifyMessages', column: 'notify_messages', kind: 'messages' },
  { key: 'notifyMentions', column: 'notify_mentions', kind: 'mentions' },
] as const

/**
 * `PATCH /me`: stores the given fields and records `user.locale_update` for a
 * locale, `user.notifications_update` for each flag that changed (R-60-02) and
 * `user.compress_photos_update` when the compress setting changed (R-67-20).
 */
export async function updateMe(
  pool: Pool,
  userId: string,
  patch: MePatch,
  now: Date,
): Promise<SessionUser | null> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const before = await client.query<UserRow>(
      `SELECT ${userColumns} FROM users WHERE id = $1 FOR UPDATE`,
      [userId],
    )
    const current = before.rows[0]
    if (!current) {
      await client.query('ROLLBACK')
      return null
    }
    const result = await client.query<UserRow>(
      `
      UPDATE users
      SET locale = COALESCE($2, locale),
          notify_messages = COALESCE($3, notify_messages),
          notify_mentions = COALESCE($4, notify_mentions),
          compress_photos = COALESCE($5, compress_photos)
      WHERE id = $1
      RETURNING ${userColumns}
      `,
      [
        userId,
        patch.locale ?? null,
        patch.notifyMessages ?? null,
        patch.notifyMentions ?? null,
        patch.compressPhotos ?? null,
      ],
    )
    const row = result.rows[0]
    if (!row) throw new Error('user update failed')
    const events: [string, Record<string, unknown>][] = []
    if (patch.locale) {
      events.push(['user.locale_update', { locale: patch.locale }])
    }
    for (const flag of notifyFlags) {
      const enabled = row[flag.column]
      if (enabled !== current[flag.column]) {
        events.push(['user.notifications_update', { kind: flag.kind, enabled }])
      }
    }
    if (row.compress_photos !== current.compress_photos) {
      events.push([
        'user.compress_photos_update',
        { enabled: row.compress_photos },
      ])
    }
    for (const [action, metadata] of events) {
      await client.query(
        `
        INSERT INTO activity_events (actor_id, action, entity_id, metadata, created_at)
        VALUES ($1, $2, $1, $3::jsonb, $4)
        `,
        [userId, action, JSON.stringify(metadata), now],
      )
    }
    await client.query('COMMIT')
    return toMe(row)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function deleteSession(
  pool: Pool,
  token: string,
): Promise<boolean> {
  if (token.length < 32 || token.length > 128) return false
  const result = await pool.query('DELETE FROM sessions WHERE id = $1', [
    hashSessionToken(token),
  ])
  return (result.rowCount ?? 0) > 0
}

const seededDevUsernames = ['sven', 'aiko', 'tom'] as const

export async function listDevUsers(pool: Pool): Promise<{
  users: {
    discordId: string
    username: string
    displayName: string | null
    appRole: 'user' | 'admin'
  }[]
}> {
  const result = await pool.query<UserRow>(
    `
    SELECT ${userColumns}
    FROM users
    WHERE username = ANY($1::text[])
    ORDER BY array_position($1::text[], username)
    `,
    [seededDevUsernames],
  )
  return {
    users: result.rows.map((row) => ({
      discordId: row.discord_id,
      username: row.username,
      displayName: row.display_name,
      appRole: row.app_role,
    })),
  }
}

export async function loginDevUser(
  pool: Pool,
  config: AppConfig,
  discordId: string,
  now: Date,
  userAgent: string | null,
): Promise<
  | { kind: 'ok'; token: string; user: SessionUser }
  | { kind: 'missing' }
  | { kind: 'suspended'; reason: string | null }
> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const found = await client.query<UserRow>(
      `SELECT ${userColumns} FROM users WHERE discord_id = $1 FOR UPDATE`,
      [discordId],
    )
    const user = found.rows[0]
    if (!user) {
      await client.query('ROLLBACK')
      return { kind: 'missing' }
    }
    const promote = config.adminDiscordIds.includes(discordId)
    if (user.suspended_at) {
      await client.query(
        `
        UPDATE users
        SET app_role = CASE
          WHEN $2::bool OR app_role = 'admin' THEN 'admin'::app_role
          ELSE app_role
        END
        WHERE id = $1
        `,
        [user.id, promote],
      )
      await client.query('COMMIT')
      return { kind: 'suspended', reason: user.suspended_reason }
    }
    const saved = await client.query<UserRow>(
      `
      UPDATE users
      SET last_login_at = $2,
          app_role = CASE
            WHEN $3::bool OR app_role = 'admin' THEN 'admin'::app_role
            ELSE app_role
          END
      WHERE id = $1
      RETURNING ${userColumns}
      `,
      [user.id, now, promote],
    )
    const row = saved.rows[0]
    if (!row) throw new Error('user update failed')
    const token = await insertSession(client, row.id, now, userAgent)
    await client.query(
      `
      INSERT INTO activity_events (actor_id, action, entity_id, metadata)
      VALUES ($1, 'user.login', $1, $2::jsonb)
      `,
      [row.id, JSON.stringify({ username: row.username })],
    )
    await client.query('COMMIT')
    return { kind: 'ok', token, user: toMe(row) }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function loginForTest(
  pool: Pool,
  discordId: string,
  now: Date,
  userAgent: string | null,
): Promise<
  | { kind: 'ok'; token: string; user: SessionUser }
  | { kind: 'suspended'; reason: string | null }
> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      `
      INSERT INTO users (discord_id, username)
      VALUES ($1, $2)
      ON CONFLICT (discord_id) DO NOTHING
      `,
      [discordId, `u${discordId}`],
    )
    const found = await client.query<UserRow>(
      `SELECT ${userColumns} FROM users WHERE discord_id = $1 FOR UPDATE`,
      [discordId],
    )
    const user = found.rows[0]
    if (!user) throw new Error('test user missing')
    if (user.suspended_at) {
      await client.query('COMMIT')
      return { kind: 'suspended', reason: user.suspended_reason }
    }
    const token = await insertSession(client, user.id, now, userAgent)
    await client.query('COMMIT')
    return { kind: 'ok', token, user: toMe(user) }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
