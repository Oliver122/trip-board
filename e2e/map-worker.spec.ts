import { expectNoSeriousViolations } from './a11y'
import { expect, test, type Page } from './fixtures'
import { api, testLogin } from './api'
import { showLocale } from './locale'
import { waitForMapLoaded } from './map'

const japanTrip = '/trips/10000000-0000-0000-0000-000000000001'
// Dev server: .../maplibre-gl-worker.mjs?worker_file&type=module; production
// build: /assets/maplibre-gl-worker-<hash>.js. The dev module that exports the
// URL (`?worker&url`) must stay reachable, or the app itself fails to start.
const workerRequest = /maplibre-gl-worker(\.mjs\?worker_file|-[\w-]+\.js)/
const tileRequest = '**://tiles.openfreemap.org/**'

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await testLogin(page, '100000000000000001')
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
})

// Blocks the worker script and counts the requests that were aborted.
async function blockWorker(page: Page) {
  const aborted: string[] = []
  await page.route(workerRequest, (route) => {
    aborted.push(route.request().url())
    return route.abort()
  })
  return aborted
}

const texts = {
  en: 'The map could not be loaded.',
  de: 'Die Karte konnte nicht geladen werden.',
} as const

for (const locale of ['en', 'de'] as const) {
  test(`T-51-04 a blocked map worker shows the banner, and Retry loads the map (${locale})`, async ({
    page,
  }) => {
    await showLocale(page, locale)
    const aborted = await blockWorker(page)
    await page.goto(japanTrip)
    const banner = page.getByTestId('tile-error')
    await expect(banner).toHaveText(new RegExp(texts[locale]))
    expect(aborted.length).toBeGreaterThan(0)
    // the list and its panel keep working
    const spot = page
      .getByTestId('spot-list')
      .getByRole('button', { name: /Fushimi Inari/ })
    await spot.click()
    const panel = page.getByRole('dialog')
    await expect(panel).toBeVisible()

    await panel.getByRole('button', { name: /^(Cancel|Abbrechen)$/ }).click()
    await page.unroute(workerRequest)
    await banner.getByRole('button').click()
    await expect(banner).toBeHidden()
    await waitForMapLoaded(page)
    await expect(banner).toBeHidden()
  })
}

test('T-51-04 Retry while the worker is still blocked shows the banner again, then loads', async ({
  page,
}) => {
  const aborted = await blockWorker(page)
  await page.goto(japanTrip)
  const banner = page.getByTestId('tile-error')
  await expect(banner).toBeVisible()
  const first = aborted.length
  await banner.getByRole('button').click()
  // a new worker was requested, and it failed too
  await expect.poll(() => aborted.length).toBeGreaterThan(first)
  await expect(banner).toBeVisible()
  await page.unroute(workerRequest)
  await banner.getByRole('button').click()
  await expect(banner).toBeHidden()
  await waitForMapLoaded(page)
})

test('T-51-04 coming back to the board after a worker failure shows the banner, or the map once reachable', async ({
  page,
}) => {
  await blockWorker(page)
  await page.goto(japanTrip)
  const banner = page.getByTestId('tile-error')
  await expect(banner).toBeVisible()
  // Client-side navigation (the page and its module state stay). The board
  // and the schedule share one map, so the way out is the trip list.
  const openJapan = async () => {
    await page.getByRole('link', { name: 'Trip Board' }).click()
    await expect(page).toHaveURL(/\/trips$/)
    await page
      .getByRole('article')
      .filter({ hasText: 'Japan 2026' })
      .getByRole('link')
      .first()
      .click()
    // the loaded map adds its camera hash
    await expect(page).toHaveURL(new RegExp(`${japanTrip}(#.*)?$`))
  }
  await openJapan()
  await expect(banner).toBeVisible()

  await openJapan()
  await expect(banner).toBeVisible()
  await page.unroute(workerRequest)
  await page.getByRole('link', { name: 'Trip Board' }).click()
  await expect(page).toHaveURL(/\/trips$/)
  await openJapan()
  await waitForMapLoaded(page)
  await expect(banner).toBeHidden()
})

test('T-51-04 a blocked worker and blocked tiles show the worker text', async ({
  page,
}) => {
  const aborted = await blockWorker(page)
  await page.route(tileRequest, (route) => route.abort())
  await page.goto(japanTrip)
  await expect(page.getByTestId('tile-error')).toHaveText(new RegExp(texts.en))
  expect(aborted.length).toBeGreaterThan(0)
  // a late tile failure never replaces the worker text
  await page.waitForTimeout(500)
  await expect(page.getByTestId('tile-error')).toHaveText(new RegExp(texts.en))
})

test('T-51-04 a worker error after a tile-less load still shows the worker text, and Retry loads', async ({
  page,
}) => {
  test.slow()
  await page.route(tileRequest, (route) => route.abort())
  // the worker request fails only after the map fired `load`, which can take
  // longer than 5 s in Firefox with software WebGL
  await page.route(workerRequest, async (route) => {
    await expect
      .poll(() => page.evaluate(() => Boolean(window.__tripboardMap)), {
        timeout: 20_000,
      })
      .toBe(true)
    await route.abort()
  })
  await page.goto(japanTrip)
  const banner = page.getByTestId('tile-error')
  await expect(banner).toHaveText(new RegExp(texts.en), { timeout: 25_000 })
  await page.waitForTimeout(500)
  await expect(banner).toHaveText(new RegExp(texts.en))

  await page.unroute(workerRequest)
  await page.unroute(tileRequest)
  await banner.getByRole('button').click()
  await expect(banner).toBeHidden()
  await waitForMapLoaded(page)
})

for (const theme of ['light', 'dark'] as const) {
  test(`T-51-05 the board with the worker banner has no serious a11y issue (${theme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.addInitScript((value) => {
      localStorage.setItem('theme', value)
    }, theme)
    await blockWorker(page)
    await page.goto(japanTrip)
    await expect(page.getByTestId('tile-error')).toBeVisible()
    await expectNoSeriousViolations(page, `worker banner, ${theme}`)
    for (const width of [1280, 768]) {
      await page.setViewportSize({ width, height: width === 1280 ? 800 : 1024 })
      await test.info().attach(`worker-banner-${theme}-${width}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      })
    }
  })
}
