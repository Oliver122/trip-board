import { api, apiResponse } from './api'
import { expectNoSeriousViolations } from './a11y'
import { expect, test, type Browser, type Locator, type Page } from './fixtures'
import { png } from './low-data'
import { waitForMap, waitForMapLoaded, waitForMapStill } from './map'
import {
  aiko,
  createTrip,
  deleteTrip,
  fixture,
  japan,
  jumpTo,
  kamoPoint,
  login,
  mapCentre,
  openBook,
  openMap,
  photo,
  photoList,
  photosUrl,
  sameMap,
  setLocale,
  shibuyaSky,
  showUnplaced,
  sven,
  tagMap,
  tom,
  uploadSpare,
} from './photobook'

const desktop = { width: 1280, height: 800 }

/** Degrees between the map's centre and a point. */
async function fromCentre(page: Page, point: { lng: number; lat: number }) {
  const centre = await mapCentre(page)
  return Math.hypot(centre.lng - point.lng, centre.lat - point.lat)
}

/** A trip of sven's with aiko as planner and tom as visitor. */
async function inOwnTrip(
  page: Page,
  browser: Browser,
  run: (trip: {
    tripId: string
    addPhoto: () => Promise<string>
  }) => Promise<void>,
) {
  const owner = await browser.newPage()
  await login(owner, sven)
  const tripId = await createTrip(owner, `Photobook page ${Date.now()}`)
  try {
    for (const [discordId, role] of [
      [aiko, 'planner'],
      [tom, 'visitor'],
    ] as const) {
      const invite = await api<{ code: string }>(
        owner,
        'POST',
        `/api/trips/${tripId}/invites`,
        { data: { role } },
      )
      await login(page, discordId)
      await api(page, 'POST', `/api/join/${invite.code}`)
    }
    // No point and no date: it waits under *Not placed yet*.
    const addPhoto = async () => {
      const body = await api<{ id: string }>(
        owner,
        'POST',
        `/api/trips/${tripId}/photos`,
        {
          multipart: {
            file: {
              name: 'p.png',
              mimeType: 'image/png',
              buffer: Buffer.from(png, 'base64'),
            },
          },
        },
      )
      return body.id
    }
    await run({ tripId, addPhoto })
  } finally {
    await deleteTrip(owner, tripId)
    await owner.close()
  }
}

function dragFiles(page: Page) {
  return page.evaluateHandle((base64) => {
    const data = new DataTransfer()
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    data.items.add(new File([bytes], 'p.png', { type: 'image/png' }))
    return data
  }, png)
}

