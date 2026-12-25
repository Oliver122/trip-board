import {
  cleanStayDate,
  expandTripBBox,
  expandTripBBoxForPoints,
  homeStayErrors,
  spotSchema,
  spotSearchPattern,
  type BBox,
  type CreateSpotBody,
  type PatchSpotBody,
  type Spot,
  type SpotCategory,
  type SpotKindRef,
  type SpotImportBody,
  type SpotListFilters,
  type SpotSort,
} from '@tripboard/shared'
import type { Pool, PoolClient } from 'pg'
import { activity } from '../activity/record.js'
import { latestEditor, stampAgrees, type Editor } from '../live/conflict.js'
import { withTransaction } from '../db/transaction.js'
import { isCheckViolation } from '../http/validate.js'
import { requireTripRole } from '../trips/roles.js'
import { loadKinds, replaceSpotKinds, resolveKinds } from '../kinds/store.js'

type Queryable = Pool | PoolClient

type SpotRow = {
  id: string
  trip_id: string
  title: string
  address: string | null
  lat: number
  lng: number
  base_category: SpotCategory
  display_category: Spot['displayCategory']
  kinds: SpotKindRef[] | string
  plan_count: number
  first_scheduled_at: string | null
  stay_from: string | null
  stay_to: string | null
  is_primary: boolean
  info: string | null
  link: string | null
  created_at: Date
  updated_at: Date
  creator_id: string | null
  creator_name: string | null
  creator_avatar: string | null
  comment_count: number
  unread_comments: number
  vote_count: number
  voted: boolean
}

/** Columns and joins for a spot read; `user` is the SQL placeholder for the viewer. */
const spotSelect = (user: string) => `
SELECT
  s.id,
  s.trip_id,
  s.title,
  s.address,
  s.lat,
  s.lng,
  s.base_category,
  s.display_category,
  s.kinds,
  s.plan_count,
  to_char(s.first_scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS first_scheduled_at,
  s.stay_from::text AS stay_from,
  s.stay_to::text AS stay_to,
  (tr.primary_home_spot_id IS NOT NULL AND s.id = tr.primary_home_spot_id) AS is_primary,
  s.info,
  s.link,
  s.created_at,
  s.updated_at,
  u.id AS creator_id,
  COALESCE(u.display_name, u.username) AS creator_name,
  u.avatar_url AS creator_avatar,
  (SELECT count(*)::int FROM spot_comments c WHERE c.spot_id = s.id) AS comment_count,
  (
    SELECT count(*)::int
    FROM spot_comments c
    JOIN trip_members tm ON tm.trip_id = c.trip_id AND tm.user_id = ${user}
    LEFT JOIN spot_comment_reads r ON r.user_id = ${user} AND r.spot_id = c.spot_id
    WHERE c.spot_id = s.id
      AND c.author_id IS DISTINCT FROM ${user}
      AND c.created_at > tm.joined_at
      AND (r.last_read_at IS NULL OR c.created_at > r.last_read_at)
  ) AS unread_comments,
  (SELECT count(*)::int FROM spot_votes v WHERE v.spot_id = s.id) AS vote_count,
  EXISTS (
    SELECT 1 FROM spot_votes v WHERE v.spot_id = s.id AND v.user_id = ${user}
  ) AS voted
FROM spots_view s
JOIN trips tr ON tr.id = s.trip_id
LEFT JOIN users u ON u.id = s.created_by
`

const primaryRank = `CASE WHEN s.id = tr.primary_home_spot_id THEN 0 ELSE 1 END`

type SpotFailure =
  | {
      ok: false
      status: 400
      fields: Record<string, string>
      error?: string
    }
  | { ok: false; status: 403 | 404 }
  | {
      ok: false
      status: 409
      current: Spot
      updatedBy: Editor | null
    }

