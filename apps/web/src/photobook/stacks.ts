// What is one stack in the big pictures mode, and the view that shows every
// picture (R-57-04, R-57-05, R-57-09). Pure.

type Point = { lng: number; lat: number }

type Stack<T extends Point> = {
  /** In book order; the first one is on top and its point is the anchor. */
  photos: [T, ...T[]]
}

type View = { lng: number; lat: number; zoom: number }

type Insets = { top: number; right: number; bottom: number; left: number }

/** MapLibre's world is this wide at zoom 0, in px. */
const tileSize = 512
const maxLat = 85.051129
/** A turned stack with its badge is at most this much larger than a photo. */
const stackMargin = 24
/** Seeing everything never goes closer than this (R-57-09). */
const fitMaxZoom = 15
/** The farthest MapLibre can go. */
const fitMinZoom = -2

/** The longer side of a photo for a map of this width (R-57-04). */
export function pictureSize(mapWidth: number): number {
  return mapWidth >= 1024 ? 220 : mapWidth >= 640 ? 170 : 120
}

/** The side of the square that a card or a stack never leaves (R-57-06). */
export function cellOf(size: number): number {
  return size + stackMargin
}

/** Stacks only change at half zoom steps (R-57-05). */
export function halfStep(zoom: number): number {
  return Math.floor(zoom * 2) / 2
}

export function worldSize(zoom: number): number {
  return tileSize * 2 ** zoom
}

/** Web Mercator, 0 to 1 from west to east and from north to south. */
function project({ lng, lat }: Point): { x: number; y: number } {
  const sin = Math.sin(
    (Math.max(-maxLat, Math.min(maxLat, lat)) * Math.PI) / 180,
  )
  return {
    x: (lng + 180) / 360,
    y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  }
}

function latOf(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
}

/**
 * Each photo joins the nearest stack whose anchor is closer than a cell both
 * ways, else it starts one at its own point. The world is round: photos on
 * both sides of the date line are neighbours.
 */
export function stackPhotos<T extends Point>(
  photos: readonly T[],
  zoom: number,
  size: number,
): Stack<T>[] {
  const world = worldSize(halfStep(zoom))
  const cell = cellOf(size)
  const stacks: Array<Stack<T> & { x: number; y: number }> = []
  for (const photo of photos) {
    const { x, y } = project(photo)
    let nearest: Stack<T> | null = null
    let least = Infinity
    for (const stack of stacks) {
      const across = Math.abs(x - stack.x)
      const dx = Math.min(across, 1 - across) * world
      const dy = Math.abs(y - stack.y) * world
      if (dx >= cell || dy >= cell) continue
      const distance = Math.hypot(dx, dy)
      if (distance < least) {
        least = distance
        nearest = stack
      }
    }
    if (nearest) nearest.photos.push(photo)
    else stacks.push({ photos: [photo], x, y })
  }
  return stacks.map(({ photos: members }) => ({ photos: members }))
}

/** The shortest stretch around the world with every x in it. */
function shortestSpan(xs: number[]): { from: number; length: number } {
  const sorted = [...xs].sort((a, b) => a - b)
  const first = sorted[0] ?? 0
  const last = sorted[sorted.length - 1] ?? 0
  let from = first
  let gap = 1 - (last - first)
  for (let index = 1; index < sorted.length; index += 1) {
    const free = sorted[index]! - sorted[index - 1]!
    if (free > gap) {
      gap = free
      from = sorted[index]!
    }
  }
  return { from, length: 1 - gap }
}

/**
 * The view with every card and stack completely visible, clear of what lies
 * over the edges of the map (`insets`). Where that would leave too little
 * room, only the pictures themselves count.
 */
export function fitPhotos(
  photos: readonly Point[],
  map: { width: number; height: number },
  size: number,
  insets: Insets,
): View | null {
  if (photos.length === 0) return null
  const points = photos.map(project)
  const { from, length } = shortestSpan(points.map((point) => point.x))
  const ys = points.map((point) => point.y)
  const top = Math.min(...ys)
  const height = Math.max(...ys) - top

  const viewFor = (edge: Insets) => {
    const room = {
      x: map.width - edge.left - edge.right - cellOf(size),
      y: map.height - edge.top - edge.bottom - cellOf(size),
    }
    const scaleFor = (space: number, share: number) =>
      share > 0 ? Math.log2(Math.max(1, space) / (share * tileSize)) : Infinity
    return {
      fits: room.x > 0 && room.y > 0,
      zoom: Math.min(
        fitMaxZoom,
        scaleFor(room.x, length),
        scaleFor(room.y, height),
      ),
      // The pictures' middle goes to the middle of the free area.
      dx: (edge.right - edge.left) / 2,
      dy: (edge.bottom - edge.top) / 2,
    }
  }
  let view = viewFor(insets)
  if (!view.fits || view.zoom < 0) {
    view = viewFor({ top: 8, right: 8, bottom: 8, left: 8 })
  }
  const zoom = Math.max(fitMinZoom, view.zoom)
  const world = worldSize(zoom)
  return {
    lng: (from + length / 2 + view.dx / world) * 360 - 180,
    lat: constrainLat(
      latOf(top + height / 2 + view.dy / world),
      zoom,
      map.height,
    ),
    zoom,
  }
}

/**
 * The nearest latitude for the middle of the map that keeps the world on it.
 * MapLibre's own rule zooms in until the world is as high as the map, which on
 * a phone is too close for a trip and the airport at home.
 */
export function constrainLat(
  lat: number,
  zoom: number,
  mapHeight: number,
): number {
  const half = mapHeight / 2 / worldSize(zoom)
  const low = Math.min(half, 1 - half)
  const high = Math.max(half, 1 - half)
  const { y } = project({ lng: 0, lat })
  return latOf(Math.max(low, Math.min(high, y)))
}
