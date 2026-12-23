import { randomUUID } from 'node:crypto'
import {
  photoLimits,
  photoSchema,
  type ImageOriginal,
  type ImageZoom,
  type PatchImageBody,
  type Photo,
  type PlaceSource,
  type Quota,
} from '@tripboard/shared'
import type { Pool, PoolClient } from 'pg'
import { activity } from '../activity/record.js'
import { withTransaction } from '../db/transaction.js'
import { requireTripRole } from '../trips/roles.js'
import type { ProcessedUpload } from './process.js'
import { signImagePath, type SignedFile } from './sign.js'
import type { ObjectStorage } from './storage.js'
import { endUpload, openUploads, recordUpload } from './uploads.js'

type ImageRecord = {
  id: string
  tripId: string
  spotId: string | null
  url: string
  bytes: number
  width: number
  height: number
  sortOrder: number
  createdAt: string
  sourceUrl: string | null
  credit: string | null
  license: string | null
  // Step 47: the photo's own point, camera time and caption.
  lat: number | null
  lng: number | null
  takenAt: string | null
  placeSource: PlaceSource | null
  caption: string | null
  // Step 67: the zoom file and, for the uploader, the kept original.
  zoom: ImageZoom | null
  original: ImageOriginal | null
}

/** The columns of the step 67 files, in image and photo rows. */
type FileRow = {
  uploaded_by: string | null
  original_bytes: number | null
  zoom_bytes: number | null
  full_width: number | null
  full_height: number | null
}

type ImageRow = FileRow & {
  id: string
  trip_id: string
  spot_id: string | null
  bytes: number
  width: number
  height: number
  sort_order: number
  created_at: Date
  source_url: string | null
  credit: string | null
  license: string | null
  lat: number | null
  lng: number | null
  taken_at: string | null
  place_source: PlaceSource | null
  caption: string | null
}

// taken_at is a timestamp without a zone: read as text so it is never shifted.
const imageColumns = `id, trip_id, spot_id, bytes, width, height, sort_order, created_at, source_url, credit, license,
  lat, lng, to_char(taken_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS taken_at, place_source, caption,
  uploaded_by, original_bytes, zoom_bytes, full_width, full_height`

type PhotoRow = FileRow & {
  id: string
  trip_id: string
  bytes: number
  width: number
  height: number
  lat: number | null
  lng: number | null
  taken_at: string | null
  spot_id: string | null
  spot_title: string | null
  place_source: PlaceSource | null
  caption: string | null
  uploader_name: string | null
  created_at: Date
}

// Own point, else the spot's point (R-47-03).
const photoSelect = `
  SELECT i.id, i.trip_id, i.bytes, i.width, i.height,
    COALESCE(i.lat, s.lat) AS lat, COALESCE(i.lng, s.lng) AS lng,
    to_char(i.taken_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS taken_at,
    i.spot_id, s.title AS spot_title, i.place_source, i.caption,
    i.uploaded_by, COALESCE(u.display_name, u.username) AS uploader_name,
    i.created_at, i.original_bytes, i.zoom_bytes, i.full_width, i.full_height
  FROM images i
  LEFT JOIN spots s ON s.id = i.spot_id
  LEFT JOIN users u ON u.id = i.uploaded_by
`

/** Photobook fields of an upload (R-47-02). */
type PhotoInput = {
  lat?: number
  lng?: number
  takenAt?: string
  spotId?: string
  caption?: string
}

/** Where a photo came from, for URL and Commons photos (R-34-05, R-34-06). */
export type ImageSource = {
  kind: 'url' | 'commons'
  url: string | null
  credit: string | null
  license: string | null
}

class QuotaExceeded extends Error {
  constructor(readonly quota: Quota) {
    super('quota')
  }
}

class AlreadyAdded extends Error {}
class NotFound extends Error {}

/** Planner access to a spot, checked before anything is downloaded. */
export async function planSpotAccess(
  db: Pool,
  spotId: string,
  userId: string,
): Promise<{ ok: true } | { ok: false; status: 403 | 404 }> {
  const spot = await spotTrip(db, spotId)
  if (!spot) return { ok: false, status: 404 }
  const access = await requireTripRole(db, spot.tripId, userId, 'planner')
  return access.ok ? { ok: true } : access
}

export async function hasSourceImage(
  db: Pool | PoolClient,
  spotId: string,
  sourceUrl: string,
): Promise<boolean> {
  const result = await db.query(
    'SELECT 1 FROM images WHERE spot_id = $1 AND source_url = $2',
    [spotId, sourceUrl],
  )
  return (result.rowCount ?? 0) > 0
}

