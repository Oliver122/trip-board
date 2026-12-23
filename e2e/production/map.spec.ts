import { expect, test } from '@playwright/test'
import type { Response } from '@playwright/test'

// T-51-01 runs against the real apps/web/dist behind nginx and the bundled
// API (scripts/ci-map-check.sh). The tests of e2e/ run against the Vite dev
// server, which serves files the build never emits.

const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:5180'
const token = process.env.MAP_CHECK_TOKEN || ''
const japan = '/trips/10000000-0000-0000-0000-000000000001'
const tileHost = 'tiles.openfreemap.org'

// --- one vector tile, encoded by hand (Mapbox Vector Tile 2.1, protobuf) ---
const varint = (n: number) => {
  const out: number[] = []
  let v = n
  while (v > 127) {
    out.push((v & 127) | 128)
    v = Math.floor(v / 128)
  }
  out.push(v)
  return out
}
const zigzag = (n: number) => (n << 1) ^ (n >> 31)
const field = (no: number, wire: number) => varint((no << 3) | wire)
const bytes = (no: number, data: number[]) => [
  ...field(no, 2),
  ...varint(data.length),
  ...data,
]
const text = (no: number, s: string) => bytes(no, [...Buffer.from(s)])
const uint = (no: number, n: number) => [...field(no, 0), ...varint(n)]

// A square over the whole 4096 extent: MoveTo(0,0), LineTo x3, ClosePath.
// Command integers are (id | count << 3); coordinates are zigzag deltas.
const square = [
  9,
  zigzag(0),
  zigzag(0),
  26,
  zigzag(4096),
  zigzag(0),
  zigzag(0),
  zigzag(4096),
  zigzag(-4096),
  zigzag(0),
  15,
].flatMap(varint)
// type 3 = POLYGON, geometry = field 4
const feature = [...uint(3, 3), ...bytes(4, square)]
const layer = [
  ...text(1, 'water'),
  ...bytes(2, feature),
  ...uint(5, 4096),
  ...uint(15, 2),
]
const tile = Buffer.from(bytes(3, layer))

test('T-51-01 the production build draws the map from one bundled worker', async ({
  context,
  page,
}) => {
  // The map gets its own 30 s below; the rest of the test needs a little more.
  test.setTimeout(90_000)
  expect(token, 'run through scripts/ci-map-check.sh').not.toBe('')
  await context.addCookies([{ name: 'tb_session', value: token, url: origin }])

  const responses: Response[] = []
  const failed: string[] = []
  const workerUrls = new Set<string>()
  context.on('response', (response) => responses.push(response))
  context.on('requestfailed', (request) => failed.push(request.url()))
  context.on('request', (request) => {
    if (/maplibre-gl-worker-[^/]*\.js/.test(request.url()))
      workerUrls.add(request.url())
  })

  // Everything outside the app fails loudly; the tile host gets the fixture.
  const appHost = new URL(origin).host
  await context.route(
    (url) => url.host !== appHost,
    async (route) => {
      const url = new URL(route.request().url())
      if (url.host !== tileHost) return route.abort()
      if (url.pathname === '/planet') {
        return route.fulfill({
          json: {
            tilejson: '3.0.0',
            tiles: [`https://${tileHost}/planet/{z}/{x}/{y}.pbf`],
            minzoom: 0,
            maxzoom: 14,
            vector_layers: [{ id: 'water', fields: {} }],
          },
        })
      }
      if (url.pathname.endsWith('.pbf') && url.pathname.includes('/fonts/')) {
        return route.fulfill({ body: '' })
      }
      return route.fulfill({
        body: tile,
        contentType: 'application/x-protobuf',
      })
    },
  )

  // T-63-07: nothing the map page does may break the policy nginx sends. The
  // console also reports what happens inside the worker.
  const cspErrors: string[] = []
  context.on('console', (message) => {
    if (/content security policy/i.test(message.text()))
      cspErrors.push(message.text())
  })
  await page.addInitScript(() => {
    const seen: string[] = []
    Object.assign(window, { __csp: seen })
    document.addEventListener('securitypolicyviolation', (event) =>
      seen.push(`${event.violatedDirective} ${event.blockedURI}`),
    )
  })

  const first = await page.goto(japan)
  expect(await first!.headerValue('content-security-policy')).toContain(
    "default-src 'self'",
  )
  await page.waitForFunction(
    () => !!(window as unknown as { __tripboardMap?: unknown }).__tripboardMap,
    undefined,
    { timeout: 30_000 },
  )

  // The worker parsed the tile, or no water feature would exist.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const map = (
            window as unknown as {
              __tripboardMap: {
                querySourceFeatures: (
                  source: string,
                  options: { sourceLayer: string },
                ) => unknown[]
              }
            }
          ).__tripboardMap
          return map.querySourceFeatures('openmaptiles', {
            sourceLayer: 'water',
          }).length
        }),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0)

  await expect(
    page
      .locator('[data-testid^="pin-"]:not([data-testid="pin-unread"])')
      .first(),
  ).toBeVisible()

  expect(
    await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp),
  ).toEqual([])
  expect(cspErrors).toEqual([])

  expect([...workerUrls]).toHaveLength(1)
  const worker = responses.filter((r) => workerUrls.has(r.url()))
  expect(worker.map((r) => r.status())).toEqual([200])
  expect(await worker[0]!.headerValue('content-type')).toMatch(
    /^(application|text)\/javascript/,
  )

  const assets = responses.filter((r) =>
    new URL(r.url()).pathname.startsWith('/assets/'),
  )
  expect(assets.length).toBeGreaterThan(0)
  expect(
    assets
      .filter((r) => r.status() >= 400)
      .map((r) => `${r.status()} ${r.url()}`),
  ).toEqual([])
  expect(failed.filter((url) => url.includes('/assets/'))).toEqual([])

  // The test-only login stays unregistered in production. The app's Origin
  // keeps the origin check from being what answers.
  // Node does not know the --host-resolver-rules of the browser, so the call
  // goes to the mapped address itself.
  const direct = new URL(origin)
  direct.hostname = '127.0.0.1'
  const login = await context.request.post(`${direct.origin}/api/test/login`, {
    headers: { Origin: origin },
    data: {},
  })
  expect(login.status()).toBe(404)
})
