import { api } from './api'
import { expectNoSeriousViolations } from './a11y'
import { expect, test } from './fixtures'
import { png } from './low-data'
import {
  createTrip,
  deleteTrip,
  login,
  openMap,
  setLocale,
  showUnplaced,
  sven,
} from './photobook'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { waitForMapLoaded } from './map'

const fixtures = fileURLToPath(
  new URL('../apps/web/src/photobook/fixtures', import.meta.url),
)

test('T-56-10 axe finds no serious issues on the book with the map closed and open, the Not placed yet row, the review dialog and the viewer, in light and dark', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
  await setLocale(page, 'en')
  // an own trip: one placed photo with a caption, one without a place
  const tripId = await createTrip(page, `Photobook a11y ${Date.now()}`)
  try {
    const upload = async (name: string) => {
      const body = await api<{ id: string }>(
        page,
        'POST',
        `/api/trips/${tripId}/photos`,
        {
          multipart: {
            file: {
              name,
              mimeType: 'image/png',
              buffer: Buffer.from(png, 'base64'),
            },
          },
        },
      )
      return body.id
    }
    const placed = await upload('placed.png')
    await api(page, 'PATCH', `/api/images/${placed}`, {
      data: { lat: 35.0394, lng: 135.7292, caption: 'Golden pavilion' },
    })
    await upload('waiting.png')

    for (const scheme of ['light', 'dark'] as const) {
      const check = async (state: string) => {
        await page.screenshot({
          path: `test-results/56/w4-a11y-${state}-${scheme}.png`,
        })
        await expectNoSeriousViolations(page, `${state} ${scheme}`)
      }
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto(`/trips/${tripId}/photos`)
      const tile = page.getByTestId(`book-photo-${placed}`)
      await expect(tile).toBeVisible()
      await check('book')

      await openMap(page)
      await waitForMapLoaded(page)
      await check('book-map')
      await page.getByTestId('photobook-map').click()

      await showUnplaced(page)
      await check('not-placed')

      await page.getByTestId('photo-file-input').setInputFiles({
        name: 'no-gps.png',
        mimeType: 'image/png',
        buffer: readFileSync(`${fixtures}/no-gps.png`),
      })
      const review = page.getByTestId('upload-review')
      await expect(page.getByTestId('upload-item')).toHaveCount(1)
      await check('review')
      await page.keyboard.press('Escape')
      await expect(review).toHaveCount(0)

      await tile.click()
      const viewer = page.getByTestId('photo-lightbox')
      await expect(viewer.getByTestId('lightbox-caption')).toBeVisible()
      await check('viewer')
      await viewer.getByTestId('caption-edit').click()
      await expect(viewer.getByTestId('caption-input')).toBeFocused()
      await check('viewer-editing')
    }
  } finally {
    await deleteTrip(page, tripId)
  }
})