export async function uploadsEnabled(db: Pool | PoolClient): Promise<boolean> {
  const result = await db.query<{ uploads_enabled: boolean }>(
    'SELECT uploads_enabled FROM app_settings',
  )
  return result.rows[0]?.uploads_enabled ?? true
}

export async function readQuota(
  db: Pool | PoolClient,
  userId: string,
): Promise<Quota | null> {
  const result = await db.query<{
    used_images: number
    max_images: number
    used_bytes: string | number
    max_bytes: string | number
    max_file_bytes: string | number
  }>(
    `
    SELECT used_images, max_images, used_bytes, max_bytes, max_file_bytes
    FROM user_quota_usage
    WHERE user_id = $1
    `,
    [userId],
  )
  const row = result.rows[0]
  if (!row) return null
  return {
    usedImages: Number(row.used_images),
    maxImages: Number(row.max_images),
    usedBytes: Number(row.used_bytes),
    maxBytes: Number(row.max_bytes),
    maxFileBytes: Number(row.max_file_bytes),
  }
}

export async function listImages(
  pool: Pool,
  spotId: string,
  userId: string,
  secret: string,
  now: Date,
): Promise<
  | { ok: true; images: ImageRecord[]; uploadsEnabled: boolean }
  | { ok: false; status: 403 | 404 }
> {
  const spot = await spotTrip(pool, spotId)
  if (!spot) return { ok: false, status: 404 }
  const access = await requireTripRole(pool, spot.tripId, userId, 'visitor')
  if (!access.ok) return access
  const rows = await pool.query<ImageRow>(
    `
    SELECT ${imageColumns}
    FROM images
    WHERE spot_id = $1
    ORDER BY sort_order, created_at, id
    `,
    [spotId],
  )
  return {
    ok: true,
    images: rows.rows.map((row) => toImage(row, userId, secret, now)),
    uploadsEnabled: await uploadsEnabled(pool),
  }
}

export async function getImage(
  pool: Pool,
  imageId: string,
  userId: string,
  secret: string,
  now: Date,
): Promise<
  { ok: true; image: ImageRecord } | { ok: false; status: 403 | 404 }
> {
  const row = await pool.query<ImageRow>(
    `
    SELECT ${imageColumns}
    FROM images
    WHERE id = $1
    `,
    [imageId],
  )
  const image = row.rows[0]
  if (!image) return { ok: false, status: 404 }
  const access = await requireTripRole(pool, image.trip_id, userId, 'visitor')
  if (!access.ok) return access
  return { ok: true, image: toImage(image, userId, secret, now) }
}

/** The bytes of a signed file; null when the photo does not have it. */
export async function readImageBytes(
  pool: Pool,
  storage: ObjectStorage,
  imageId: string,
  file: SignedFile = 'display',
): Promise<Buffer | null> {
  const column = file === 'zoom' ? 'zoom_key' : 'storage_key'
  const row = await pool.query<{ key: string | null }>(
    `SELECT ${column} AS key FROM images WHERE id = $1`,
    [imageId],
  )
  const key = row.rows[0]?.key
  if (!key) return null
  return storage.get(key)
}

const originalExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
}

/**
 * R-67-11: the kept original, for its uploader who is still a member. A
 * non-member or a photo without an original is 404, another member 403.
 */
export async function readOriginal(
  pool: Pool,
  storage: ObjectStorage,
  imageId: string,
  userId: string,
): Promise<
  | { ok: true; bytes: Buffer; mime: string; filename: string }
  | { ok: false; status: 403 | 404 }
> {
  const result = await pool.query<{
    trip_id: string
    uploaded_by: string | null
    original_key: string | null
    original_mime: string | null
  }>(
    'SELECT trip_id, uploaded_by, original_key, original_mime FROM images WHERE id = $1',
    [imageId],
  )
  const row = result.rows[0]
  if (!row?.original_key || !row.original_mime) {
    return { ok: false, status: 404 }
  }
  const access = await requireTripRole(pool, row.trip_id, userId, 'visitor')
  if (!access.ok) return access
  if (row.uploaded_by !== userId) return { ok: false, status: 403 }
  return {
    ok: true,
    bytes: await storage.get(row.original_key),
    mime: row.original_mime,
    filename: `${imageId}.${originalExtensions[row.original_mime]}`,
  }
}

