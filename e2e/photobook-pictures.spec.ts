import { readFileSync } from 'node:fs'
import { api } from './api'
import { expect, test, type Locator, type Page } from './fixtures'
import { freshUser } from './low-data'
import { waitForMap, waitForMapStill } from './map'
import {
  createTrip,
  deleteTrip,
  fixture,
  japan,
  jumpTo,
  login,
  mapCentre,
  openMap,
  photosUrl,
  sameMap,
  setLocale,
  tagMap,
  tom,
  uploadPhoto,
} from './photobook'
import {
  allShots,
  kyoto,
  pictureOf,
  pictureTotal,
  placedShots,
  routePhotos,
  sapporo,
  shibuya,
  shots,
} from './pictures'

const desktop = { width: 1280, height: 800 }
const tablet = { width: 768, height: 900 }
const phone = { width: 375, height: 812 }
const picturesUrl = `${photosUrl}?view=pictures`

const viewParam = (page: Page) => new URL(page.url()).searchParams.get('view')
const toggle = (page: Page) => page.getByTestId('photobook-pictures')
const mapArea = (page: Page) =>
  page.locator('#trip-map-overlay').locator('xpath=..')

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('not rendered')
  return box
}

/** The map's centre and zoom. */
async function viewOf(page: Page) {
  const zoom = await page.evaluate(() =>
    (
      window as unknown as { __tripboardMap: { getZoom: () => number } }
    ).__tripboardMap.getZoom(),
  )
  return { ...(await mapCentre(page)), zoom }
}

async function expectView(
  page: Page,
  view: Awaited<ReturnType<typeof viewOf>>,
) {
  await expect
    .poll(async () => {
      const now = await viewOf(page)
      return Math.max(
        Math.abs(now.lng - view.lng),
        Math.abs(now.lat - view.lat),
        Math.abs(now.zoom - view.zoom),
      )
    })
    .toBeLessThan(0.02)
}

function panLimit(page: Page) {
  return page.evaluate(() => {
    const bounds = (
      window as unknown as {
        __tripboardMap: {
          getMaxBounds: () => { toArray: () => number[][] } | null
        }
      }
    ).__tripboardMap.getMaxBounds()
    return bounds?.toArray() ?? null
  })
}

/** Waits until the pictures are drawn and the map has shown all of them. */
async function waitForPictures(page: Page, total: number) {
  await waitForMap(page)
  // CI draws the map without a GPU: the first frame at full width blocks the
  // page for up to 5 s, coming from the board.
  await expect(page.getByTestId('pictures')).toBeAttached({ timeout: 20_000 })
  await expect.poll(() => pictureTotal(page)).toBe(total)
  await waitForMapStill(page)
}

/** What each card and stack covers, with its badge and turned edges. */
function pictureBoxes(page: Page) {
  return page.locator('[data-picture]').evaluateAll((nodes) =>
    nodes.map((node) => {
      const boxes = [node, ...node.querySelectorAll('span')].map((element) =>
        element.getBoundingClientRect(),
      )
      return {
        left: Math.min(...boxes.map((box) => box.left)),
        top: Math.min(...boxes.map((box) => box.top)),
        right: Math.max(...boxes.map((box) => box.right)),
        bottom: Math.max(...boxes.map((box) => box.bottom)),
      }
    }),
  )
}

