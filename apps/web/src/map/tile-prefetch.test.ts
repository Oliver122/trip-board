import { describe, expect, it } from 'vitest'
import {
  zoomOutTiles,
  type TileId,
  type ZoomOutTilesInput,
} from './tile-prefetch'

const kyoto = { lng: 135.7681, lat: 35.0116 }

function input(overrides: Partial<ZoomOutTilesInput> = {}): ZoomOutTilesInput {
  return {
    center: kyoto,
    zoom: 12,
    width: 1280,
    height: 800,
    tileSize: 512,
    maxBounds: null,
    minzoom: 0,
    maxzoom: 14,
    ...overrides,
  }
}

const key = ({ z, x, y }: TileId) => `${z}/${x}/${y}`
const zooms = (tiles: TileId[]) => [...new Set(tiles.map((tile) => tile.z))]

/** Every tile of a rectangle of tile columns and rows. */
function rectangle(
  z: number,
  [x0, x1]: [number, number],
  [y0, y1]: [number, number],
) {
  const keys: string[] = []
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) keys.push(`${z}/${x}/${y}`)
  return keys.sort()
}

/** The tile of zoom `z` that holds a point (the OSM wiki's formula). */
function tileAt({ lng, lat }: { lng: number; lat: number }, z: number): TileId {
  const phi = (lat * Math.PI) / 180
  return {
    z,
    x: Math.floor(((lng + 180) / 360) * 2 ** z),
    y: Math.floor(
      ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) *
        2 ** z,
    ),
  }
}

describe('zoomOutTiles', () => {
  it('T-61-01 lists z11, z10 and z9 covering the viewport, nearest level and centre first', () => {
    const tiles = zoomOutTiles(input())

    expect(zooms(tiles)).toEqual([11, 10, 9])
    const level = (z: number) =>
      tiles
        .filter((tile) => tile.z === z)
        .map(key)
        .sort()
    // At zoom z the 1280 × 800 viewport is 2.5 × 1.5625 tiles around the centre.
    expect(level(11)).toEqual(rectangle(11, [1795, 1797], [810, 811]))
    expect(level(10)).toEqual(rectangle(10, [896, 899], [404, 406]))
    expect(level(9)).toEqual(rectangle(9, [447, 450], [202, 203]))
    for (const z of [11, 10, 9]) {
      expect(tiles.find((tile) => tile.z === z)).toEqual(tileAt(kyoto, z))
    }
    expect(new Set(tiles.map(key)).size).toBe(tiles.length)
    expect(tiles.length).toBeLessThanOrEqual(48)
  })

  it('T-61-01 skips the levels that overzoom the current source zoom', () => {
    expect(zooms(zoomOutTiles(input({ zoom: 16.3 })))).toEqual([13])
  })

  it('T-61-01 stops at the minzoom', () => {
    expect(zoomOutTiles(input({ zoom: 1.5 }))).toEqual([{ z: 0, x: 0, y: 0 }])
    expect(zoomOutTiles(input({ zoom: 0 }))).toEqual([])
    expect(zoomOutTiles(input({ zoom: 5.4, minzoom: 5 }))).toEqual([])
  })

  it('T-61-01 never lists a tile outside maxBounds', () => {
    const maxBounds: [number, number, number, number] = [122, 24, 154, 46]
    const tiles = zoomOutTiles(
      input({ center: { lng: 153, lat: 45 }, zoom: 8, maxBounds }),
    )

    expect(tiles.length).toBeGreaterThan(0)
    for (const tile of tiles) {
      const northWest = tileAt({ lng: maxBounds[0], lat: maxBounds[3] }, tile.z)
      const southEast = tileAt({ lng: maxBounds[2], lat: maxBounds[1] }, tile.z)
      expect(tile.x).toBeGreaterThanOrEqual(northWest.x)
      expect(tile.x).toBeLessThanOrEqual(southEast.x)
      expect(tile.y).toBeGreaterThanOrEqual(northWest.y)
      expect(tile.y).toBeLessThanOrEqual(southEast.y)
    }
  })

  it('T-61-01 cuts the list to the budget, keeping the nearest level', () => {
    // Large enough that the nearest level alone holds more than 10 tiles.
    const tiles = zoomOutTiles(input({ width: 2560, height: 1600, budget: 10 }))

    expect(tiles).toHaveLength(10)
    expect(zooms(tiles)).toEqual([11])
  })

  it('T-61-01 keeps x inside the world at the antimeridian', () => {
    for (const lng of [179.9, -179.9]) {
      for (const zoom of [3, 6, 12]) {
        const tiles = zoomOutTiles(input({ center: { lng, lat: 0 }, zoom }))
        expect(tiles.length).toBeGreaterThan(0)
        for (const tile of tiles) {
          expect(tile.x).toBeGreaterThanOrEqual(0)
          expect(tile.x).toBeLessThan(2 ** tile.z)
        }
      }
    }
  })

  it('T-61-01 lists nothing for an unusable viewport or view', () => {
    expect(zoomOutTiles(input({ width: 0 }))).toEqual([])
    expect(zoomOutTiles(input({ height: -1 }))).toEqual([])
    expect(zoomOutTiles(input({ zoom: Number.NaN }))).toEqual([])
    expect(
      zoomOutTiles(
        input({ center: { lng: Number.POSITIVE_INFINITY, lat: 0 } }),
      ),
    ).toEqual([])
  })
})
