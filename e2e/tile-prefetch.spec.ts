import type { Request } from '@playwright/test'
import { api, testLogin } from './api'
import { expect, test, type Page } from './fixtures'
import { waitForMapLoaded, waitForMapStill } from './map'

/**
 * Step 61: the zoom-out tile prefetch. The prefetch is the only thing that
 * fetches tiles from the page itself (MapLibre fetches them in its worker), so
 * the tests tell the two apart by watching the page's `window.fetch`.
 */

const japan = '10000000-0000-0000-0000-000000000001'
// Kyoto at zoom 12; the source's tiles are then z12.
const kyoto = { lng: 135.75, lat: 35.0, zoom: 12 }
const board = `/trips/${japan}#${kyoto.zoom}/35.0/135.75`
const tileUrl = /tiles\.openfreemap\.org\/.*\/(\d+)\/(\d+)\/(\d+)\.pbf/

type Fetched = { url: string; at: number; moving: boolean }
type Probe = {
  fetches: Fetched[]
  idles: number[]
  moves: { start: number; end: number | null }[]
}
type TileMap = {
  on: (type: string, run: () => void) => void
  isMoving: () => boolean
  getZoom: () => number
  getCenter: () => { lng: number; lat: number }
  jumpTo: (view: { center: [number, number] }) => void
  flyTo: (view: {
    center: [number, number]
    zoom: number
    duration: number
  }) => void
}
type ProbeWindow = { __probe: Probe; __tripboardMap?: TileMap }

/** Records the page's own tile fetches and the map's idles and camera moves. */
async function watchMap(page: Page) {
  await page.addInitScript(() => {
    const probe: Probe = { fetches: [], idles: [], moves: [] }
    const target = window as unknown as ProbeWindow
    target.__probe = probe
    let map: TileMap | undefined
    // The app publishes the map here once it has loaded.
    Object.defineProperty(window, '__tripboardMap', {
      configurable: true,
      get: () => map,
      set: (next: TileMap) => {
        map = next
        next.on('idle', () => probe.idles.push(performance.now()))
        next.on('movestart', () =>
          probe.moves.push({ start: performance.now(), end: null }),
        )
        next.on('moveend', () => {
          const move = probe.moves.at(-1)
          if (move) move.end = performance.now()
        })
      },
    })
    const original = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (
        /tiles\.openfreemap\.org\/.*\.pbf/.test(url) &&
        /\/\d+\/\d+\/\d+\./.test(url)
      ) {
        probe.fetches.push({
          url,
          at: performance.now(),
          moving: map?.isMoving() ?? false,
        })
      }
      return original(input, init)
    }
  })
}

const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as ProbeWindow).__probe)
const now = (page: Page) => page.evaluate(() => performance.now())

/** Waits for an `idle` of the map later than `since` (page time). */
async function waitForIdle(page: Page, since = 0) {
  await expect
    .poll(async () => (await probe(page)).idles.some((at) => at > since), {
      timeout: 30_000,
    })
    .toBe(true)
  await waitForMapStill(page)
}

function tileOf(url: string) {
  const match = tileUrl.exec(url)
  if (!match) throw new Error(`not a tile URL: ${url}`)
  return { z: Number(match[1]), x: Number(match[2]), y: Number(match[3]) }
}

/** The tile of zoom `z` that holds this point. */
function tileAt(z: number, lng: number, lat: number) {
  const n = 2 ** z
  const rad = (lat * Math.PI) / 180
  return {
    z,
    x: Math.floor(((lng + 180) / 360) * n),
    y: Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n),
  }
}

/**
 * Whether a finished request's answer came over the network rather than from
 * the HTTP cache. Chromium counts no transferred bytes for a cached answer (so
 * the body size comes out at or below zero), Firefox names no server for it.
 */
async function fromNetwork(request: Request, browserName: string) {
  if (browserName === 'chromium') {
    return (await request.sizes()).responseBodySize > 0
  }
  return (await (await request.response())?.serverAddr()) != null
}

/** Finished tile requests, each with where its answer came from. */
function recordTiles(page: Page, browserName: string) {
  const done: Promise<{ url: string; network: boolean }>[] = []
  page.on('requestfinished', (request) => {
    if (!tileUrl.test(request.url())) return
    done.push(
      fromNetwork(request, browserName).then((network) => ({
        url: request.url(),
        network,
      })),
    )
  })
  return () => Promise.all(done)
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await testLogin(page, '100000000000000002')
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
  await watchMap(page)
})

