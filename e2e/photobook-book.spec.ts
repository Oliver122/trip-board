import { readFileSync } from 'node:fs'
import { api } from './api'
import { expect, test, type Locator, type Page } from './fixtures'
import { waitForMap } from './map'
import {
  aiko,
  createTrip,
  deleteTrip,
  fixture,
  login,
  openBook,
  openMap,
  photo,
  photoList,
  sameMap,
  setLocale,
  sven,
  tagMap,
} from './photobook'

const desktop = { width: 1280, height: 800 }
const tablet = { width: 768, height: 900 }
const phone = { width: 375, height: 812 }
const narrow = { width: 360, height: 740 }

/** The box of the map's area in the trip layout, hidden or not. */
const mapArea = (page: Page) =>
  page.locator('#trip-map-overlay').locator('xpath=..')
const canvas = (page: Page) => page.locator('canvas.maplibregl-canvas')
const viewParam = (page: Page) => new URL(page.url()).searchParams.get('view')

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('not rendered')
  return box
}

/** How far a day page's top is below the top of the book's scroller. */
function offsetOfDay(page: Page, day: string) {
  return page.getByTestId(`book-day-${day}`).evaluate((section) => {
    const scroller = section.closest('[data-testid="photobook-scroll"]')!
    return (
      section.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    )
  })
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `test-results/56/${name}.png` })
}

/** The canvas is as big as the map's area, give or take a rounded pixel. */
async function expectCanvasFills(page: Page) {
  await expect
    .poll(async () => {
      const area = await boxOf(mapArea(page))
      const drawn = await boxOf(canvas(page))
      return Math.max(
        Math.abs(area.width - drawn.width),
        Math.abs(area.height - drawn.height),
      )
    })
    .toBeLessThanOrEqual(1)
}

/**
 * Tabs on from the first toolbar control until the focus comes round again and
 * says whether it was ever inside the map.
 */
async function tabReachesMap(page: Page, browserName: string) {
  // WebKit skips buttons on a plain Tab (see keyboard.ts).
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  const start = page.getByTestId('day-bar-2026-04-13')
  await start.focus()
  for (let step = 0; step < 400; step += 1) {
    await page.keyboard.press(tab)
    const at = await page.evaluate(() => {
      const active = document.activeElement
      const map = document.querySelector('#trip-map-overlay')?.parentElement
      return {
        inMap: Boolean(active && map?.contains(active)),
        round: active?.getAttribute('data-testid') === 'day-bar-2026-04-13',
      }
    })
    if (at.inMap) return true
    if (at.round) return false
  }
  throw new Error('Tab never came round to the toolbar again')
}

test('T-56-03 at 1280 px the book is full width with cover and day pages, and Map opens the same map on the right, kept by a reload', async ({
  page,
  browserName,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(desktop)
  await login(page, aiko)
  await setLocale(page, 'en')
  await openBook(page)

  const title = page.getByRole('heading', { level: 1 })
  await expect(title).toHaveCount(1)
  await expect(title).toHaveText('Japan 2026')
  for (const day of ['2026-04-13', '2026-04-18', 'none']) {
    await expect(page.getByTestId(`book-day-${day}`)).toBeVisible()
  }
  await expect(page.getByTestId(`book-caption-${photo.crossing}`)).toHaveText(
    'Crossing from above',
  )
  expect(
    (await boxOf(page.getByTestId('book-day-2026-04-13'))).width,
  ).toBeGreaterThan(900)

  // Closed at first: no view parameter, the map is hidden from everyone.
  const button = page.getByTestId('photobook-map')
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  expect(viewParam(page)).toBeNull()
  await expect(mapArea(page)).toHaveAttribute('aria-hidden', 'true')
  await expect(canvas(page)).toBeHidden()
  await shot(page, 'book-1280')
  expect(await tabReachesMap(page, browserName)).toBe(false)

  await waitForMap(page)
  await tagMap(page)
  const entries = await page.evaluate(() => history.length)

  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  expect(viewParam(page)).toBe('map')
  await expect(canvas(page)).toBeVisible()
  await expect(mapArea(page)).not.toHaveAttribute('aria-hidden', 'true')
  await expect
    .poll(async () => (await boxOf(mapArea(page))).width / desktop.width)
    .toBeCloseTo(0.45, 2)
  const area = await boxOf(mapArea(page))
  expect(area.x + area.width).toBeCloseTo(desktop.width, 0)
  await expectCanvasFills(page)
  expect(await sameMap(page)).toBe(true)
  // The same walk does find the map when it is open, so it can tell.
  expect(await tabReachesMap(page, browserName)).toBe(true)
  expect(await page.evaluate(() => history.length)).toBe(entries)
  await shot(page, 'book-1280-map')

  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  expect(viewParam(page)).toBeNull()
  await expect(canvas(page)).toBeHidden()
  expect(await sameMap(page)).toBe(true)

  await button.click()
  // Software WebGL can keep the page busy for seconds while the map opens, so
  // this waits as long as the map helpers do.
  await expect(button).toHaveAttribute('aria-pressed', 'true', {
    timeout: 20_000,
  })
  await page.reload()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas(page)).toBeVisible()
  await expectCanvasFills(page)
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await expect(canvas(page)).toBeHidden()
})