async function middle(element: Locator) {
  const box = (await element.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Whether `layer` is what lies on top at each of the places. */
async function expectOnTop(
  layer: Locator,
  places: { x: number; y: number }[],
  label: string,
) {
  const covered = await layer.evaluate(
    (element, points) =>
      points.map((point) =>
        element.contains(document.elementFromPoint(point.x, point.y)),
      ),
    places,
  )
  expect(covered, label).toEqual(places.map(() => true))
}

test('R-56-13 the viewer, review dialog, spot picker and drop overlay cover the map controls, the floating button and the bottom bar', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000)
  await inOwnTrip(page, browser, async ({ tripId, addPhoto }) => {
    const id = await addPhoto()
    await login(page, aiko)
    await setLocale(page, 'en')

    for (const [width, map] of [
      [1280, false],
      [1280, true],
      [768, false],
      [768, true],
      [390, false],
    ] as const) {
      const at = `${width}${map ? ' with map' : ''}`
      const phone = width < 640
      await page.setViewportSize({ width, height: 800 })
      const open = async () => {
        await page.goto(`/trips/${tripId}/photos${map ? '?view=map' : ''}`)
        await expect(page.getByTestId(`book-photo-${id}`)).toBeVisible()
      }
      await open()
      // Hidden or not, the controls have their place in the layout.
      const zoomIn = page.locator('button[aria-label="Zoom in"]')
      const places: { x: number; y: number }[] = []
      if (phone) {
        places.push(
          await middle(page.getByTestId('photobook-view-toggle')),
          await middle(page.getByTestId('tab-bar')),
        )
      } else {
        await waitForMapLoaded(page)
        places.push(await middle(zoomIn))
      }

      await page.getByTestId(`book-photo-${id}`).click()
      const viewer = page.getByTestId('photo-lightbox')
      await expect(viewer).toBeVisible()
      await expectOnTop(viewer.locator('xpath=..'), places, `viewer ${at}`)
      await page.screenshot({
        path: `test-results/56/w4-viewer-${width}${map ? '-map' : ''}.png`,
      })
      await page.keyboard.press('Escape')
      await expect(viewer).toHaveCount(0)

      await page
        .getByTestId('photo-file-input')
        .setInputFiles(fixture('no-gps.png'))
      const review = page.getByTestId('upload-review')
      await expect(review).toBeVisible()
      await expectOnTop(review.locator('xpath=..'), places, `review ${at}`)
      await page.keyboard.press('Escape')
      await expect(review).toHaveCount(0)

      await showUnplaced(page)
      await page.getByTestId(`pick-spot-${id}`).click()
      const picker = page.getByRole('dialog', { name: 'Pick a spot' })
      await expect(picker).toBeVisible()
      await expectOnTop(picker.locator('xpath=..'), places, `spot picker ${at}`)
      await page.keyboard.press('Escape')
      await expect(picker).toHaveCount(0)

      const book = page.getByTestId('photobook-scroll')
      const files = await dragFiles(page)
      await book.dispatchEvent('dragenter', { dataTransfer: files })
      await book.dispatchEvent('dragover', { dataTransfer: files })
      const overlay = page.getByTestId('drop-overlay')
      await expect(overlay).toBeVisible()
      // The overlay lets the pointer through, which hit testing skips.
      await overlay.evaluate((element) => {
        element.style.pointerEvents = 'auto'
      })
      // It covers the book: what lies beside or below it stays uncovered.
      const area = (await page.getByTestId('photobook').boundingBox())!
      const inside = places.filter(
        (point) =>
          point.x < area.x + area.width && point.y < area.y + area.height,
      )
      if (!map) expect(inside.length, `overlay ${at}`).toBeGreaterThan(0)
      await expectOnTop(overlay, inside, `drop overlay ${at}`)
    }
  })
})

test('T-56-05 placing opens the map and closes it again, a placed photo is highlighted, a marker leads to its photo, and tom cannot add or place', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize(desktop)
  await inOwnTrip(page, browser, async ({ tripId, addPhoto }) => {
    const id = await addPhoto()
    await login(page, aiko)
    await setLocale(page, 'en')
    await page.goto(`/trips/${tripId}/photos`)
    const tile = page.getByTestId(`book-photo-${id}`)
    await expect(tile).toBeVisible()
    const mapButton = page.getByTestId('photobook-map')
    const canvas = page.locator('canvas.maplibregl-canvas')
    await waitForMapLoaded(page)
    await expect(mapButton).toHaveAttribute('aria-pressed', 'false')
    await expect(canvas).toBeHidden()

    await expect(page.getByTestId('not-placed')).toContainText(
      '1 photo without a place',
    )
    await showUnplaced(page)
    await page.getByTestId(`place-on-map-${id}`).click()
    const hint = page.getByTestId('placing-hint')
    await expect(hint).toBeVisible()
    await expect(canvas).toBeVisible()
    await expect(mapButton).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(hint).toHaveCount(0)
    await expect(canvas).toBeHidden()
    await expect(mapButton).toHaveAttribute('aria-pressed', 'false')
    expect((await photoList(page, tripId)).photos[0]?.lat).toBeNull()

    await page.getByTestId(`place-on-map-${id}`).click()
    await expect(canvas).toBeVisible()
    await canvas.click()
    await expect(hint).toHaveCount(0)
    await expect(canvas).toBeHidden()
    await expect(tile).toHaveAttribute('data-highlighted', 'true')
    await expect(tile).toBeInViewport()
    await expect(page.getByTestId('not-placed')).toHaveCount(0)
    const stored = (await photoList(page, tripId)).photos[0]!
    const point = { lng: stored.lng!, lat: stored.lat! }

    // With the map open: a marker highlights, closing the viewer flies.
    await page.reload()
    await openMap(page)
    await waitForMapLoaded(page)
    await jumpTo(page, point.lng, point.lat)
    await expect(tile).toHaveAttribute('data-highlighted', 'false')
    await page.getByTestId(`photo-marker-${id}`).click()
    await expect(tile).toHaveAttribute('data-highlighted', 'true')
    await expect(tile).toBeInViewport()

    await jumpTo(page, point.lng - 1, point.lat - 0.5)
    await tile.click()
    const viewer = page.getByTestId('photo-lightbox')
    await expect(viewer).toBeVisible()
    await waitForMapStill(page)
    expect(await fromCentre(page, point)).toBeGreaterThan(0.5)
    await page.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
    await expect.poll(() => fromCentre(page, point)).toBeLessThan(0.001)
    await expect(tile).toBeFocused()

    const guest = await browser.newPage({ viewport: desktop })
    try {
      // one photo without a place, which a visitor gets no line for
      const waiting = await addPhoto()
      await login(guest, tom)
      await setLocale(guest, 'en')
      await guest.goto(`/trips/${tripId}/photos`)
      // a new browser's first load of the dev server can be slow
      await expect(guest.getByTestId(`book-photo-${waiting}`)).toBeVisible({
        timeout: 20_000,
      })
      await expect(guest.getByTestId('not-placed')).toHaveCount(0)
      await expect(guest.getByTestId('add-photos')).toHaveCount(0)
      await expect(guest.getByTestId('photo-file-input')).toHaveCount(0)
      const book = guest.getByTestId('photobook-scroll')
      const files = await dragFiles(guest)
      await book.dispatchEvent('dragenter', { dataTransfer: files })
      await book.dispatchEvent('dragover', { dataTransfer: files })
      await expect(guest.getByTestId('drop-overlay')).toHaveCount(0)
    } finally {
      await guest.close()
    }
  })
})