test('T-61-04 the settled map warms z11, z10 and z9, and zooming out uses them', async ({
  page,
  browserName,
}) => {
  // Several settled views over real tiles; software GL needs longer.
  test.slow()
  const tiles = recordTiles(page, browserName)
  await page.goto(board)
  await waitForMapLoaded(page)
  await waitForIdle(page)
  await page.waitForTimeout(2000)

  const first = (await probe(page)).fetches
  expect(first.length).toBeLessThanOrEqual(48)
  expect(new Set(first.map((f) => f.url)).size).toBe(first.length)
  const warmed = first.map((f) => tileOf(f.url))
  expect([...new Set(warmed.map((t) => t.z))].sort()).toEqual([10, 11, 9])
  for (const z of [11, 10, 9]) {
    expect(warmed).toContainEqual(tileAt(z, kyoto.lng, kyoto.lat))
  }
  const warmedUrls = new Set(first.map((f) => f.url))
  await expect
    .poll(async () => {
      const finished = new Set((await tiles()).map((t) => t.url))
      return [...warmedUrls].filter((url) => !finished.has(url))
    })
    .toEqual([])
  const before = await tiles()
  // Some of them came over the network, so the cache check below can tell.
  expect(before.some((t) => warmedUrls.has(t.url) && t.network)).toBe(true)

  for (let step = 0; step < 3; step += 1) {
    const since = await now(page)
    await page.getByRole('button', { name: 'Zoom out' }).click()
    await waitForIdle(page, since)
  }
  const after = (await tiles()).slice(before.length)
  const reused = after.filter((t) => warmedUrls.has(t.url))
  expect(reused.length).toBeGreaterThan(0)
  // Playwright's WebKit goes to the server again even for a tile the page has
  // just fetched, so there the cache cannot be told from the network.
  if (browserName !== 'webkit') {
    expect(reused.filter((t) => t.network)).toEqual([])
  }
  await expect(page.getByTestId('tile-error')).not.toBeVisible()

  // A flight to Nara and back in: nothing is fetched while the camera moves.
  const takeOff = await now(page)
  await page.evaluate(() => {
    ;(window as unknown as ProbeWindow).__tripboardMap?.flyTo({
      center: [135.83, 34.68],
      zoom: 12,
      duration: 3000,
    })
  })
  await waitForIdle(page, takeOff)
  await page.waitForTimeout(2000)
  const { fetches, moves } = await probe(page)
  const flight = moves.find((move) => move.start >= takeOff)
  expect(flight?.end).toBeGreaterThan(takeOff + 2000)
  expect(fetches.filter((f) => f.moving)).toEqual([])
  expect(
    fetches.filter((f) =>
      moves.some((m) => f.at > m.start && f.at < (m.end ?? Infinity)),
    ),
  ).toEqual([])
  // The prefetch did start again once the map had settled there.
  expect(fetches.some((f) => f.at > (flight?.end ?? Infinity))).toBe(true)
})

test('T-61-05 with low data on a map loaded by hand warms nothing', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('dataSaver', 'on'))
  await page.goto(board)
  await page.getByRole('button', { name: 'Load map' }).click()
  await waitForMapLoaded(page)
  await waitForIdle(page)
  await page.waitForTimeout(3000)
  // MapLibre's own worker may ask for parent tiles; the page itself asks for none.
  expect((await probe(page)).fetches).toEqual([])
})

test('T-61-05 the trip settings tab warms nothing', async ({ page }) => {
  test.slow()
  await page.goto(board)
  await waitForMapLoaded(page)
  await waitForIdle(page)
  // The board does warm, so an empty list below means the tab stopped it.
  await expect
    .poll(async () => (await probe(page)).fetches.length)
    .toBeGreaterThan(0)
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'Trip settings' })
    .click()
  await expect(page.getByTestId('settings-scroll')).toBeVisible()
  await page.waitForTimeout(2000)

  const since = await now(page)
  // Tokyo: none of these tiles has been fetched yet.
  await page.evaluate(() => {
    ;(window as unknown as ProbeWindow).__tripboardMap?.jumpTo({
      center: [139.7, 35.68],
    })
  })
  await waitForIdle(page, since)
  await page.waitForTimeout(3000)
  expect((await probe(page)).fetches.filter((f) => f.at > since)).toEqual([])
})

test('T-61-06 failing prefetch requests change nothing on the board', async ({
  page,
}) => {
  const errors: { text: string; url: string }[] = []
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    errors.push({ text: message.text(), url: message.location().url })
  })
  page.on('pageerror', (error) => errors.push({ text: error.message, url: '' }))
  const aborted = new Set<string>()
  await page.route(tileUrl, (route) => {
    if (tileOf(route.request().url()).z >= kyoto.zoom) return route.continue()
    aborted.add(route.request().url())
    return route.abort()
  })
  const state = () =>
    page.evaluate(() => {
      const map = (window as unknown as ProbeWindow).__tripboardMap
      return {
        hash: location.hash,
        zoom: map?.getZoom(),
        center: map?.getCenter(),
        pins: [...document.querySelectorAll('[data-testid^="pin-"]')]
          .map((pin) => pin.getAttribute('data-testid'))
          .sort(),
      }
    })

  await page.goto(board)
  await waitForMapLoaded(page)
  await waitForIdle(page)
  await expect(page.locator('[data-testid^="pin-"]').first()).toBeAttached()
  const before = await state()
  await page.waitForTimeout(2000)

  expect((await probe(page)).fetches.length).toBeGreaterThan(0)
  expect(aborted.size).toBeGreaterThan(0)
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  await expect(page.getByTestId('tile-error')).not.toBeVisible()
  expect(await state()).toEqual(before)
  // Left out: the browser's own line for each request this test aborted
  // (Chromium names it in the location, Firefox in the text), and the login
  // page's 404 where dev login is off, which can arrive late.
  const ownLines = errors.filter(
    ({ text, url }) =>
      !url.endsWith('/api/auth/dev/users') &&
      !(
        /^Failed to load resource|Cross-Origin Request Blocked/.test(text) &&
        [...aborted].some((tile) => url === tile || text.includes(tile))
      ),
  )
  expect(ownLines).toEqual([])
})
