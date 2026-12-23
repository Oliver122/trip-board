import { readFileSync } from 'node:fs'
import { expect, test, type Page } from './fixtures'
import { freshUser, png } from './low-data'
import {
  createTrip,
  deleteTrip,
  fixture,
  jumpTo,
  login,
  openMap,
  photoList,
  setLocale,
  showUnplaced,
} from './photobook'
import { waitForMapLoaded } from './map'

const MiB = 1024 * 1024

// Buffers, because one file below has no path.
const file = (name: string, mimeType: string) => ({
  name,
  mimeType,
  buffer: readFileSync(fixture(name)),
})

const threeFixtures = () => [
  file('gps-shibuya.jpg', 'image/jpeg'),
  file('gps-kyoto.jpg', 'image/jpeg'),
  file('no-gps.png', 'image/png'),
]

/** A `DataTransfer` made in the page, as a drag from the file manager has it. */
function fileTransfer(page: Page) {
  const files = threeFixtures().map(({ name, mimeType, buffer }) => ({
    name,
    mimeType,
    base64: buffer.toString('base64'),
  }))
  return page.evaluateHandle((list) => {
    const data = new DataTransfer()
    for (const item of list) {
      const bytes = Uint8Array.from(atob(item.base64), (c) => c.charCodeAt(0))
      data.items.add(new File([bytes], item.name, { type: item.mimeType }))
    }
    return data
  }, files)
}

/**
 * A new user on the empty photobook of a trip of their own, deleted afterwards.
 * Uploads are limited per user and minute, which parallel specs share.
 */
async function inOwnTrip(page: Page, run: (tripId: string) => Promise<void>) {
  await login(page, freshUser())
  await setLocale(page, 'en')
  const tripId = await createTrip(page, `Photobook upload ${Date.now()}`)
  try {
    await run(tripId)
  } finally {
    await deleteTrip(page, tripId)
  }
}

async function openEmptyBook(page: Page, tripId: string) {
  await page.goto(`/trips/${tripId}/photos`)
  await expect(page.getByTestId('photobook-empty')).toBeVisible()
}

// T-56-11: the step 47 tests, changed only where step 56 changed the way to a control.
test('T-47-08 dropping two photos with GPS and one without shows the review, uploads them, puts two on the map and one in Not placed yet, and skips a file over the limit', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.route('**/api/geocode/reverse**', (route) =>
    route.fulfill({ json: { label: 'Tokyo, Japan', lat: 35.66, lng: 139.7 } }),
  )
  // an own trip, so the counts are exact whatever other specs uploaded
  await inOwnTrip(page, async (tripId) => {
    await openEmptyBook(page, tripId)

    const rows = page.getByTestId('upload-item')
    // a file over the per-file limit is skipped, the others still go up
    await page.getByTestId('photo-file-input').setInputFiles([
      ...threeFixtures(),
      {
        name: 'huge.png',
        mimeType: 'image/png',
        buffer: Buffer.concat([
          Buffer.from(png, 'base64'),
          Buffer.alloc(26 * MiB),
        ]),
      },
    ])
    const review = page.getByTestId('upload-review')
    await expect(review).toBeVisible()
    await expect(rows).toHaveCount(4)
    await expect(page.getByTestId('upload-summary')).toContainText(
      '2 with location · 1 without',
    )
    await expect(rows.filter({ hasText: 'huge.png' })).toHaveAttribute(
      'data-status',
      'skipped',
    )
    await expect(rows.filter({ hasText: 'huge.png' })).toContainText(
      'The image is larger than 25 MB.',
    )
    await expect(rows.and(page.locator('[data-status="ready"]'))).toHaveCount(3)

    await page.getByTestId('upload-start').click()
    await expect(
      page.locator('[data-testid="upload-item"][data-status="done"]'),
    ).toHaveCount(3, { timeout: 60_000 })
    await expect(rows.filter({ hasText: 'huge.png' })).toHaveAttribute(
      'data-status',
      'skipped',
    )
    // the skipped file keeps the dialog open
    await review.getByRole('button', { name: 'Close' }).last().click()
    await expect(review).toHaveCount(0)

    // two photos have a point, one waits in Not placed yet
    const stored = (await photoList(page, tripId)).photos
    expect(stored).toHaveLength(3)
    const placed = stored.filter((item) => item.lat !== null)
    expect(placed).toHaveLength(2)
    const waiting = stored.find((item) => item.lat === null)!
    await showUnplaced(page)
    await expect(page.getByTestId(`not-placed-${waiting.id}`)).toBeVisible()
    await openMap(page)
    await waitForMapLoaded(page)
    for (const item of placed) {
      const marker = page.getByTestId(`photo-marker-${item.id}`)
      if ((await marker.count()) === 0) {
        await jumpTo(page, item.lng ?? 0, item.lat ?? 0)
      }
      await expect(marker).toBeVisible()
    }
    await expect(page.getByTestId(`photo-marker-${waiting.id}`)).toHaveCount(0)
  })
})