// T-56-11: the step 47 tests, changed only where step 56 changed the way to a control.
test('T-47-05 the Photobook tab opens on the same map, shows the seed day pages and opens a lightbox; on the phone it is in the More sheet', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(desktop)
  await login(page, aiko)
  await setLocale(page, 'en')
  await page.goto(`/trips/${japan}`)
  await waitForMapLoaded(page)
  await tagMap(page)

  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link', { name: 'Photobook' })
    .click()
  await expect(page).toHaveURL(new RegExp(`/trips/${japan}/photos`))
  await expect(page.getByTestId('photobook')).toBeVisible()
  await expect.poll(() => sameMap(page)).toBe(true)

  // two day pages in date order, then No date
  const day13 = page.getByTestId('book-day-2026-04-13')
  const day18 = page.getByTestId('book-day-2026-04-18')
  await expect(day13).toBeVisible()
  await expect(day18).toBeVisible()
  // Undated photos, the unplaced seed photo included, always have a No date
  // page, whether or not they also wait under Not placed yet.
  const none = page.getByTestId('book-day-none')
  await expect(none).toBeVisible()
  await expect(none.getByTestId(`book-photo-${photo.unplaced}`)).toBeVisible()
  await expect(day13.getByRole('heading', { level: 2 })).toHaveText(
    'Mon 13 Apr',
  )
  await expect(day18.getByRole('heading', { level: 2 })).toHaveText(
    'Sat 18 Apr',
  )
  const order = await page
    .locator('[data-testid^="book-day-"]')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-testid')),
    )
  const at = (id: string) => order.indexOf(id)
  expect(at('book-day-2026-04-13')).toBeGreaterThanOrEqual(0)
  expect(at('book-day-2026-04-13')).toBeLessThan(at('book-day-2026-04-18'))
  expect(at('book-day-2026-04-18')).toBeLessThan(at('book-day-none'))
  expect(order[order.length - 1]).toBe('book-day-none')

  // the place line shows the linked spot's title
  await expect(
    day13.getByTestId('book-place-line').filter({ hasText: 'Shibuya Sky' }),
  ).toBeVisible()
  await expect(day13.getByTestId(`book-photo-${photo.crossing}`)).toBeVisible()
  await expect(day13.getByTestId(`book-photo-${photo.alley}`)).toBeVisible()
  await expect(day18.getByTestId(`book-photo-${photo.kamo}`)).toBeVisible()

  // a click opens the lightbox with time and place
  await page.getByTestId(`book-photo-${photo.crossing}`).click()
  const lightbox = page.getByTestId('photo-lightbox')
  await expect(lightbox).toBeVisible()
  await expect(lightbox.getByTestId('lightbox-time')).toContainText('10:15')
  await expect(lightbox.getByTestId('lightbox-place')).toContainText(
    'Shibuya Sky',
  )
  await expect(lightbox.getByTestId('lightbox-caption')).toContainText(
    'Crossing from above',
  )
  await page.keyboard.press('Escape')
  await expect(lightbox).toHaveCount(0)
  expect(await sameMap(page)).toBe(true)

  // phone: Photobook is in the More sheet and opens as the book
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(`/trips/${japan}`)
  await page
    .getByRole('navigation', { name: 'Trip sections' })
    .getByRole('button', { name: 'More' })
    .click()
  const sheet = page.getByRole('dialog', { name: 'More' })
  const row = sheet.getByTestId('more-photobook')
  await expect(row).toBeVisible()
  await expect(row).toHaveAttribute('href', `/trips/${japan}/photos`)
  await row.click()
  await expect(page).toHaveURL(new RegExp(`/trips/${japan}/photos`))
  await expect(page.getByTestId('photobook')).toBeVisible()
  await expect(page.getByTestId(`book-photo-${photo.crossing}`)).toBeVisible()
  await expect(page.getByTestId('photobook-view-toggle')).toBeVisible()
})