test.beforeEach(async ({ page }) => {
  // The views are compared, not the ways between them.
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('T-57-03 Big pictures fills the page with the same map, survives a reload, hides pins, markers and the book, and goes back to where it was opened', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize(desktop)
  await login(page, tom)
  await setLocale(page, 'en')
  await routePhotos(page, allShots)
  await page.goto(photosUrl)
  const scroller = page.getByTestId('photobook-scroll')
  const markers = page.locator('[data-testid^="photo-marker-"]')
  const pins = page.locator('[data-testid^="pin-"]')

  // The book keeps its place.
  await page.getByTestId('day-bar-2026-04-16').click()
  const day = page.getByTestId('book-day-2026-04-16')
  const offset = async () => (await boxOf(day)).y - (await boxOf(scroller)).y
  await expect.poll(offset).toBeLessThan(5)
  await toggle(page).click()
  await expect.poll(() => viewParam(page)).toBe('pictures')
  await expect(scroller).toBeHidden()
  await toggle(page).click()
  await expect.poll(() => viewParam(page)).toBeNull()
  await expect(day).toBeVisible()
  await expect.poll(async () => Math.abs(await offset())).toBeLessThan(5)

  // From the map and back to it.
  await openMap(page)
  await waitForMap(page)
  await expect(markers.first()).toBeAttached()
  await tagMap(page)
  await toggle(page).click()
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('photobook-map')).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await waitForPictures(page, placedShots.length)
  await expect(markers).toHaveCount(0)
  await expect(pins).toHaveCount(0)
  await expect(page.getByTestId('day-bar')).toHaveCount(0)
  const toolbar = await boxOf(page.getByTestId('photobook-toolbar'))
  expect(toolbar.height).toBeLessThanOrEqual(56)
  await expect
    .poll(async () => {
      const area = await boxOf(mapArea(page))
      const canvas = await boxOf(page.locator('canvas.maplibregl-canvas'))
      return Math.max(
        Math.abs(area.x),
        Math.abs(area.width - desktop.width),
        Math.abs(area.y - (toolbar.y + toolbar.height)),
        Math.abs(area.y + area.height - desktop.height),
        Math.abs(area.width - canvas.width),
        Math.abs(area.height - canvas.height),
      )
    })
    .toBeLessThanOrEqual(1)

  await toggle(page).focus()
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press('Tab')
    expect(
      await scroller.evaluate((book) => book.contains(document.activeElement)),
    ).toBe(false)
  }

  await toggle(page).click()
  await expect.poll(() => viewParam(page)).toBe('map')
  await expect(markers.first()).toBeAttached()
  await expect(pins.first()).toBeAttached()
  await expect(page.getByTestId('pictures')).toHaveCount(0)
  expect(await sameMap(page)).toBe(true)

  // After a reload the way back is the book.
  await toggle(page).click()
  await page.reload()
  await waitForPictures(page, placedShots.length)
  await toggle(page).click()
  await expect.poll(() => viewParam(page)).toBeNull()
  await expect(scroller).toBeVisible()

  await page.setViewportSize(phone)
  await page.goto(picturesUrl)
  await waitForPictures(page, placedShots.length)
  expect(
    (await boxOf(page.getByTestId('photobook-toolbar'))).height,
  ).toBeLessThanOrEqual(56)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0)
  const book = page.getByTestId('photobook-view-toggle')
  await expect(book).toHaveText('Book')
  await book.click()
  await expect(scroller).toBeVisible()
  await expect.poll(() => viewParam(page)).toBeNull()
})

for (const [name, size] of Object.entries({ desktop, tablet, phone })) {
  test(`T-57-04 every photo is completely visible after opening, none overlap, and close ones split when zoomed in (${name})`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000)
    await page.setViewportSize(size)
    await login(page, tom)
    await setLocale(page, 'en')
    await routePhotos(page, allShots)
    await page.goto(picturesUrl)
    await waitForPictures(page, placedShots.length)
    await testInfo.attach(`all-${name}`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
    await expect(pictureOf(page, shots.outside.id)).toHaveCount(1)

    const area = await boxOf(mapArea(page))
    const boxes = await pictureBoxes(page)
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(area.x - 1)
      expect(box.top).toBeGreaterThanOrEqual(area.y - 1)
      expect(box.right).toBeLessThanOrEqual(area.x + area.width + 1)
      expect(box.bottom).toBeLessThanOrEqual(area.y + area.height + 1)
    }
    boxes.forEach((box, index) => {
      for (const other of boxes.slice(index + 1)) {
        const apart = Math.max(
          other.left - box.right,
          box.left - other.right,
          other.top - box.bottom,
          box.top - other.bottom,
        )
        expect(apart).toBeGreaterThanOrEqual(-1)
      }
    })

    const all = await viewOf(page)
    // Near enough that 60 m are more than a picture; the phone shows less.
    await jumpTo(page, kyoto.lng, kyoto.lat, name === 'phone' ? 17.7 : 18.2)
    await expect(page.getByTestId('picture-card')).toHaveCount(3)
    for (const { id } of shots.close) {
      await expect(pictureOf(page, id)).toHaveAttribute('data-pictures', id)
    }
    await testInfo.attach(`split-${name}`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
    await jumpTo(page, shibuya.lng, shibuya.lat, 20)
    await expect(page.getByTestId('picture-count')).toHaveText('5')

    await page.getByRole('button', { name: 'Show all photos' }).click()
    await expectView(page, all)
    await expect.poll(() => pictureTotal(page)).toBe(placedShots.length)
  })
}