test('T-56-06 dragged files show the overlay and dragged text does not; a drop opens the review, the upload goes on with the dialog closed, and a toast counts the photos', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await inOwnTrip(page, async (tripId) => {
    // every upload waits here until the test lets it through
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/api/trips/*/photos', async (route) => {
      if (route.request().method() === 'POST') await held
      await route.fallback()
    })
    await openEmptyBook(page, tripId)
    const book = page.getByTestId('photobook-scroll')
    const overlay = page.getByTestId('drop-overlay')

    const text = await page.evaluateHandle(() => {
      const data = new DataTransfer()
      data.setData('text/plain', 'just some words')
      return data
    })
    await book.dispatchEvent('dragenter', { dataTransfer: text })
    await book.dispatchEvent('dragover', { dataTransfer: text })
    await expect(overlay).toHaveCount(0)

    const files = await fileTransfer(page)
    await book.dispatchEvent('dragenter', { dataTransfer: files })
    await book.dispatchEvent('dragover', { dataTransfer: files })
    await expect(overlay).toHaveText('Drop photos to add them')
    await book.dispatchEvent('drop', { dataTransfer: files })
    await expect(overlay).toHaveCount(0)

    const review = page.getByTestId('upload-review')
    await expect(review).toBeVisible()
    await expect(page.getByTestId('upload-summary')).toContainText(
      '2 with location · 1 without',
    )
    await expect(page.getByTestId('upload-item')).toHaveCount(3)

    await page.getByTestId('upload-start').click()
    await expect(page.getByTestId('upload-progress')).toBeVisible()
    await review.getByRole('button', { name: 'Close' }).last().click()
    await expect(review).toHaveCount(0)
    const add = page.getByTestId('add-photos')
    await expect(add).toHaveText(/Uploading \d of 3/)
    await add.click()
    await expect(review).toBeVisible()
    await review.getByRole('button', { name: 'Close' }).last().click()
    await expect(review).toHaveCount(0)

    release()
    await expect(page.getByText('3 photos added')).toBeVisible({
      timeout: 60_000,
    })
    await expect(review).toHaveCount(0)
    await expect(add).toHaveText('Add photos')
    const stored = (await photoList(page, tripId)).photos
    expect(stored).toHaveLength(3)
    for (const item of stored) {
      await expect(page.getByTestId(`book-photo-${item.id}`)).toBeVisible()
    }
  })
})

test('T-56-06 with one upload answered 500 the dialog is open at the end and lists that file as failed', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await inOwnTrip(page, async (tripId) => {
    let posts = 0
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/api/trips/*/photos', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      const number = ++posts
      await held
      if (number === 2) {
        return route.fulfill({ status: 500, json: { error: 'internal' } })
      }
      return route.fallback()
    })
    await openEmptyBook(page, tripId)
    await page.getByTestId('photo-file-input').setInputFiles(threeFixtures())
    await page.getByTestId('upload-start').click()
    // closed during the run, so it has to open by itself
    const review = page.getByTestId('upload-review')
    await review.getByRole('button', { name: 'Close' }).last().click()
    await expect(review).toHaveCount(0)
    release()

    await expect(review).toBeVisible({ timeout: 60_000 })
    const rows = page.getByTestId('upload-item')
    await expect(rows).toHaveCount(3)
    const failed = rows.filter({ hasText: 'gps-kyoto.jpg' })
    await expect(failed).toHaveAttribute('data-status', 'failed')
    await expect(failed).toContainText('Could not upload the image.')
    await expect(rows.and(page.locator('[data-status="done"]'))).toHaveCount(2)
    await expect(page.getByText(/photos? added/)).toHaveCount(0)
    expect((await photoList(page, tripId)).photos).toHaveLength(2)
  })
})

test('T-56-06 with uploads paused the button is disabled, the text is shown and a drop does nothing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await inOwnTrip(page, async (tripId) => {
    await page.route('**/api/trips/*/photos', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      const response = await route.fetch()
      const body = (await response.json()) as object
      return route.fulfill({
        response,
        json: { ...body, uploadsEnabled: false },
      })
    })
    await openEmptyBook(page, tripId)

    await expect(page.getByTestId('add-photos')).toBeDisabled()
    await expect(page.getByTestId('uploads-paused')).toHaveText(
      'Uploads are paused',
    )
    const files = await fileTransfer(page)
    const book = page.getByTestId('photobook-scroll')
    await book.dispatchEvent('dragover', { dataTransfer: files })
    await expect(page.getByTestId('drop-overlay')).toHaveCount(0)
    await book.dispatchEvent('drop', { dataTransfer: files })
    await expect(page.getByTestId('upload-review')).toHaveCount(0)
  })
})