test('T-56-03 the book keeps the day at the top when the map opens and closes', async ({
  page,
}) => {
  await page.setViewportSize(desktop)
  await login(page, aiko)
  await setLocale(page, 'en')
  await openBook(page)
  const entry = page.getByTestId('day-bar-2026-04-18')
  await entry.click()
  await expect
    .poll(async () => Math.abs(await offsetOfDay(page, '2026-04-18')))
    .toBeLessThanOrEqual(2)

  for (const pressed of ['true', 'false']) {
    const before = (await boxOf(page.getByTestId('book-day-2026-04-18'))).width
    await page.getByTestId('photobook-map').click()
    await expect(page.getByTestId('photobook-map')).toHaveAttribute(
      'aria-pressed',
      pressed,
    )
    // The pages are laid out for the new width, and the day is still on top.
    await expect
      .poll(
        async () =>
          (await boxOf(page.getByTestId('book-day-2026-04-18'))).width,
      )
      .not.toBe(before)
    await expect
      .poll(async () => Math.abs(await offsetOfDay(page, '2026-04-18')))
      .toBeLessThanOrEqual(4)
    await expect(entry).toHaveAttribute('aria-current', 'true')
  }
})

test('T-56-03 at 768 px the map takes the lower half, and at 375 px the floating button switches between book and map', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(tablet)
  await login(page, aiko)
  await setLocale(page, 'en')
  await openBook(page)
  await expect(canvas(page)).toBeHidden()
  await shot(page, 'book-768')

  const book = page.getByTestId('photobook')
  const whole = await boxOf(book)
  await openMap(page)
  await expect(canvas(page)).toBeVisible()
  await expectCanvasFills(page)
  await expect
    .poll(async () => (await boxOf(mapArea(page))).height / whole.height)
    .toBeCloseTo(0.5, 1)
  const area = await boxOf(mapArea(page))
  const half = await boxOf(book)
  expect(area.width).toBeCloseTo(tablet.width, 0)
  expect(area.y).toBeGreaterThanOrEqual(half.y + half.height - 1)
  expect(area.y + area.height).toBeCloseTo(whole.y + whole.height, 0)
  await shot(page, 'book-768-map')

  await page.setViewportSize(phone)
  await page.goto(page.url().replace('?view=map', ''))
  const toggle = page.getByTestId('photobook-view-toggle')
  await expect(toggle).toHaveText('Map')
  await expect(page.getByTestId('photobook-map')).toHaveCount(0)
  await expect(page.getByTestId(`book-photo-${photo.crossing}`)).toBeVisible()
  await expect(canvas(page)).toBeHidden()
  await shot(page, 'book-375')

  await toggle.click()
  await expect(toggle).toHaveText('Book')
  await expect(canvas(page)).toBeVisible()
  await expect(book).toBeHidden()

  await toggle.click()
  await expect(toggle).toHaveText('Map')
  await expect(page.getByTestId(`book-photo-${photo.crossing}`)).toBeVisible()
  await expect(canvas(page)).toBeHidden()
})