test('T-47-06 the seeded photos are thumbnail markers; a marker highlights its photo, a photo flies the map to its marker, and the board has no markers', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(desktop)
  await login(page, aiko)
  await setLocale(page, 'en')
  await openBook(page)
  await waitForMap(page)

  await openMap(page)
  // the map opens on the trip's spots, not on the empty land between them
  await expect(
    page.locator('[data-testid^="pin-"], [data-testid="cluster"]').first(),
  ).toBeInViewport()

  // Three seeded markers exist. Close photos may fold into a cluster, so
  // zoom onto each one first when its marker is not drawn yet.
  const seeded = [
    { id: photo.crossing, lng: 139.7022, lat: 35.6582 },
    { id: photo.alley, lng: 139.712, lat: 35.6655 },
    { id: photo.kamo, ...kamoPoint },
  ]
  for (const item of seeded) {
    const marker = page.getByTestId(`photo-marker-${item.id}`)
    if ((await marker.count()) === 0) await jumpTo(page, item.lng, item.lat)
    await expect(marker).toBeVisible()
    await expect(marker.locator('img')).toHaveCount(1)
    await expect(marker).toHaveAttribute('aria-label', /^Photo /)
  }
  // the unplaced seed photo has no marker, unless T-47-09 placed it earlier
  const unplaced = (await photoList(page)).photos.find(
    (item) => item.id === photo.unplaced,
  )
  if (unplaced?.lat === null) {
    await expect(
      page.getByTestId(`photo-marker-${photo.unplaced}`),
    ).toHaveCount(0)
  }

  // closing a book photo's viewer flies the map to its marker, from Tokyo
  await jumpTo(page, 139.7022, 35.6582)
  expect(await fromCentre(page, kamoPoint)).toBeGreaterThan(1)
  await page.getByTestId(`book-photo-${photo.kamo}`).click()
  await expect(page.getByTestId('photo-lightbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect.poll(() => fromCentre(page, kamoPoint)).toBeLessThan(0.05)

  // a marker highlights its photo and scrolls the book to it
  await jumpTo(page, 139.7022, 35.6582)
  await page.getByTestId(`photo-marker-${photo.crossing}`).click()
  const tile = page.getByTestId(`book-photo-${photo.crossing}`)
  await expect(tile).toHaveAttribute('data-highlighted', 'true')
  await expect(tile).toBeInViewport()
  await expect(
    page.getByTestId(`photo-marker-${photo.crossing}`),
  ).toHaveAttribute('data-highlighted', 'true')
  await page.keyboard.press('Escape')

  // leaving the tab removes the markers
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link', { name: 'Board' })
    .click()
  await expect(page).toHaveURL(new RegExp(`/trips/${japan}(\\?.*)?(#.*)?$`))
  await expect(page.locator('[data-testid^="photo-marker-"]')).toHaveCount(0)
  await expect(page.getByTestId('photo-cluster')).toHaveCount(0)
})

test("T-47-11 the linked photo is in the spot gallery, and a caption edit by aiko reaches sven's open lightbox without a reload", async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const planner = await browser.newPage({ viewport: desktop })
  const guest = await browser.newPage({ viewport: desktop })
  try {
    await login(planner, aiko)
    await setLocale(planner, 'en')
    // the seeded photo is linked to Shibuya Sky
    const list = await photoList(planner)
    expect(list.photos.find((item) => item.id === photo.crossing)?.spotId).toBe(
      shibuyaSky,
    )
    await planner.goto(`/trips/${japan}`)
    await planner
      .getByTestId('spot-list')
      .getByRole('button', { name: /Shibuya Sky/ })
      .click()
    await expect(
      planner.getByRole('dialog', { name: 'Edit spot' }),
    ).toBeVisible()
    await expect(
      planner.getByRole('button', { name: 'Photo', exact: true }),
    ).not.toHaveCount(0)

    // two contexts on the book
    await login(guest, '100000000000000001')
    await setLocale(guest, 'en')
    await openBook(guest)
    await openBook(planner)
    await guest.getByTestId(`book-photo-${photo.crossing}`).click()
    await expect(guest.getByTestId('photo-lightbox')).toBeVisible()

    const caption = `Crossing ${Date.now()}`
    await planner.getByTestId(`book-photo-${photo.crossing}`).click()
    const box = planner.getByTestId('photo-lightbox')
    await box.getByTestId('caption-edit').click()
    await box.getByTestId('caption-input').fill(caption)
    await box.getByTestId('caption-save').click()
    await expect(
      guest.getByTestId('photo-lightbox').getByTestId('lightbox-caption'),
    ).toContainText(caption, { timeout: 3_000 })

    // restore the seeded caption
    await box.getByTestId('caption-edit').click()
    await box.getByTestId('caption-input').fill('Crossing from above')
    await box.getByTestId('caption-save').click()
    await expect(
      guest.getByTestId('photo-lightbox').getByTestId('lightbox-caption'),
    ).toContainText('Crossing from above', { timeout: 3_000 })
  } finally {
    await planner.close()
    await guest.close()
  }
})