/** Where an upload goes: a spot's gallery or the trip's photobook (R-47-02). */
export type UploadTarget =
  { spotId: string } | { tripId: string; photo: PhotoInput }

export async function storeImage(
  pool: Pool,
  storage: ObjectStorage,
  input: {
    userId: string
    target: UploadTarget
    files: ProcessedUpload
    /** The uploaded file, kept byte for byte (R-67-01). */
    original?: { data: Buffer; mime: string }
    secret: string
    now: Date
    beforeInsert?: () => Promise<void>
    source?: ImageSource
    /** R-67-07: a photo from the web, which stays in its spot's gallery. */
    fromWeb?: boolean
  },
): Promise<
  | { ok: true; image: ImageRecord; photo?: Photo }
  | { ok: false; status: 403 | 404 | 409 | 413; quota?: Quota }
> {
  const target = input.target
  const spot = 'spotId' in target ? await spotTrip(pool, target.spotId) : null
  if ('spotId' in target && !spot) return { ok: false, status: 404 }
  const tripId = spot ? spot.tripId : 'tripId' in target ? target.tripId : ''
  const access = await requireTripRole(pool, tripId, input.userId, 'planner')
  if (!access.ok) return access

  const imageId = randomUUID()
  const base = spot
    ? `trips/${tripId}/spots/${spot.id}/${imageId}`
    : `trips/${tripId}/photos/${imageId}`
  const { image: display, zoom } = input.files
  const { original } = input
  const key = `${base}.webp`
  const originalKey = original
    ? `${base}-original.${originalExtensions[original.mime]}`
    : null
  const zoomKey = zoom ? `${base}-zoom.jpg` : null
  const blobs = [
    { key, body: display.data, type: 'image/webp' },
    ...(original && originalKey
      ? [{ key: originalKey, body: original.data, type: original.mime }]
      : []),
    ...(zoom && zoomKey
      ? [{ key: zoomKey, body: zoom.data, type: 'image/jpeg' }]
      : []),
  ]
  const keys = blobs.map((blob) => blob.key)
  const totalBytes = blobs.reduce((sum, blob) => sum + blob.body.length, 0)
  const photo = 'photo' in target ? target.photo : null
  const hasPoint = photo?.lat !== undefined && photo.lng !== undefined

  // Everything that can refuse the upload; answers the spot it belongs to.
  const check = async (
    db: Pool | PoolClient,
  ): Promise<{ id: string; title: string } | null> => {
    const quota = await readQuota(db, input.userId)
    if (!quota) throw new NotFound()
    const allowed =
      quota.usedImages + 1 <= quota.maxImages &&
      quota.usedBytes + totalBytes <= quota.maxBytes
    if (!allowed) throw new QuotaExceeded(quota)

    // The same Commons file twice on one spot (R-34-09).
    if (
      spot &&
      input.source?.kind === 'commons' &&
      input.source.url &&
      (await hasSourceImage(db, spot.id, input.source.url))
    ) {
      throw new AlreadyAdded()
    }

    // A photobook photo links to the named spot, else the nearest one
    // within 150 m of its point (R-47-02).
    if (photo?.spotId) {
      const named = await spotOfTrip(db, tripId, photo.spotId)
      if (!named) throw new NotFound()
      return named
    }
    return photo && hasPoint
      ? nearestSpot(db, tripId, photo.lat!, photo.lng!)
      : spot
  }

  const started: string[] = []
  const stored: string[] = []
  try {
    // R-87-01, R-87-02: checked without a lock, then sent while no connection
    // is held, then checked again under the lock that serialises the uploads.
    await check(pool)
    await recordUpload(pool, keys, input.now)
    for (const blob of blobs) {
      started.push(blob.key)
      await storage.put(blob.key, blob.body, blob.type)
      stored.push(blob.key)
    }
    const image = await withTransaction(pool, async (tx) => {
      await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [
        input.userId,
      ])
      const linked = await check(tx)
      // Too slow: the files are already queued for deletion (R-87-04).
      if ((await endUpload(tx, keys)) !== keys.length) {
        throw new Error('upload took too long')
      }
      if (input.beforeInsert) await input.beforeInsert()

      const inserted = await tx.query<ImageRow>(
        `
        INSERT INTO images (
          id, trip_id, spot_id, uploaded_by, storage_key, bytes, width, height, sort_order,
          source_url, credit, license, lat, lng, taken_at, place_source, caption,
          original_key, original_bytes, original_mime,
          zoom_key, zoom_bytes, full_width, full_height, from_web
        )
        VALUES (
          $1, $2, $3::uuid, $4, $5, $6, $7, $8,
          COALESCE((SELECT max(sort_order) + 1 FROM images WHERE spot_id = $3::uuid), 0),
          $9, $10, $11, $12, $13, $14::timestamp, $15, $16,
          $17, $18, $19, $20, $21, $22, $23, $24
        )
        RETURNING ${imageColumns}
        `,
        [
          imageId,
          tripId,
          linked?.id ?? null,
          input.userId,
          key,
          display.data.length,
          display.width,
          display.height,
          input.source?.url ?? null,
          input.source?.credit ?? null,
          input.source?.license ?? null,
          hasPoint ? photo.lat : null,
          hasPoint ? photo.lng : null,
          photo?.takenAt ?? null,
          hasPoint ? 'exif' : null,
          photo?.caption || null,
          originalKey,
          original?.data.length ?? null,
          original?.mime ?? null,
          zoomKey,
          zoom?.data.length ?? null,
          zoom?.width ?? null,
          zoom?.height ?? null,
          input.fromWeb ?? false,
        ],
      )
      const row = inserted.rows[0]
      if (!row) throw new Error('insert failed')
      await activity.record(tx, {
        actor: input.userId,
        trip: tripId,
        action: 'image.upload',
        entityId: row.id,
        metadata: {
          ...(photo ? { source: 'photobook' } : {}),
          ...(linked ? { spot: linked.title } : {}),
          bytes: row.bytes,
          ...(input.source ? { source: input.source.kind } : {}),
        },
      })
      return {
        row,
        photo: photo
          ? await readPhoto(tx, row.id, input.userId, input.secret, input.now)
          : null,
      }
    })
    return {
      ok: true,
      image: toImage(image.row, input.userId, input.secret, input.now),
      ...(image.photo ? { photo: image.photo } : {}),
    }
  } catch (error) {
    await discard(pool, storage, { keys, started, stored })
    if (error instanceof QuotaExceeded) {
      return { ok: false, status: 413, quota: error.quota }
    }
    if (error instanceof AlreadyAdded) return { ok: false, status: 409 }
    if (error instanceof NotFound || isForeignKey(error)) {
      return { ok: false, status: 404 }
    }
    throw error
  }
}