test('T-57-04 the board has its own view and pan limit again after the mode', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(desktop)
  await login(page, tom)
  await setLocale(page, 'en')
  await routePhotos(page, allShots)
  await page.goto(`/trips/${japan}`)
  await waitForMap(page)
  await waitForMapStill(page)
  const view = await viewOf(page)
  const limit = await panLimit(page)
  expect(limit).not.toBeNull()
  const hash = new URL(page.url()).hash

  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Photobook' })
    .click()
  await toggle(page).click()
  await waitForPictures(page, placedShots.length)
  expect(await panLimit(page)).toBeNull()
  expect((await viewOf(page)).zoom).toBeLessThan(view.zoom)

  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Board', exact: true })
    .click()
  await expectView(page, view)
  expect(await panLimit(page)).toEqual(limit)
  await expect(page.locator('[data-testid^="pin-"]').first()).toBeAttached()
  await expect.poll(() => new URL(page.url()).hash).toBe(hash)
})

test('T-57-05 a stack opens only its photos and gets the focus back with the map unmoved, a card opens the whole book, and Show on map leads to the map', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize(desktop)
  await login(page, tom)
  await setLocale(page, 'en')
  await routePhotos(page, allShots)
  await page.goto(picturesUrl)
  await waitForPictures(page, placedShots.length)

  await jumpTo(page, shibuya.lng, shibuya.lat, 12)
  const stack = pictureOf(page, shots.samePoint[0]!.id)
  await expect(stack).toHaveAccessibleName('5 photos, Near Japan')
  const before = await viewOf(page)
  await stack.focus()
  await page.keyboard.press('Enter')
  const viewer = page.getByTestId('photo-lightbox')
  const counter = viewer.getByTestId('viewer-counter')
  await expect(counter).toHaveText('1 / 5')
  for (let position = 2; position <= 5; position += 1) {
    await page.keyboard.press('ArrowRight')
    await expect(counter).toHaveText(`${position} / 5`)
  }
  await page.keyboard.press('ArrowRight')
  await expect(counter).toHaveText('5 / 5')
  await expect(viewer.getByTestId('viewer-photo')).toHaveAttribute(
    'src',
    new RegExp(shots.samePoint[4]!.id),
  )
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(stack).toBeFocused()
  await expectView(page, before)
  expect(viewParam(page)).toBe('pictures')

  await jumpTo(page, sapporo.lng, sapporo.lat, 10)
  const city = shots.cities[2]!
  await pictureOf(page, city.id).click()
  const position = allShots.findIndex(({ id }) => id === city.id) + 1
  await expect(counter).toHaveText(`${position} / ${allShots.length}`)
  await viewer.getByTestId('viewer-show-on-map').click()
  await expect(viewer).toHaveCount(0)
  await expect.poll(() => viewParam(page)).toBe('map')
  await expect(page.getByTestId(`photo-marker-${city.id}`)).toHaveAttribute(
    'data-highlighted',
    'true',
  )
})

