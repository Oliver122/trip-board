import { api } from './api'
import { expect, test, type Page } from './fixtures'
import { freshUser } from './low-data'
import {
  createTrip,
  deleteTrip,
  login,
  mapCentre,
  setLocale,
} from './photobook'

const desktop = { width: 1280, height: 800 }
const phone = { width: 375, height: 812 }
const tokyo = { lat: 35.6582, lng: 139.7022 }
const kyoto = { lat: 35.0116, lng: 135.7681 }

type Shot = {
  width: number
  height: number
  takenAt?: string
  lat?: number
  lng?: number
  caption?: string
}

/**
 * Uploads a drawn JPEG: the fixtures are all 320 × 240, and the book's order
 * needs other shapes.
 */
async function upload(page: Page, tripId: string, shot: Shot) {
  const { width, height, caption, ...fields } = shot
  const data = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement('canvas')
      canvas.width = w!
      canvas.height = h!
      const context = canvas.getContext('2d')!
      context.fillStyle = '#3b7a8c'
      context.fillRect(0, 0, w!, h!)
      context.strokeStyle = '#f2c14e'
      context.lineWidth = 24
      context.strokeRect(0, 0, w!, h!)
      context.fillStyle = '#ffffff'
      context.font = '64px sans-serif'
      context.fillText(`${w} × ${h}`, 40, 100)
      return canvas.toDataURL('image/jpeg').split(',')[1]!
    },
    [width, height],
  )
  const { id } = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/photos`,
    {
      multipart: {
        ...Object.fromEntries(
          Object.entries(fields).map(([key, value]) => [key, String(value)]),
        ),
        file: {
          name: 'p.jpg',
          mimeType: 'image/jpeg',
          buffer: Buffer.from(data, 'base64'),
        },
      },
    },
  )
  if (caption) {
    await api(page, 'PATCH', `/api/images/${id}`, { data: { caption } })
  }
  return id
}

/** One finger across the photo, as real touch events where the browser can build them. */
function swipe(page: Page, dx: number) {
  return page.getByTestId('viewer-photo').evaluate((target, distance) => {
    const from = { clientX: 250, clientY: 300 }
    const to = { clientX: 250 + distance, clientY: 300 }
    const send = (type: string, point: typeof from, down: boolean) => {
      let event: Event
      try {
        const touch = new Touch({ identifier: 1, target, ...point })
        event = new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches: down ? [touch] : [],
          changedTouches: [touch],
        })
      } catch {
        event = new Event(type, { bubbles: true, cancelable: true })
        Object.defineProperties(event, {
          touches: { value: down ? [point] : [] },
          changedTouches: { value: [point] },
        })
      }
      target.dispatchEvent(event)
    }
    send('touchstart', from, true)
    send('touchend', to, false)
  }, dx)
}

const fileOf = (id: string) => new RegExp(`/images/${id}/file`)

test('T-56-07 the viewer runs through the book in page order, Escape returns to the last photo, a swipe moves on and Show on map opens the map', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize(desktop)
  // its own user: the upload limit of the seeded ones is shared
  await login(page, freshUser())
  await setLocale(page, 'en')
  const tripId = await createTrip(page, `Viewer ${Date.now()}`)
  try {
    const day13 = (time: string) => ({
      takenAt: `2026-04-13T${time}:00`,
      ...tokyo,
    })
    const portrait = await upload(page, tripId, {
      width: 600,
      height: 900,
      ...day13('10:00'),
    })
    // The large photo of its block, so it comes before the earlier portrait.
    const lead = await upload(page, tripId, {
      width: 900,
      height: 600,
      caption: 'Large photo',
      ...day13('11:00'),
    })
    const square = await upload(page, tripId, {
      width: 700,
      height: 700,
      ...day13('12:00'),
    })
    const panorama = await upload(page, tripId, {
      width: 1200,
      height: 400,
      takenAt: '2026-04-18T09:00:00',
      ...kyoto,
    })
    const undated = await upload(page, tripId, { width: 600, height: 800 })
    const order = [lead, portrait, square, panorama, undated]

    await page.goto(`/trips/${tripId}/photos`)
    const tiles = page.locator('[data-testid^="book-photo-"]')
    await expect(tiles).toHaveCount(order.length)
    expect(
      await tiles.evaluateAll((nodes) =>
        nodes.map((node) =>
          node.getAttribute('data-testid')!.replace('book-photo-', ''),
        ),
      ),
    ).toEqual(order)

    const viewer = page.getByTestId('photo-lightbox')
    const counter = viewer.getByTestId('viewer-counter')
    const shown = viewer.getByTestId('viewer-photo')
    const next = viewer.getByTestId('viewer-next')
    await page.getByTestId(`book-photo-${lead}`).click()
    await expect(viewer.getByTestId('viewer-previous')).toBeDisabled()
    for (const [index, id] of order.entries()) {
      if (index > 0) await page.keyboard.press('ArrowRight')
      await expect(counter).toHaveText(`${index + 1} / ${order.length}`)
      await expect(shown).toHaveAttribute('src', fileOf(id))
    }
    await expect(next).toBeDisabled()
    await page.keyboard.press('ArrowRight')
    await expect(counter).toHaveText('5 / 5')
    await expect(shown).toHaveAttribute('src', fileOf(undated))

    await page.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
    const last = page.getByTestId(`book-photo-${undated}`)
    await expect(last).toBeFocused()
    await expect(last).toHaveAttribute('data-highlighted', 'true')
    await expect(last).toBeInViewport()

    // Show on map, from a photo with a point
    await page.getByTestId(`book-photo-${panorama}`).click()
    await viewer.getByTestId('viewer-show-on-map').click()
    await expect(viewer).toHaveCount(0)
    await expect(page.getByTestId('photobook-map')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page).toHaveURL(/view=map/)
    const marker = page.getByTestId(`photo-marker-${panorama}`)
    await expect(marker).toHaveAttribute('data-highlighted', 'true')
    await expect(marker).toBeInViewport()
    await expect
      .poll(async () => {
        const centre = await mapCentre(page)
        return Math.hypot(centre.lng - kyoto.lng, centre.lat - kyoto.lat)
      })
      .toBeLessThan(0.05)

    // a swipe on the phone
    await page.setViewportSize(phone)
    await page.goto(`/trips/${tripId}/photos`)
    await page.getByTestId(`book-photo-${lead}`).click()
    await expect(counter).toHaveText('1 / 5')
    await expect(shown).toBeVisible()
    await swipe(page, -30)
    await expect(counter).toHaveText('1 / 5')
    // had the short swipe moved too, this one would end on the third photo
    await swipe(page, -80)
    await expect(counter).toHaveText('2 / 5')
    await expect(shown).toHaveAttribute('src', fileOf(portrait))
  } finally {
    await deleteTrip(page, tripId)
  }
})

test('T-56-09 with low data on, the book, the Not placed yet row and the viewer request only the loaded photo, and the cover photo appears after Load all', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize(desktop)
  await page.addInitScript(() => localStorage.setItem('dataSaver', 'on'))
  const imageRequests: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (/\/images\/[^/]+\/file/.test(url) || url.includes('signature=')) {
      imageRequests.push(url)
    }
  })
  // its own user: the upload limit of the seeded ones is shared
  await login(page, freshUser())
  await setLocale(page, 'en')
  const tripId = await createTrip(page, `Low data viewer ${Date.now()}`)
  try {
    const size = { width: 900, height: 600 }
    const cover = await upload(page, tripId, {
      ...size,
      caption: 'On the cover',
      takenAt: '2026-04-13T10:00:00',
      ...tokyo,
    })
    // *Load all* needs two held photos on a page.
    await upload(page, tripId, {
      ...size,
      takenAt: '2026-04-13T11:00:00',
      ...tokyo,
    })
    const loaded = await upload(page, tripId, {
      ...size,
      takenAt: '2026-04-18T09:00:00',
      ...kyoto,
    })
    const unplaced = await upload(page, tripId, size)

    await page.goto(`/trips/${tripId}/photos`)
    const tile = page.locator(`#book-tile-${loaded}`)
    await expect(tile.getByTestId('photo-placeholder')).toBeVisible()
    await expect(page.getByTestId('book-cover')).toBeVisible()
    await expect(page.getByTestId('cover-photo')).toHaveCount(0)

    await page.getByTestId('not-placed-toggle').click()
    const card = page.getByTestId(`not-placed-${unplaced}`)
    await expect(card.getByTestId('photo-placeholder')).toBeVisible()
    expect(imageRequests).toEqual([])

    await tile.getByRole('button', { name: /^Load photo/ }).click()
    await page.getByTestId(`book-photo-${loaded}`).click()
    const viewer = page.getByTestId('photo-lightbox')
    const counter = viewer.getByTestId('viewer-counter')
    const shown = viewer.getByTestId('viewer-photo')
    const placeholder = viewer.getByTestId('photo-placeholder')
    await expect(counter).toHaveText('3 / 4')
    await expect(shown).toHaveAttribute('src', fileOf(loaded))
    for (const [button, position] of [
      ['viewer-previous', 2],
      ['viewer-next', 3],
      ['viewer-next', 4],
    ] as const) {
      await viewer.getByTestId(button).click()
      await expect(counter).toHaveText(`${position} / 4`)
      if (position === 3) await expect(shown).toBeVisible()
      else {
        await expect(placeholder).toBeVisible()
        await expect(
          placeholder.getByRole('button', { name: 'Load photo' }),
        ).toBeVisible()
        await expect(shown).toHaveCount(0)
      }
    }
    expect(imageRequests.length).toBeGreaterThan(0)
    expect(imageRequests.filter((url) => !url.includes(loaded))).toEqual([])

    await page.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
    await expect(page.getByTestId('cover-photo')).toHaveCount(0)
    await page.getByTestId('book-load-all-2026-04-13').click()
    await expect(page.getByTestId('cover-photo')).toHaveAttribute(
      'src',
      fileOf(cover),
    )
  } finally {
    await deleteTrip(page, tripId)
  }
})
