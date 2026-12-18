/**
 * Step 61 (R-61-01): the tiles a few zoom levels out of the current view,
 * warmed into the browser's HTTP cache so zooming out shows a finished map.
 */

/** One tile of the vector source. */
export type TileId = { z: number; x: number; y: number }

export type ZoomOutTilesInput = {
  center: { lng: number; lat: number }
  /** The map's current (fractional) zoom. */
  zoom: number
  /** Viewport size in CSS px. */
  width: number
  height: number
  /** The source's tile size in px (OpenFreeMap: 512). */
  tileSize: number
  /** `[west, south, east, north]` like MapLibre's `maxBounds`; null: the world. */
  maxBounds: [number, number, number, number] | null
  /** The vector source's zoom range (OpenFreeMap: 0..14). */
  minzoom: number
  maxzoom: number
  /** Levels out, default {@link prefetchLevels}. */
  levels?: number
  /** Most tiles listed, default {@link prefetchBudget}. */
  budget?: number
}

export const prefetchLevels = 3
export const prefetchBudget = 48

/** The latitude where the square Web Mercator world ends. */
const maxLatitude = 85.051129

/** Longitude as a Web Mercator x, 0 (180° W) to 1 (180° E). */
function mercatorX(lng: number): number {
  return (lng + 180) / 360
}

/** Latitude as a Web Mercator y, 0 (north) to 1 (south). */
function mercatorY(lat: number): number {
  const clamped = Math.min(maxLatitude, Math.max(-maxLatitude, lat))
  const radians = (clamped * Math.PI) / 180
  return (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * The `{z, x, y}` tiles to warm, nearest level first and nearest the centre
 * first within a level, without duplicates, cut to `budget` (R-61-01).
 */
export function zoomOutTiles(input: ZoomOutTilesInput): TileId[] {
  const { center, zoom, width, height, tileSize, maxBounds, minzoom, maxzoom } =
    input
  const { levels = prefetchLevels, budget = prefetchBudget } = input
  const numbers = [
    center.lng,
    center.lat,
    zoom,
    width,
    height,
    tileSize,
    minzoom,
    maxzoom,
    levels,
  ]
  if (![...numbers, ...(maxBounds ?? [])].every(Number.isFinite)) return []
  if (width <= 0 || height <= 0 || tileSize <= 0) return []

  // A map with world copies can report a longitude beyond ±180.
  const lng =
    Math.abs(center.lng) > 180
      ? ((((center.lng + 180) % 360) + 360) % 360) - 180
      : center.lng
  const centerX = mercatorX(lng)
  const centerY = mercatorY(center.lat)

  // The part of the world the map may show, in mercator units.
  const [west, south, east, north] = maxBounds ?? [
    -180,
    -maxLatitude,
    180,
    maxLatitude,
  ]
  const limitLeft = clamp(mercatorX(west), 0, 1)
  const limitRight = clamp(mercatorX(east), 0, 1)
  const limitTop = clamp(mercatorY(north), 0, 1)
  const limitBottom = clamp(mercatorY(south), 0, 1)

  const tiles: TileId[] = []
  // Every level has its own source zoom, so no tile can be listed twice.
  const usedZooms = new Set([clamp(Math.floor(zoom), minzoom, maxzoom)])

  for (let level = 1; level <= levels && tiles.length < budget; level++) {
    const viewZoom = zoom - level
    if (Math.floor(viewZoom) < minzoom) break
    const sourceZoom = clamp(Math.floor(viewZoom), minzoom, maxzoom)
    if (usedZooms.has(sourceZoom)) continue
    usedZooms.add(sourceZoom)

    const worldSize = tileSize * 2 ** viewZoom
    const left = Math.max(limitLeft, centerX - width / 2 / worldSize)
    const right = Math.min(limitRight, centerX + width / 2 / worldSize)
    const top = Math.max(limitTop, centerY - height / 2 / worldSize)
    const bottom = Math.min(limitBottom, centerY + height / 2 / worldSize)
    if (left >= right || top >= bottom) continue

    const count = 2 ** sourceZoom
    const first = (edge: number) =>
      clamp(Math.floor(edge * count), 0, count - 1)
    const last = (edge: number) =>
      clamp(Math.ceil(edge * count) - 1, 0, count - 1)
    const levelTiles: TileId[] = []
    for (let y = first(top); y <= last(bottom); y++) {
      for (let x = first(left); x <= last(right); x++)
        levelTiles.push({ z: sourceZoom, x, y })
    }

    const distance = (tile: TileId) =>
      Math.hypot(tile.x + 0.5 - centerX * count, tile.y + 0.5 - centerY * count)
    levelTiles.sort(
      (a, b) => distance(a) - distance(b) || a.y - b.y || a.x - b.x,
    )
    tiles.push(...levelTiles)
  }

  return tiles.slice(0, Math.max(0, Math.floor(budget)))
}