const sortOrderSql: Record<SpotSort, string> = {
  scheduled: `(s.first_scheduled_at IS NULL), s.first_scheduled_at, (s.base_category = 'home'), s.primary_kind_order, ${primaryRank}, lower(s.title), s.id`,
  datetime: `s.first_scheduled_at NULLS LAST, ${primaryRank}, lower(s.title), s.id`,
  category: `array_position(ARRAY['kind','planned','home']::display_category[], s.display_category), s.primary_kind_order, ${primaryRank}, lower(s.title), s.id`,
  az: `lower(s.title), s.id`,
  newest: `s.created_at DESC, s.id DESC`,
  votes: `vote_count DESC, lower(s.title), s.id`,
}

export async function listSpots(
  db: Queryable,
  tripId: string,
  userId: string,
  filters: SpotListFilters,
): Promise<
  { ok: true; spots: Spot[]; total: number } | { ok: false; status: 403 | 404 }
> {
  const access = await requireTripRole(db, tripId, userId, 'visitor')
  if (!access.ok) return access
  const totalResult = await db.query<{ total: number }>(
    'SELECT count(*)::int AS total FROM spots WHERE trip_id = $1',
    [tripId],
  )
  const values: unknown[] = [tripId, userId]
  const where = ['s.trip_id = $1']
  const pattern = spotSearchPattern(filters.q)
  if (pattern) {
    values.push(pattern)
    where.push(
      `lower(s.title || ' ' || coalesce(s.address, '') || ' ' || coalesce(s.info, '')) LIKE lower($${values.length}) ESCAPE '!'`,
    )
  }
  const categoryFilter = await categoryCondition(
    db,
    tripId,
    filters.cat,
    values,
  )
  if (categoryFilter) where.push(categoryFilter)
  if (filters.status === 'scheduled') where.push('s.plan_count > 0')
  if (filters.status === 'unscheduled') where.push('s.plan_count = 0')
  if (filters.by) {
    values.push(filters.by)
    where.push(`s.created_by = $${values.length}`)
  }
  if (filters.entry) {
    values.push(filters.entry)
    where.push(
      `EXISTS (SELECT 1 FROM plan_entry_spots p WHERE p.spot_id = s.id AND p.plan_entry_id = $${values.length})`,
    )
  }
  const result = await db.query<SpotRow>(
    `${spotSelect('$2')} WHERE ${where.join(' AND ')} ORDER BY ${sortOrderSql[filters.sort]}`,
    values,
  )
  return {
    ok: true,
    spots: result.rows.map(rowToSpot),
    total: Number(totalResult.rows[0]?.total ?? 0),
  }
}

/**
 * SQL for the `cat` tokens, or null when nothing is left to filter by. A
 * legacy preset name maps to the trip's preset kind; one that no longer exists
 * (and a kind id of another trip) is dropped.
 */
async function categoryCondition(
  db: Queryable,
  tripId: string,
  cat: string[],
  values: unknown[],
): Promise<string | null> {
  if (cat.length === 0) return null
  const kinds = await loadKinds(db, tripId)
  const kindIds = new Set<string>()
  let planned = false
  let home = false
  for (const token of cat.map((entry) => entry.toLowerCase())) {
    if (token === 'planned') planned = true
    else if (token === 'home') home = true
    else if (token === 'must_go' || token === 'maybe') {
      const kind = kinds.find((entry) => entry.preset === token)
      if (kind) kindIds.add(kind.id)
    } else if (kinds.some((entry) => entry.id === token)) kindIds.add(token)
  }
  const parts: string[] = []
  if (kindIds.size > 0) {
    values.push([...kindIds])
    parts.push(
      `EXISTS (SELECT 1 FROM spot_kind_links l WHERE l.spot_id = s.id AND l.kind_id = ANY($${values.length}::uuid[]))`,
    )
  }
  if (planned) parts.push(`s.display_category = 'planned'`)
  if (home) parts.push(`s.base_category = 'home'`)
  return parts.length > 0 ? `(${parts.join(' OR ')})` : null
}