test('T-56-04 the day bar jumps to a day, follows the scroll position, and at 360 px the toolbar stays one row', async ({
  page,
}) => {
  await page.setViewportSize(desktop)
  await login(page, aiko)
  await setLocale(page, 'en')
  await openBook(page)
  const first = page.getByTestId('day-bar-2026-04-13')
  const later = page.getByTestId('day-bar-2026-04-18')
  await expect(first).toHaveText('13 Apr')
  await expect(later).toHaveText('18 Apr')
  await expect(first).toHaveAttribute('aria-current', 'true')

  await later.click()
  const heading = page.getByRole('heading', { name: 'Sat 18 Apr' })
  await expect(heading).toBeFocused()
  await expect(heading).toBeInViewport()
  await expect(later).toHaveAttribute('aria-current', 'true')
  await expect(first).not.toHaveAttribute('aria-current', 'true')
  await expect
    .poll(async () => Math.abs(await offsetOfDay(page, '2026-04-18')))
    .toBeLessThanOrEqual(2)
  const toolbar = page.getByTestId('photobook-toolbar')
  const bar = await boxOf(toolbar)
  expect((await boxOf(heading)).y).toBeGreaterThanOrEqual(bar.y + bar.height)
  await shot(page, 'daybar-1280')

  await page
    .getByTestId('photobook-scroll')
    .evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(first).toHaveAttribute('aria-current', 'true')
  await expect(later).not.toHaveAttribute('aria-current', 'true')

  await page.setViewportSize(narrow)
  await expect(page.getByTestId('add-photos')).toHaveAccessibleName(
    'Add photos',
  )
  await expect(page.getByTestId('add-photos')).toHaveText('')
  expect((await boxOf(toolbar)).height).toBeLessThanOrEqual(56)
  const sideways = await page.evaluate(() =>
    [
      document.documentElement,
      document.querySelector('[data-testid="photobook-scroll"]')!,
    ].map((element) => element.scrollWidth - element.clientWidth),
  )
  expect(sideways).toEqual([0, 0])
  await shot(page, 'book-360')
})

test('T-56-04 with reduced motion the jump to a day is instant', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize(desktop)
  await login(page, aiko)
  await setLocale(page, 'en')
  await openBook(page)
  await expect(page.getByTestId('day-bar-2026-04-18')).toBeVisible()
  // Read in the same task as the click: a smooth scroll would not have moved.
  const offset = await page.evaluate(() => {
    document
      .querySelector<HTMLElement>('[data-testid="day-bar-2026-04-18"]')!
      .click()
    const scroller = document.querySelector('[data-testid="photobook-scroll"]')!
    const section = document.querySelector(
      '[data-testid="book-day-2026-04-18"]',
    )!
    return (
      section.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    )
  })
  expect(Math.abs(offset)).toBeLessThanOrEqual(2)
})

test('T-56-03 the cover counts agree with the photo list of the trip', async ({
  page,
}) => {
  await page.setViewportSize(desktop)
  await login(page, sven)
  await setLocale(page, 'en')
  const tripId = await createTrip(page, 'Cover counts')
  try {
    const uploads = [
      ['gps-shibuya.jpg', '2026-05-01T10:00:00', '35.66', '139.70'],
      ['gps-shibuya.jpg', '2026-05-01T11:00:00', '35.66', '139.70'],
      ['gps-kyoto.jpg', '2026-05-02T09:00:00', '35.01', '135.77'],
    ] as const
    for (const [name, takenAt, lat, lng] of uploads) {
      await api(page, 'POST', `/api/trips/${tripId}/photos`, {
        multipart: {
          takenAt,
          lat,
          lng,
          caption: `Taken ${takenAt.slice(0, 10)}`,
          file: {
            name,
            mimeType: 'image/jpeg',
            buffer: readFileSync(fixture(name)),
          },
        },
      })
    }
    await page.goto(`/trips/${tripId}/photos`)
    const { photos } = await photoList(page, tripId)
    expect(photos).toHaveLength(3)
    await expect(page.getByTestId('cover-counts')).toHaveText(
      `${photos.length} photos · 2 days · 2 places`,
    )
    await expect(page.getByTestId(`book-photo-${photos[0]!.id}`)).toBeVisible()
    await shot(page, 'cover-own-trip')
    await page.getByTestId('day-bar-2026-05-01').click()
    await expect
      .poll(async () => Math.abs(await offsetOfDay(page, '2026-05-01')))
      .toBeLessThanOrEqual(2)
    await shot(page, 'day-own-trip')
  } finally {
    await deleteTrip(page, tripId)
  }
})