/**
 * Removes the files of a failed upload (R-67-03). A file keeps its record, so
 * the hourly clean-up deletes it (R-87-04), when removing it fails or when its
 * transfer failed and may still arrive. Without a record the photo was saved
 * after all (only the reply to the commit was lost) and its files stay.
 */
async function discard(
  pool: Pool,
  storage: ObjectStorage,
  upload: { keys: string[]; started: string[]; stored: string[] },
): Promise<void> {
  const open = await openUploads(pool, upload.keys).catch(() => [])
  const done: string[] = []
  for (const key of open) {
    const removed =
      !upload.started.includes(key) ||
      (await storage.delete(key).then(
        () => upload.stored.includes(key),
        () => false,
      ))
    if (removed) done.push(key)
  }
  if (done.length > 0) await endUpload(pool, done).catch(() => undefined)
}

/** The trip's photos, gallery photos included, web photos not (R-67-08). */
export async function listPhotos(
  pool: Pool,
  tripId: string,
  userId: string,
  secret: string,
  now: Date,
): Promise<
  | { ok: true; photos: Photo[]; uploadsEnabled: boolean }
  | { ok: false; status: 403 | 404 }
> {
  const access = await requireTripRole(pool, tripId, userId, 'visitor')
  if (!access.ok) return access
  const rows = await pool.query<PhotoRow>(
    `${photoSelect}
    WHERE i.trip_id = $1 AND NOT i.from_web
    ORDER BY i.taken_at ASC NULLS LAST, i.created_at, i.id`,
    [tripId],
  )
  return {
    ok: true,
    photos: rows.rows.map((row) => toPhoto(row, userId, secret, now)),
    uploadsEnabled: await uploadsEnabled(pool),
  }
}

/** Places, moves, links or captions a photo (R-47-04). */
export async function patchImage(
  pool: Pool,
  imageId: string,
  userId: string,
  body: PatchImageBody,
  secret: string,
  now: Date,
): Promise<
  | { ok: true; photo: Photo }
  | { ok: false; status: 403 | 404 }
  | { ok: false; status: 400; error: 'would_unplace' }
