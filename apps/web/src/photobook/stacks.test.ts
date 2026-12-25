import { describe, expect, it } from 'vitest'
import {
  cellOf,
  constrainLat,
  fitPhotos,
  halfStep,
  pictureSize,
  stackPhotos,
  worldSize,
} from './stacks'

type TestPhoto = { id: number; lng: number; lat: number }

/** The same numbers on every run (mulberry32). */
function randomFrom(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/** Half around Tokyo, half anywhere, in groups that lie close together. */
function manyPhotos(count: number): TestPhoto[] {
  const random = randomFrom(57)
  return Array.from({ length: count }, (_, id) => {
    const near = id % 2 === 0
    return {
      id,
      lng: near ? 139.5 + random() * 0.4 : random() * 360 - 180,
      lat: near ? 35.5 + random() * 0.4 : random() * 140 - 70,
    }
  })
}

/** World pixels, on its own so the test does not trust the code it checks. */
function pixel(photo: { lng: number; lat: number }, zoom: number) {
  const world = 512 * 2 ** zoom
  const phi = (photo.lat * Math.PI) / 180
  return {
    x: ((photo.lng + 180) / 360) * world,
    y: ((1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2) * world,
  }
}

function gap(a: TestPhoto, b: TestPhoto, zoom: number) {
  const world = 512 * 2 ** zoom
  const from = pixel(a, zoom)
  const to = pixel(b, zoom)
  const across = Math.abs(from.x - to.x)
  return {
    dx: Math.min(across, world - across),
    dy: Math.abs(from.y - to.y),
  }
}

const zooms = Array.from({ length: 37 }, (_, index) => index / 2)
const sizes = [120, 170, 220]

// T-57-01 (R-57-05: what is one stack)
describe('T-57-01 stackPhotos', () => {
  const photos = manyPhotos(200)

  it('puts every photo in exactly one stack, in book order, and keeps the stacks apart', () => {
    for (const zoom of zooms) {
      for (const size of sizes) {
        const stacks = stackPhotos(photos, zoom, size)
        const ids = stacks.map((stack) => stack.photos.map(({ id }) => id))
        const at = `zoom ${zoom}, size ${size}`
        expect(
          ids.flat().sort((a, b) => a - b),
          at,
        ).toEqual(photos.map(({ id }) => id))
        for (const members of ids) {
          expect(members, at).toEqual([...members].sort((a, b) => a - b))
        }
        const anchors = ids.map((members) => members[0]!)
        expect(anchors, at).toEqual([...anchors].sort((a, b) => a - b))
        let closest = Infinity
        stacks.forEach((stack, index) => {
          for (const other of stacks.slice(index + 1)) {
            const { dx, dy } = gap(stack.photos[0], other.photos[0], zoom)
            closest = Math.min(closest, Math.max(dx, dy))
          }
        })
        expect(closest, at).toBeGreaterThanOrEqual(size + 24 - 1e-6)
      }
    }
  })

  it('joins the nearest stack that is close enough', () => {
    // 200 px apart at zoom 0 and size 170: the third is nearer to the second
    const at = (x: number, id: number) => ({
      id,
      lng: (x / 512) * 360 - 180,
      lat: 0,
    })
    const stacks = stackPhotos([at(50, 1), at(250, 2), at(180, 3)], 0, 170)
    expect(stacks.map((s) => s.photos.map((p) => p.id))).toEqual([[1], [2, 3]])
  })

  it('gives the same result for the same input and within a half step', () => {
    const at = (zoom: number) => stackPhotos(photos, zoom, 220)
    expect(at(7)).toEqual(at(7))
    expect(at(7.4)).toEqual(at(7))
    expect(halfStep(7.4)).toBe(7)
    expect(halfStep(7.5)).toBe(7.5)
    expect(halfStep(-0.2)).toBe(-0.5)
  })

  it('keeps photos at the same point together and splits close ones when there is room', () => {
    const point = { lng: 139.7022, lat: 35.6582 }
    const same = [1, 2, 3].map((id) => ({ id, ...point }))
    // 100 m to the north
    const close = [
      { id: 1, ...point },
      { id: 2, lng: point.lng, lat: point.lat + 100 / 111_320 },
    ]
    for (const zoom of zooms) {
      expect(stackPhotos(same, zoom, 120)).toHaveLength(1)
    }
    expect(stackPhotos(close, 5, 220)).toHaveLength(1)
    expect(stackPhotos(close, 18, 220)).toHaveLength(2)
    expect(stackPhotos([], 5, 220)).toEqual([])
  })

  it('takes photos on both sides of the date line as neighbours', () => {
    const photos = [
      { id: 1, lng: 179.9, lat: -17 },
      { id: 2, lng: -179.9, lat: -17 },
    ]
    expect(stackPhotos(photos, 4, 120)).toHaveLength(1)
  })
})

// T-57-02 (R-57-04: the size follows the width of the map)
it('T-57-02 pictureSize has three sizes', () => {
  expect([1024, 1023, 640, 639].map(pictureSize)).toEqual([220, 170, 170, 120])
})

// T-57-04 (R-57-09: everything is completely visible)
describe('T-57-04 fitPhotos', () => {
  const none = { top: 0, right: 0, bottom: 0, left: 0 }
  const tokyo = { id: 1, lng: 139.7, lat: 35.66 }
  const kyoto = { id: 2, lng: 135.77, lat: 35.01 }
  const frankfurt = { id: 3, lng: 8.57, lat: 50.03 }
  const losAngeles = { id: 4, lng: -118.41, lat: 33.94 }

  /** Where the photo is on the map, in the copy of the world next to the middle. */
  function onMap(
    photo: TestPhoto,
    view: { lng: number; lat: number; zoom: number },
    map: { width: number; height: number },
  ) {
    const lng = photo.lng + 360 * Math.round((view.lng - photo.lng) / 360)
    const middle = pixel(view, view.zoom)
    const point = pixel({ lng, lat: photo.lat }, view.zoom)
    return {
      x: point.x - middle.x + map.width / 2,
      y: point.y - middle.y + map.height / 2,
    }
  }

  it.each([
    ['a desktop', { width: 1280, height: 690 }],
    ['a tablet', { width: 768, height: 900 }],
    ['a phone', { width: 375, height: 640 }],
  ])('shows every card completely on %s', (_, map) => {
    const size = pictureSize(map.width)
    const insets = { top: 60, right: 64, bottom: 36, left: 8 }
    const trips = [
      [tokyo, kyoto],
      [tokyo, kyoto, frankfurt],
      [tokyo, kyoto, losAngeles],
      [tokyo, kyoto, frankfurt, losAngeles],
    ]
    for (const photos of trips) {
      const view = fitPhotos(photos, map, size, insets)!
      for (const photo of photos) {
        const { x, y } = onMap(photo, view, map)
        const half = cellOf(size) / 2
        expect(x - half).toBeGreaterThanOrEqual(0)
        expect(x + half).toBeLessThanOrEqual(map.width)
        expect(y - half).toBeGreaterThanOrEqual(0)
        expect(y + half).toBeLessThanOrEqual(map.height)
      }
    }
  })

  it('goes no closer than zoom 15 and keeps clear of what lies over the map', () => {
    const map = { width: 1280, height: 700 }
    expect(fitPhotos([tokyo], map, 220, none)).toMatchObject({ zoom: 15 })
    const insets = { top: 100, right: 64, bottom: 36, left: 8 }
    const view = fitPhotos([tokyo], map, 220, insets)!
    const { x, y } = onMap(tokyo, view, map)
    expect(x).toBeCloseTo((8 + 1280 - 64) / 2, 3)
    expect(y).toBeCloseTo((100 + 700 - 36) / 2, 3)
    expect(fitPhotos([], map, 220, none)).toBeNull()
  })

  it('crosses the Pacific instead of going around the world', () => {
    const map = { width: 1280, height: 700 }
    const view = fitPhotos([tokyo, losAngeles], map, 220, none)!
    const middle = ((view.lng % 360) + 360) % 360
    expect(middle).toBeCloseTo((139.7 + 360 - 118.41) / 2, 3)
  })
})

it('T-57-04 constrainLat keeps the world on the map, also when it is smaller', () => {
  // the world as high as the map or higher: no edge comes into view
  expect(worldSize(1)).toBe(1024)
  expect(constrainLat(35, 5, 700)).toBeCloseTo(35, 6)
  const top = pixel({ lng: 0, lat: constrainLat(85, 1, 700) }, 1)
  expect(top.y).toBeCloseTo(350, 3)
  // smaller: it stays completely visible
  const small = pixel({ lng: 0, lat: constrainLat(85, 0, 700) }, 0)
  expect(small.y).toBeCloseTo(512 - 350, 3)
})