export async function getSpot(
  db: Queryable,
  spotId: string,
  userId: string,
): Promise<Spot | null> {
  const result = await db.query<SpotRow>(
    `${spotSelect('$2')} WHERE s.id = $1`,
    [spotId, userId],
  )
  const row = result.rows[0]
  if (!row) return null
  const access = await requireTripRole(db, row.trip_id, userId, 'visitor')
  if (!access.ok) return null
  return rowToSpot(row)
}

export async function createSpot(
  pool: Pool,
  userId: string,
  tripId: string,
  input: CreateSpotBody,
): Promise<{ ok: true; spot: Spot } | SpotFailure> {
  try {
    return await withTransaction(pool, async (tx) => {
      const access = await requireTripRole(tx, tripId, userId, 'planner')
      if (!access.ok) return access
      const title = input.title.trim()
      const resolved = await resolveKinds(tx, tripId, input)
      if (!resolved.ok) return resolved
      const category: SpotCategory = resolved.home ? 'home' : 'kind'
      const stayFrom =
        category === 'home' ? cleanStayDate(input.stayFrom) : null
      const stayTo = category === 'home' ? cleanStayDate(input.stayTo) : null
      const stayFields = homeStayErrors(
        category,
        input.stayFrom,
        input.stayTo,
        input.primary,
      )
      if (Object.keys(stayFields).length > 0) {
        return { ok: false as const, status: 400 as const, fields: stayFields }
      }
      const inserted = await tx.query<{ id: string }>(
        `
        INSERT INTO spots (
          trip_id, title, address, lat, lng, base_category, info, link,
          stay_from, stay_to, created_by
        )
        VALUES ($1, $2, $3, $4, $5, $6::spot_category, $7, $8, $9, $10, $11)
        RETURNING id
        `,
        [
          tripId,
          title,
          blankToNull(input.address),
          input.lat,
          input.lng,
          category,
          blankToNull(input.info),
          blankToNull(input.link),
          stayFrom,
          stayTo,
          userId,
        ],
      )
      const id = inserted.rows[0]?.id
      if (!id) throw new Error('spot insert failed')
      if (!resolved.home) {
        await replaceSpotKinds(tx, tripId, id, resolved.kindIds)
      }
      if (input.primary) {
        await tx.query(
          `UPDATE trips SET primary_home_spot_id = $2, updated_at = now() WHERE id = $1`,
          [tripId, id],
        )
      }
      await expandTrip(tx, tripId, input.lng, input.lat)
      await activity.record(tx, {
        actor: userId,
        trip: tripId,
        action: 'spot.create',
        entityId: id,
        resource: category === 'home' ? 'home' : 'spot',
        metadata: { spot: title },
      })
      const spot = await getSpot(tx, id, userId)
      if (!spot) throw new Error('spot missing after insert')
      return { ok: true, spot }
    })
  } catch (error) {
    if (isCheckViolation(error)) {
      return { ok: false, status: 400, fields: { body: 'invalid' } }
    }
    throw error
  }
}

export async function importSpots(
  pool: Pool,
  userId: string,
  tripId: string,
  input: SpotImportBody,
): Promise<{ ok: true; created: number; spots: Spot[] } | SpotFailure> {
  try {
    return await withImportTransaction(pool, userId, tripId, input)
  } catch (error) {
    if (isCheckViolation(error)) {
      return { ok: false, status: 400, fields: { body: 'invalid' } }
    }
    throw error
  }
}