> {
  const existing = await pool.query<{ trip_id: string }>(
    'SELECT trip_id FROM images WHERE id = $1',
    [imageId],
  )
  const tripId = existing.rows[0]?.trip_id
  if (!tripId) return { ok: false, status: 404 }
  const access = await requireTripRole(pool, tripId, userId, 'planner')
  if (!access.ok) return access

  try {
    return await withTransaction(pool, async (tx) => {
      const locked = await tx.query<{
        spot_id: string | null
        lat: number | null
        from_web: boolean
      }>('SELECT spot_id, lat, from_web FROM images WHERE id = $1 FOR UPDATE', [
        imageId,
      ])
      const current = locked.rows[0]
      if (!current) return { ok: false as const, status: 404 as const }

      const hasPoint = body.lat !== undefined && body.lng !== undefined
      let spotId = current.spot_id
      let spotTitle: string | null = null
      if (body.spotId) {
        const named = await spotOfTrip(tx, tripId, body.spotId)
        if (!named) return { ok: false as const, status: 404 as const }
        spotId = named.id
        spotTitle = named.title
      } else if (body.spotId === null) {
        spotId = null
      } else if (hasPoint) {
        const near = await nearestSpot(tx, tripId, body.lat!, body.lng!)
        spotId = near?.id ?? null
        spotTitle = near?.title ?? null
      }
      // Unlinking must not leave a photo on neither the map nor a gallery;
      // a web photo is only ever in a gallery (R-67-09).
      if (
        body.spotId === null &&
        (current.from_web || (!hasPoint && current.lat === null))
      ) {
        return {
          ok: false as const,
          status: 400 as const,
          error: 'would_unplace' as const,
        }
      }
      if (spotId && !spotTitle) {
        spotTitle = (await spotOfTrip(tx, tripId, spotId))?.title ?? null
      }

      const sets: string[] = []
      const values: unknown[] = [imageId]
      const set = (column: string, value: unknown) => {
        values.push(value)
        sets.push(`${column} = $${values.length}`)
      }
      if (hasPoint) {
        set('lat', body.lat)
        set('lng', body.lng)
        set('place_source', 'manual')
      }
      if (spotId !== current.spot_id) {
        set('spot_id', spotId)
        if (spotId) {
          values.push(spotId)
          sets.push(
            `sort_order = COALESCE((SELECT max(sort_order) + 1 FROM images WHERE spot_id = $${values.length}), 0)`,
          )
        }
      }
      if (body.caption !== undefined) set('caption', body.caption || null)

      if (sets.length > 0) {
        await tx.query(
          `UPDATE images SET ${sets.join(', ')} WHERE id = $1`,
          values,
        )
        await activity.record(tx, {
          actor: userId,
          trip: tripId,
          action: 'image.update',
          entityId: imageId,
          metadata: {
            fields: (['lat', 'lng', 'spotId', 'caption'] as const).filter(
              (key) => body[key] !== undefined,
            ),
            ...(spotTitle ? { spot: spotTitle } : {}),
          },
        })
      }
      const photo = await readPhoto(tx, imageId, userId, secret, now)
      return photo
        ? { ok: true as const, photo }
        : { ok: false as const, status: 404 as const }
    })
  } catch (error) {
    if (isForeignKey(error)) return { ok: false, status: 404 }
    throw error
  }
}

export async function removeImage(
  pool: Pool,
  imageId: string,
  userId: string,
): Promise<{ ok: true } | { ok: false; status: 403 | 404 }> {
  // A photobook photo may have no spot (R-47-02).
  const existing = await pool.query<{ trip_id: string; title: string | null }>(
    `
    SELECT i.trip_id, s.title
    FROM images i
    LEFT JOIN spots s ON s.id = i.spot_id
    WHERE i.id = $1
    `,
    [imageId],
  )
  const image = existing.rows[0]
  if (!image) return { ok: false, status: 404 }
  const access = await requireTripRole(pool, image.trip_id, userId, 'planner')
  if (!access.ok) return access

  return withTransaction(pool, async (tx) => {
    const deleted = await tx.query(
      'DELETE FROM images WHERE id = $1 RETURNING id',
      [imageId],
    )
    if (deleted.rowCount !== 1)
      return { ok: false as const, status: 404 as const }
    await activity.record(tx, {
      actor: userId,
      trip: image.trip_id,
      action: 'image.delete',
      entityId: imageId,
      metadata: image.title ? { spot: image.title } : {},
    })
    return { ok: true as const }
  })
}