test('T-47-09 aiko places the unplaced photo with a map click and drags a marker; tom cannot add photos, has no placing controls and no draggable markers', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize(desktop)
  await login(page, aiko)
  await setLocale(page, 'en')

  // The seeded unplaced photo may be placed by an earlier run. Then a fresh
  // photo in the shared trip stands in and is deleted at the end.
  const seeded = (await photoList(page)).photos.find(
    (item) => item.id === photo.unplaced,
  )
  const target =
    seeded && seeded.lat === null && seeded.spotId === null
      ? photo.unplaced
      : await uploadSpare(browser)
  try {
    await openBook(page)
    await openMap(page)
    await waitForMapLoaded(page)
    const notPlaced = page.getByTestId('not-placed')
    await expect(notPlaced).toBeVisible()
    await showUnplaced(page)
    await expect(page.getByTestId(`not-placed-${target}`)).toBeVisible()
    await expect(page.getByTestId(`photo-marker-${target}`)).toHaveCount(0)

    await page.getByTestId(`place-on-map-${target}`).click()
    const hint = page.getByTestId('placing-hint')
    await expect(hint).toBeVisible()
    await expect(hint).toContainText('Click where this photo was taken')
    // Escape cancels
    await page.keyboard.press('Escape')
    await expect(hint).toHaveCount(0)
    await expect(page.getByTestId(`not-placed-${target}`)).toBeVisible()

    // placing by a map click, low on the map where no marker sits
    await page.getByTestId(`place-on-map-${target}`).click()
    await expect(hint).toBeVisible()
    const patch = page.waitForRequest(
      (request) =>
        request.method() === 'PATCH' &&
        request.url().includes(`/api/images/${target}`),
      { timeout: 15_000 },
    )
    // a free spot on the map: leftovers of earlier runs sit on the shared map
    const free = await page.evaluate(() => {
      const canvas = document.querySelector('canvas.maplibregl-canvas')!
      const rect = canvas.getBoundingClientRect()
      for (let row = 0; row < 20; row += 1) {
        for (let col = 0; col < 20; col += 1) {
          const x =
            rect.left + rect.width * (0.15 + (0.7 * ((col * 7) % 20)) / 20)
          const y =
            rect.top + rect.height * (0.3 + (0.6 * ((row * 11) % 20)) / 20)
          if (y > window.innerHeight - 20 || y < 140) continue
          if (document.elementFromPoint(x, y) === canvas) return { x, y }
        }
      }
      throw new Error('no free map point')
    })
    await page.mouse.click(free.x, free.y)
    const body = JSON.parse((await patch).postData() ?? '{}') as {
      lat: number
      lng: number
    }
    expect(Number.isFinite(body.lat)).toBe(true)
    expect(Number.isFinite(body.lng)).toBe(true)
    await expect(page.getByTestId(`not-placed-${target}`)).toHaveCount(0)
    await expect(hint).toHaveCount(0)
    const marker = page.getByTestId(`photo-marker-${target}`)
    await expect(marker).toBeVisible()
    await expect(marker).toHaveAttribute('data-draggable', 'true')

    // dragging the marker sends a PATCH with the new point
    const moved = page.waitForRequest(
      (request) =>
        request.method() === 'PATCH' &&
        request.url().includes(`/api/images/${target}`),
      { timeout: 15_000 },
    )
    // the map flies to the placed photo; drag once the marker stands still
    await expect.poll(() => fromCentre(page, body)).toBeLessThan(0.001)
    await waitForMapStill(page)
    const { x, y } = await middle(marker)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 30, y + 20, { steps: 8 })
    await page.mouse.move(x + 60, y + 40, { steps: 8 })
    await page.mouse.up()
    const after = JSON.parse((await moved).postData() ?? '{}') as {
      lat: number
      lng: number
    }
    expect(
      Math.abs(after.lat - body.lat) + Math.abs(after.lng - body.lng),
    ).toBeGreaterThan(0)

    // tom (visitor): no adding, no placing controls, no drag
    const guest = await browser.newPage({ viewport: desktop })
    try {
      await login(guest, tom)
      await setLocale(guest, 'en')
      await openBook(guest)
      await expect(guest.getByTestId('add-photos')).toHaveCount(0)
      await expect(guest.getByTestId('photo-file-input')).toHaveCount(0)
      await openMap(guest)
      await waitForMap(guest)
      await expect(guest.locator('[data-testid^="place-on-map-"]')).toHaveCount(
        0,
      )
      await expect(guest.locator('[data-testid^="pick-spot-"]')).toHaveCount(0)
      const tomMarker = guest.getByTestId(`photo-marker-${target}`)
      if ((await tomMarker.count()) === 0) {
        const placed = (await photoList(guest)).photos.find(
          (item) => item.id === target,
        )
        await jumpTo(guest, placed?.lng ?? 0, placed?.lat ?? 0)
      }
      await expect(tomMarker).toHaveAttribute('data-draggable', 'false')
    } finally {
      await guest.close()
    }
  } finally {
    // the seeded photo goes back to unplaced only through a new seed; a
    // stand-in photo is removed
    if (target !== photo.unplaced) {
      await apiResponse(page, 'DELETE', `/api/images/${target}`)
    }
  }
})

