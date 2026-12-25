import type { Pool } from 'pg'
import sharp from 'sharp'
import type { ObjectStorage } from '../images/storage.js'

const maxBytes = 1024 * 1024
/** Width and WebP quality, tried in turn until the file is small enough. */
const sizes = [
  [800, 80],
  [800, 60],
  [600, 50],
  [400, 40],
] as const

/**
 * R-60-13: the spot's first gallery photo (lowest `sort_order`), at most
 * 800 px wide and 1 MB. Null when there is none; throws when reading fails.
 */
export async function loadSpotImage(
  pool: Pool,
  storage: ObjectStorage,
  spotId: string | null,
): Promise<Buffer | null> {
  if (!spotId) return null
  const row = await pool.query<{ storage_key: string }>(
    `SELECT storage_key FROM images WHERE spot_id = $1
      ORDER BY sort_order, created_at, id LIMIT 1`,
    [spotId],
  )
  const key = row.rows[0]?.storage_key
  if (!key) return null
  const original = await storage.get(key)
  for (const [width, quality] of sizes) {
    const scaled = await sharp(original)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality })
      .toBuffer()
    if (scaled.length <= maxBytes) return scaled
  }
  return null
}