async function spotTrip(
  db: Pool | PoolClient,
  spotId: string,
): Promise<{ id: string; tripId: string; title: string } | null> {
  const result = await db.query<{ id: string; trip_id: string; title: string }>(
    'SELECT id, trip_id, title FROM spots WHERE id = $1',
    [spotId],
  )
  const row = result.rows[0]
  if (!row) return null
  return { id: row.id, tripId: row.trip_id, title: row.title }
}

async function spotOfTrip(
  db: Pool | PoolClient,
  tripId: string,
  spotId: string,
): Promise<{ id: string; title: string } | null> {
  const result = await db.query<{ id: string; title: string }>(
    'SELECT id, title FROM spots WHERE id = $1 AND trip_id = $2',
    [spotId, tripId],
  )
  return result.rows[0] ?? null
}

/** The trip's spot nearest to the point, within 150 m (great circle). */
async function nearestSpot(
  db: Pool | PoolClient,
  tripId: string,
  lat: number,
  lng: number,
): Promise<{ id: string; title: string } | null> {
  const result = await db.query<{ id: string; title: string }>(
    `
    SELECT id, title FROM (
      SELECT id, title,
        2 * 6371000 * asin(sqrt(least(1,
          power(sin(radians(lat - $2) / 2), 2)
          + cos(radians($2)) * cos(radians(lat))
            * power(sin(radians(lng - $3) / 2), 2)))) AS meters
      FROM spots
      WHERE trip_id = $1
    ) near
    WHERE meters <= $4
    ORDER BY meters, id
    LIMIT 1
    `,
    [tripId, lat, lng, photoLimits.linkRadiusMeters],
  )
  return result.rows[0] ?? null
}

async function readPhoto(
  db: Pool | PoolClient,
  imageId: string,
  viewerId: string,
  secret: string,
  now: Date,
): Promise<Photo | null> {
  const result = await db.query<PhotoRow>(`${photoSelect} WHERE i.id = $1`, [
    imageId,
  ])
  const row = result.rows[0]
  return row ? toPhoto(row, viewerId, secret, now) : null
}

/** R-67-10: `zoom` for every viewer, `original` only for the uploader. */
function files(
  row: FileRow & { id: string },
  viewerId: string,
  secret: string,
  now: Date,
): { zoom: ImageZoom | null; original: ImageOriginal | null } {
  return {
    zoom:
      row.zoom_bytes && row.full_width && row.full_height
        ? {
            url: signImagePath(row.id, secret, now, 'zoom'),
            bytes: Number(row.zoom_bytes),
            width: Number(row.full_width),
            height: Number(row.full_height),
          }
        : null,
    original:
      row.original_bytes && row.uploaded_by === viewerId
        ? { bytes: Number(row.original_bytes) }
        : null,
  }
}

function toPhoto(
  row: PhotoRow,
  viewerId: string,
  secret: string,
  now: Date,
): Photo {
  return photoSchema.parse({
    id: row.id,
    tripId: row.trip_id,
    url: signImagePath(row.id, secret, now),
    width: Number(row.width),
    height: Number(row.height),
    bytes: Number(row.bytes),
    lat: row.lat,
    lng: row.lng,
    takenAt: row.taken_at,
    spotId: row.spot_id,
    spotTitle: row.spot_title,
    placeSource: row.place_source,
    caption: row.caption,
    uploadedBy: row.uploaded_by
      ? { id: row.uploaded_by, name: row.uploader_name ?? '' }
      : null,
    createdAt: row.created_at.toISOString(),
    ...files(row, viewerId, secret, now),
  })
}

function toImage(
  row: ImageRow,
  viewerId: string,
  secret: string,
  now: Date,
): ImageRecord {
  return {
    id: row.id,
    tripId: row.trip_id,
    spotId: row.spot_id,
    url: signImagePath(row.id, secret, now),
    bytes: Number(row.bytes),
    width: Number(row.width),
    height: Number(row.height),
    sortOrder: Number(row.sort_order),
    createdAt: row.created_at.toISOString(),
    sourceUrl: row.source_url,
    credit: row.credit,
    license: row.license,
    lat: row.lat,
    lng: row.lng,
    takenAt: row.taken_at,
    placeSource: row.place_source,
    caption: row.caption,
    ...files(row, viewerId, secret, now),
  }
}

function isForeignKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23503'
  )
}