test('T-57-07 an added photo and one of another member appear without a reload and without moving the map', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize(desktop)
  await page.route('**/api/geocode/reverse**', (route) =>
    route.fulfill({ json: { label: 'Kyoto', lat: 35.01, lng: 135.77 } }),
  )
  // Their own users: the upload limit of the seeded ones is shared.
  await login(page, freshUser())
  await setLocale(page, 'en')
  const tripId = await createTrip(page, `Big pictures ${Date.now()}`)
  const other = await browser.newPage()
  try {
    const invite = await api<{ code: string }>(
      page,
      'POST',
      `/api/trips/${tripId}/invites`,
      { data: { role: 'planner' } },
    )
    await login(other, freshUser())
    await api(other, 'POST', `/api/join/${invite.code}`)
    await uploadPhoto(page, tripId, { lat: '35.0116', lng: '135.7681' })
    await uploadPhoto(page, tripId, { lat: '35.6582', lng: '139.7022' })

    await page.goto(`/trips/${tripId}/photos?view=pictures`)
    await waitForPictures(page, 2)
    const view = await viewOf(page)

    await page.getByTestId('photo-file-input').setInputFiles({
      name: 'gps-kyoto.jpg',
      mimeType: 'image/jpeg',
      buffer: readFileSync(fixture('gps-kyoto.jpg')),
    })
    await page.getByTestId('upload-start').click()
    await expect(page.getByTestId('upload-review')).toHaveCount(0, {
      timeout: 60_000,
    })
    await expect.poll(() => pictureTotal(page)).toBe(3)
    await expectView(page, view)

    await uploadPhoto(other, tripId, { lat: '35.6582', lng: '139.7022' })
    await expect.poll(() => pictureTotal(page), { timeout: 30_000 }).toBe(4)
    await expectView(page, view)
  } finally {
    await other.close()
    await deleteTrip(page, tripId)
  }
})

test('T-57-08 photos without a place are counted, and without any place there is a way back to the book', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(desktop)
  await login(page, tom)
  await setLocale(page, 'en')
  await routePhotos(page, allShots)
  await page.goto(picturesUrl)
  await waitForPictures(page, placedShots.length)
  const line = page.getByTestId('pictures-unplaced')
  await expect(line).toHaveText('2 photos without a place are not shown')

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await routePhotos(page, placedShots)
  await page.reload()
  await waitForPictures(page, placedShots.length)
  await expect(line).toHaveCount(0)

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await routePhotos(page, shots.unplaced)
  await page.reload()
  const empty = page.getByTestId('pictures-empty')
  await expect(empty).toContainText('No photos on the map yet')
  await empty.getByRole('button', { name: 'Back to the book' }).click()
  await expect(page.getByTestId('photobook-scroll')).toBeVisible()
  await expect.poll(() => viewParam(page)).toBeNull()
  await expect(toggle(page)).toBeFocused()
})

test('T-57-09 with low data on, the map asks first, no file is requested before Load all, and then only the drawn ones', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(desktop)
  await page.addInitScript(() => localStorage.setItem('dataSaver', 'on'))
  const requested = new Set<string>()
  page.on('request', (request) => {
    const id = /\/images\/([^/]+)\/file/.exec(request.url())?.[1]
    if (id) requested.add(id)
  })
  await login(page, tom)
  await setLocale(page, 'en')
  await routePhotos(page, allShots)
  await page.goto(picturesUrl)
  await expect(page.getByTestId('map-gate')).toBeVisible()
  await expect(page.getByTestId('pictures')).toHaveCount(0)
  await page.getByRole('button', { name: 'Load map' }).click()
  await waitForPictures(page, placedShots.length)
  await expect(
    page.getByTestId('pictures').getByTestId('photo-placeholder').first(),
  ).toBeVisible()
  expect([...requested]).toEqual([])

  const loadAll = page.getByTestId('pictures-load-all')
  await expect(loadAll).toHaveText('Load all (3.0 MB)')
  const drawn = await page
    .locator('[data-pictures]')
    .evaluateAll((nodes) =>
      nodes.flatMap((node) =>
        node.getAttribute('data-pictures')!.split(' ').slice(0, 3),
      ),
    )
  expect(drawn.length).toBeLessThan(placedShots.length)
  await loadAll.click()
  await expect(loadAll).toHaveCount(0)
  await expect.poll(() => [...requested].sort()).toEqual([...drawn].sort())
})