test('T-47-10 with low data on, the book requests no image files, markers show the icon and Load all loads the page', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(desktop)
  await page.addInitScript(() => localStorage.setItem('dataSaver', 'on'))
  const imageRequests: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (/\/images\/[^/]+\/file/.test(url) || url.includes('signature=')) {
      imageRequests.push(url)
    }
  })
  await login(page, aiko)
  await setLocale(page, 'en')
  await page.goto(photosUrl)
  await expect(page.getByTestId('photobook')).toBeVisible()
  const day13 = page.getByTestId('book-day-2026-04-13')
  await expect(day13).toBeVisible()
  await expect(day13.getByTestId('photo-placeholder').first()).toBeVisible()
  await expect(
    day13.getByRole('button', { name: /^Load photo/ }).first(),
  ).toBeVisible()
  await openMap(page)
  // low data asks before it loads the map
  await page.getByRole('button', { name: 'Load map' }).click()
  await waitForMap(page)

  // markers carry the icon, not the thumbnail
  const marker = page.getByTestId(`photo-marker-${photo.crossing}`)
  if ((await marker.count()) === 0) await jumpTo(page, 139.7022, 35.6582)
  await expect(marker).toBeVisible()
  await expect(marker)
    .toHaveAttribute('data-icon', 'true')
    .catch(async () => {
      await expect(marker.locator('[data-icon="true"]')).toHaveCount(1)
    })
  await expect(marker.locator('img')).toHaveCount(0)
  expect(imageRequests).toEqual([])

  // Load all loads the page's photos
  await day13.getByTestId('book-load-all-2026-04-13').click()
  await expect(day13.getByTestId('photo-placeholder')).toHaveCount(0)
  await expect(
    day13.getByTestId(`book-photo-${photo.crossing}`).locator('img'),
  ).toBeVisible()
  expect(imageRequests.length).toBeGreaterThan(0)
  // the other page stays unloaded
  await expect(
    page.getByTestId('book-day-2026-04-18').getByTestId('photo-placeholder'),
  ).not.toHaveCount(0)
})