async function withImportTransaction(
  pool: Pool,
  userId: string,
  tripId: string,
  input: SpotImportBody,
): Promise<{ ok: true; created: number; spots: Spot[] } | SpotFailure> {
  return withTransaction(pool, async (tx) => {
    const access = await requireTripRole(tx, tripId, userId, 'planner')
    if (!access.ok) return access
    const resolved = await resolveKinds(tx, tripId, input)
    if (!resolved.ok) return resolved
    const category: SpotCategory = resolved.home ? 'home' : 'kind'
    const columns = 9
    const values: unknown[] = []
    const placeholders = input.spots.map((spot, index) => {
      const base = index * columns
      values.push(
        tripId,
        spot.title.trim(),
        blankToNull(spot.address),
        spot.lat,
        spot.lng,
        category,
        blankToNull(spot.info),
        blankToNull(spot.link),
        userId,
      )
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}::spot_category, $${base + 7}, $${base + 8}, $${base + 9})`
    })
    const inserted = await tx.query<{ id: string }>(
      `
      INSERT INTO spots (
        trip_id, title, address, lat, lng, base_category, info, link, created_by
      )
      VALUES ${placeholders.join(', ')}
      RETURNING id
      `,
      values,
    )
    const ids = inserted.rows.map((row) => row.id)
    if (!resolved.home) {
      await tx.query(
        `
        INSERT INTO spot_kind_links (trip_id, spot_id, kind_id)
        SELECT $1, s, k FROM unnest($2::uuid[]) AS s CROSS JOIN unnest($3::uuid[]) AS k
        `,
        [tripId, ids, resolved.kindIds],
      )
    }
    const tripName = await expandTripForImport(tx, tripId, input.spots)
    await activity.record(tx, {
      actor: userId,
      trip: tripId,
      action: 'spot.import',
      resource: 'spot',
      metadata: {
        trip: tripName,
        count: ids.length,
        source: input.source,
      },
    })
    const result = await tx.query<SpotRow>(
      `${spotSelect('$2')} WHERE s.id = ANY($1::uuid[])`,
      [ids, userId],
    )
    const byId = new Map(result.rows.map((row) => [row.id, rowToSpot(row)]))
    const spots = ids
      .map((id) => byId.get(id))
      .filter((spot): spot is Spot => spot != null)
    return { ok: true, created: spots.length, spots }
  })
}

async function expandTripForImport(
  tx: PoolClient,
  tripId: string,
  points: readonly { lng: number; lat: number }[],
): Promise<string> {
  const result = await tx.query<{
    name: string
    bbox_min_lng: number
    bbox_min_lat: number
    bbox_max_lng: number
    bbox_max_lat: number
  }>(
    `
    SELECT name, bbox_min_lng, bbox_min_lat, bbox_max_lng, bbox_max_lat
    FROM trips
    WHERE id = $1
    FOR UPDATE
    `,
    [tripId],
  )
  const row = result.rows[0]
  if (!row) throw new Error('trip missing during spot import')
  const current: BBox = {
    minLng: row.bbox_min_lng,
    minLat: row.bbox_min_lat,
    maxLng: row.bbox_max_lng,
    maxLat: row.bbox_max_lat,
  }
  const next = expandTripBBoxForPoints(current, points)
  if (next !== current) {
    await tx.query(
      `
      UPDATE trips
      SET bbox_min_lng = $2,
          bbox_min_lat = $3,
          bbox_max_lng = $4,
          bbox_max_lat = $5,
          updated_at = now()
      WHERE id = $1
      `,
      [tripId, next.minLng, next.minLat, next.maxLng, next.maxLat],
    )
  }
  return row.name
}

export async function updateSpot(
  pool: Pool,
  userId: string,
  spotId: string,
  patch: PatchSpotBody,
  expectedUpdatedAt: string | null = null,
): Promise<{ ok: true; spot: Spot } | SpotFailure> {
  try {
    return await withTransaction(pool, async (tx) => {
      const current = await loadSpotForWrite(tx, spotId, userId)
      if (!current.ok) return current
      const stamp = await stampAgrees(tx, 'spots', spotId, expectedUpdatedAt)
      if (stamp === 'missing') return { ok: false, status: 404 }
      if (stamp === 'conflict') {
        return {
          ok: false,
          status: 409,
          current: current.spot,
          updatedBy: await latestEditor(tx, spotId),
        }
      }
      const title =
        patch.title !== undefined ? patch.title.trim() : current.spot.title
      const lat = patch.lat !== undefined ? patch.lat : current.spot.lat
      const lng = patch.lng !== undefined ? patch.lng : current.spot.lng
      const changesKinds =
        patch.kindIds !== undefined || patch.category !== undefined
      const resolved = changesKinds
        ? await resolveKinds(tx, current.spot.tripId, patch)
        : null
      if (resolved && !resolved.ok) return resolved
      const address =
        patch.address !== undefined
          ? blankToNull(patch.address)
          : current.spot.address
      const info =
        patch.info !== undefined ? blankToNull(patch.info) : current.spot.info
      const link =
        patch.link !== undefined ? blankToNull(patch.link) : current.spot.link
      const category: SpotCategory = resolved
        ? resolved.home
          ? 'home'
          : 'kind'
        : current.spot.baseCategory
      const stay = mergedStay(current.spot, patch, category)
      if (!stay.ok) return stay
      await tx.query(
        `
        UPDATE spots
        SET title = $2,
            address = $3,
            lat = $4,
            lng = $5,
            base_category = $6::spot_category,
            info = $7,
            link = $8,
            stay_from = $9,
            stay_to = $10,
            updated_at = now()
        WHERE id = $1
        `,
        [
          spotId,
          title,
          address,
          lat,
          lng,
          category,
          info,
          link,
          stay.stayFrom,
          stay.stayTo,
        ],
      )
      if (resolved) {
        await replaceSpotKinds(
          tx,
          current.spot.tripId,
          spotId,
          resolved.home ? [] : resolved.kindIds,
        )
      }
      if (patch.primary === true && category === 'home') {
        await tx.query(
          `UPDATE trips SET primary_home_spot_id = $2, updated_at = now() WHERE id = $1`,
          [current.spot.tripId, spotId],
        )
      } else if (patch.primary === false) {
        await tx.query(
          `
          UPDATE trips
          SET primary_home_spot_id = NULL, updated_at = now()
          WHERE id = $1 AND primary_home_spot_id = $2
          `,
          [current.spot.tripId, spotId],
        )
      }
      await expandTrip(tx, current.spot.tripId, lng, lat)
      await activity.record(tx, {
        actor: userId,
        trip: current.spot.tripId,
        action: 'spot.update',
        entityId: spotId,
        resource: category === 'home' ? 'home' : 'spot',
        metadata: { spot: title },
      })
      const spot = await getSpot(tx, spotId, userId)
      if (!spot) throw new Error('spot missing after update')
      return { ok: true, spot }
    })
  } catch (error) {
    if (isCheckViolation(error)) {
      return { ok: false, status: 400, fields: { body: 'invalid' } }
    }
    throw error
  }
}

export async function deleteSpot(
  pool: Pool,
  userId: string,
  spotId: string,
  expectedUpdatedAt: string | null = null,
): Promise<{ ok: true } | SpotFailure> {
  return withTransaction(pool, async (tx) => {
    const current = await loadSpotForWrite(tx, spotId, userId)
    if (!current.ok) return current
    const stamp = await stampAgrees(tx, 'spots', spotId, expectedUpdatedAt)
    if (stamp === 'missing') return { ok: false, status: 404 }
    if (stamp === 'conflict') {
      return {
        ok: false,
        status: 409,
        current: current.spot,
        updatedBy: await latestEditor(tx, spotId),
      }
    }
    await activity.record(tx, {
      actor: userId,
      trip: current.spot.tripId,
      action: 'spot.delete',
      entityId: spotId,
      resource: current.spot.baseCategory === 'home' ? 'home' : 'spot',
      metadata: { spot: current.spot.title },
    })
    await tx.query('DELETE FROM spots WHERE id = $1', [spotId])
    return { ok: true }
  })
}

async function loadSpotForWrite(
  db: Queryable,
  spotId: string,
  userId: string,
): Promise<{ ok: true; spot: Spot } | { ok: false; status: 403 | 404 }> {
  const result = await db.query<{ trip_id: string }>(
    'SELECT trip_id FROM spots WHERE id = $1',
    [spotId],
  )
  const tripId = result.rows[0]?.trip_id
  if (!tripId) return { ok: false, status: 404 }
  const access = await requireTripRole(db, tripId, userId, 'planner')
  if (!access.ok) return access
  const spot = await getSpot(db, spotId, userId)
  if (!spot) return { ok: false, status: 404 }
  return { ok: true, spot }
}

async function expandTrip(
  tx: PoolClient,
  tripId: string,
  lng: number,
  lat: number,
): Promise<void> {
  const result = await tx.query<{
    bbox_min_lng: number
    bbox_min_lat: number
    bbox_max_lng: number
    bbox_max_lat: number
  }>(
    `
    SELECT bbox_min_lng, bbox_min_lat, bbox_max_lng, bbox_max_lat
    FROM trips
    WHERE id = $1
    FOR UPDATE
    `,
    [tripId],
  )
  const row = result.rows[0]
  if (!row) throw new Error('trip missing during spot save')
  const current: BBox = {
    minLng: row.bbox_min_lng,
    minLat: row.bbox_min_lat,
    maxLng: row.bbox_max_lng,
    maxLat: row.bbox_max_lat,
  }
  const next = expandTripBBox(current, lng, lat)
  if (next === current) return
  await tx.query(
    `
    UPDATE trips
    SET bbox_min_lng = $2,
        bbox_min_lat = $3,
        bbox_max_lng = $4,
        bbox_max_lat = $5,
        updated_at = now()
    WHERE id = $1
    `,
    [tripId, next.minLng, next.minLat, next.maxLng, next.maxLat],
  )
}

function mergedStay(
  current: Spot,
  patch: PatchSpotBody,
  category: SpotCategory,
):
  | { ok: true; stayFrom: string | null; stayTo: string | null }
  | { ok: false; status: 400; fields: Record<string, string> } {
  const sentStay =
    (patch.stayFrom != null && patch.stayFrom.trim() !== '') ||
    (patch.stayTo != null && patch.stayTo.trim() !== '')
  if (category !== 'home') {
    if (sentStay || patch.primary === true) {
      return {
        ok: false,
        status: 400,
        fields: homeStayErrors(
          category,
          sentStay ? patch.stayFrom : null,
          sentStay ? patch.stayTo : null,
          patch.primary,
        ),
      }
    }
    return { ok: true, stayFrom: null, stayTo: null }
  }
  const stayFrom =
    patch.stayFrom !== undefined
      ? cleanStayDate(patch.stayFrom)
      : current.stayFrom
  const stayTo =
    patch.stayTo !== undefined ? cleanStayDate(patch.stayTo) : current.stayTo
  const fields = homeStayErrors(category, stayFrom, stayTo, false)
  if (Object.keys(fields).length > 0) {
    return { ok: false, status: 400, fields }
  }
  return { ok: true, stayFrom, stayTo }
}

function blankToNull(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

function rowToSpot(row: SpotRow): Spot {
  return spotSchema.parse({
    id: row.id,
    tripId: row.trip_id,
    title: row.title,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    baseCategory: row.base_category,
    displayCategory: row.display_category,
    kinds: typeof row.kinds === 'string' ? JSON.parse(row.kinds) : row.kinds,
    planCount: Number(row.plan_count),
    firstScheduledAt: row.first_scheduled_at,
    stayFrom: row.stay_from,
    stayTo: row.stay_to,
    primary: row.is_primary,
    info: row.info,
    link: row.link,
    createdBy: row.creator_id
      ? {
          id: row.creator_id,
          name: row.creator_name ?? '',
          avatar: row.creator_avatar,
        }
      : null,
    commentCount: Number(row.comment_count),
    unreadComments: Number(row.unread_comments),
    voteCount: Number(row.vote_count),
    voted: row.voted,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  })
}