test('T-47-12 axe finds no serious issues on the book, the upload review and placing mode, in light and dark', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize(desktop)
  await login(page, aiko)
  await setLocale(page, 'en')
  // a photo without a place, so placing mode can start in any run
  const spare = await uploadSpare(browser)
  try {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme })
      await openBook(page)
      await showUnplaced(page)
      await expect(page.getByTestId(`not-placed-${spare}`)).toBeVisible()
      await expectNoSeriousViolations(page, `book ${scheme}`)

      await page
        .getByTestId('photo-file-input')
        .setInputFiles([fixture('gps-shibuya.jpg'), fixture('no-gps.png')])
      await expect(page.getByTestId('upload-review')).toBeVisible()
      await expect(page.getByTestId('upload-item')).toHaveCount(2)
      await expectNoSeriousViolations(page, `upload review ${scheme}`)
      await page.keyboard.press('Escape')
      await page.reload()
      await expect(page.getByTestId('photobook')).toBeVisible()

      await showUnplaced(page)
      await page.getByTestId(`place-on-map-${spare}`).click()
      await expect(page.getByTestId('placing-hint')).toBeVisible()
      await expectNoSeriousViolations(page, `placing mode ${scheme}`)
      await page.keyboard.press('Escape')
    }
  } finally {
    await apiResponse(page, 'DELETE', `/api/images/${spare}`)
  }
})

test(
  'T-55-09 B10 the Map/Book switch covers neither the map buttons nor the attribution on a phone',
  { tag: '@mobile' },
  async ({ page }) => {
    await login(page, aiko)
    type Box = { x: number; y: number; width: number; height: number }
    const overlap = (a: Box, b: Box) =>
      a.x < b.x + b.width &&
      b.x < a.x + a.width &&
      a.y < b.y + b.height &&
      b.y < a.y + a.height
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto(`${photosUrl}?view=map`)
      await waitForMapLoaded(page)
      const toggle = page.getByTestId('photobook-view-toggle')
      await expect(toggle).toBeVisible()
      const box = async (locator: ReturnType<typeof page.locator>) => {
        const found = await locator.boundingBox()
        if (!found) throw new Error('control has no box')
        return found
      }
      const switchBox = await box(toggle)
      const controls = [
        page.getByRole('button', { name: 'Show my location' }),
        page.getByRole('button', { name: 'Zoom in' }),
        page.getByRole('button', { name: 'Zoom out' }),
        page.getByRole('link', { name: 'OpenFreeMap' }),
        page.getByRole('link', { name: /OpenStreetMap/ }),
      ]
      for (const control of controls) {
        expect(
          overlap(switchBox, await box(control)),
          `switch overlaps a map control at ${width} px`,
        ).toBe(false)
      }
      // The location button is the topmost element at its centre and can be clicked.
      const locate = controls[0]!
      const at = await box(locate)
      const topmost = await page.evaluate(
        ({ x, y }) =>
          document
            .elementFromPoint(x, y)
            ?.closest('button')
            ?.getAttribute('aria-label') ?? null,
        { x: at.x + at.width / 2, y: at.y + at.height / 2 },
      )
      expect(topmost).toBe('Show my location')
      await locate.click({ timeout: 3000 })

      // The book view: the switch stays on screen, above the bottom bar.
      await toggle.click()
      await expect(page.getByTestId('photobook')).toBeVisible()
      const bar = await box(
        page.getByRole('navigation', { name: 'Trip sections' }),
      )
      const bookSwitch = await box(page.getByTestId('photobook-view-toggle'))
      expect(overlap(bookSwitch, bar)).toBe(false)
      expect(bookSwitch.x).toBeGreaterThanOrEqual(0)
      expect(bookSwitch.x + bookSwitch.width).toBeLessThanOrEqual(width)
    }
  },
)
