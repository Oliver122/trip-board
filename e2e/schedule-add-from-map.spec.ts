import { expect, hardenNavigation, test, type Page } from './fixtures'
import { api, apiResponse, testLogin } from './api'
import { waitForMapLoaded, waitForMapStill } from './map'

const aiko = '100000000000000002'
const sven = '100000000000000001'
const day14 = '2026-04-14'

type Plan = {
  entries: {
    id: string
    spots: { id: string; spotId: string; visitDate: string | null }[]
  }[]
}

// Every test builds its own trip, so the seeded schedule stays untouched.
// Layout (lat, lng): C and D are dated on 14 Apr and frame the map; the
// normal pins A, B, E lie between them.
const places = {
  C: [35.6, 139.6],
  D: [35.8, 139.8],
  A: [35.65, 139.65],
  B: [35.75, 139.75],
  E: [35.62, 139.78],
} as const

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await testLogin(page, aiko)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
})

test('T-64-02 the popup adds one visit under Any day, then one on the focused day, without moving the camera', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const trip = await createTrip(page)
  const spots = await createSpots(page, trip, ['A', 'B', 'C', 'D'])
  const tokyo = await createBucket(page, trip)
  await addVisit(page, tokyo, spots.C, day14)
  await addVisit(page, tokyo, spots.D, day14)
  await page.goto(`/trips/${trip}/schedule`)
  await waitForMapLoaded(page)
  await page.getByTestId(`entry-${tokyo}`).click()
  await waitForMapStill(page)
  const before = await camera(page)

  await page.getByTestId(`pin-${spots.A}`).click()
  const popup = page.getByTestId('plan-add-popup')
  await expect(popup).toBeVisible()
  await expect(popup).toContainText('A spot')
  const add = popup.getByRole('button', { name: 'Add to Tokyo' })
  await expect(add).toBeVisible()
  await add.dblclick()
  await expect(popup).toHaveCount(0)
  await expect(page.getByTestId('plan-live')).toHaveText(
    'Added A spot to Tokyo',
  )
  await expect(
    page.getByTestId(`day-group-${tokyo}-any`).getByText('A spot'),
  ).toHaveCount(1)
  await expect.poll(() => visitsOf(page, trip, tokyo, spots.A)).toEqual([null])
  await expect(page.getByTestId(`pin-${spots.A}`)).toBeFocused()
  await page.waitForTimeout(500)
  expect(await camera(page)).toEqual(before)

  // a focused day of the bucket: the next spot lands on it
  await page.getByTestId(`day-card-${day14}`).click()
  await waitForMapStill(page)
  const focused = await camera(page)
  await page.getByTestId(`pin-${spots.B}`).click()
  await expect(popup).toBeVisible()
  await popup.getByRole('button', { name: 'Add to Tokyo, Tue 14 Apr' }).click()
  await expect(popup).toHaveCount(0)
  await expect.poll(() => visitsOf(page, trip, tokyo, spots.B)).toEqual([day14])
  const link = (await visitLinks(page, trip, tokyo, spots.B))[0]!
  const numbered = page.getByTestId(`plan-pin-${link}`)
  await expect(numbered).toBeVisible()
  await expect(numbered).toBeFocused()
  await expect(page.getByTestId('plan-live')).toHaveText(
    'Added B spot to Tokyo, Tue 14 Apr',
  )
  await page.waitForTimeout(500)
  expect(await camera(page)).toEqual(focused)

  await page.reload()
  await expect(page.getByTestId(`visit-${link}`)).toBeVisible()
  expect(await visitsOf(page, trip, tokyo, spots.A)).toEqual([null])
  expect(await visitsOf(page, trip, tokyo, spots.B)).toEqual([day14])
})

test('T-64-03 an undated visit says Already in, then offers Move to; no entry and no plan show hints', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const trip = await createTrip(page)
  const spots = await createSpots(page, trip, ['A', 'C', 'D', 'E'])
  const tokyo = await createBucket(page, trip)
  await addVisit(page, tokyo, spots.A, null)
  await addVisit(page, tokyo, spots.C, day14)
  await addVisit(page, tokyo, spots.D, day14)
  await page.goto(`/trips/${trip}/schedule`)
  await waitForMapLoaded(page)

  // no open entry
  await page.getByTestId(`pin-${spots.E}`).click()
  const popup = page.getByTestId('plan-add-popup')
  await expect(popup).toContainText(
    'Open an entry in the list to add this spot.',
  )
  await expect(popup.getByTestId('plan-add-button')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(popup).toHaveCount(0)

  await page.getByTestId(`entry-${tokyo}`).click()
  await waitForMapStill(page)
  await page.getByTestId(`pin-${spots.A}`).click()
  await expect(popup).toContainText('Already in Tokyo')
  await expect(popup.getByTestId('plan-add-button')).toHaveCount(0)

  // the target follows the focused day while the popup is open
  await page.getByTestId(`day-card-${day14}`).click()
  const move = popup.getByRole('button', { name: 'Move to Tue 14 Apr' })
  await expect(move).toBeVisible()
  await move.click()
  await expect(popup).toHaveCount(0)
  await expect.poll(() => visitsOf(page, trip, tokyo, spots.A)).toEqual([day14])
  await expect(page.getByTestId('plan-live')).toHaveText(
    'Moved A spot to Tue 14 Apr',
  )

  // a trip with an empty plan
  const empty = await createTrip(page)
  const emptySpots = await createSpots(page, empty, ['A'])
  await page.goto(`/trips/${empty}/schedule`)
  await waitForMapLoaded(page)
  await page.getByTestId(`pin-${emptySpots.A}`).click()
  await expect(popup).toContainText('Create a bucket or single first.')
  await expect(popup.getByTestId('plan-add-button')).toHaveCount(0)
})

test('T-64-04 Enter opens the popup, Escape returns focus and keeps the day, the map closes it, visitors and placing get none', async ({
  page,
  browser,
  browserName,
}) => {
  test.setTimeout(90_000)
  const trip = await createTrip(page)
  const spots = await createSpots(page, trip, ['A', 'C', 'D'])
  const tokyo = await createBucket(page, trip)
  await addVisit(page, tokyo, spots.C, day14)
  await addVisit(page, tokyo, spots.D, day14)
  await page.goto(`/trips/${trip}/schedule`)
  await waitForMapLoaded(page)
  await page.getByTestId(`entry-${tokyo}`).click()
  await page.getByTestId(`day-card-${day14}`).click()
  await waitForMapStill(page)
  const card = page.getByTestId(`day-card-${day14}`)
  await expect(card).toHaveAttribute('aria-pressed', 'true')

  const pin = page.getByTestId(`pin-${spots.A}`)
  const popup = page.getByTestId('plan-add-popup')
  await pin.focus()
  await page.keyboard.press('Enter')
  await expect(popup).toBeVisible()
  await expect(popup.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(popup).toHaveCount(0)
  await expect(pin).toBeFocused()
  await expect(card).toHaveAttribute('aria-pressed', 'true')

  // the close button, then a click on the empty map
  await pin.click()
  await popup.getByRole('button', { name: 'Close' }).click()
  await expect(popup).toHaveCount(0)
  await expect(pin).toBeFocused()
  await pin.click()
  await expect(popup).toBeVisible()
  const canvas = (await page.locator('.maplibregl-canvas').boundingBox())!
  await page.mouse.click(canvas.x + canvas.width - 80, canvas.y + 90)
  await expect(popup).toHaveCount(0)

  // a new spot is being placed: a pin opens nothing
  await page.getByTestId(`add-spot-${tokyo}`).click()
  await page.getByTestId('create-spot').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await pin.click()
  await expect(popup).toHaveCount(0)
  await page.keyboard.press('Escape')

  // a visitor
  const invite = await api<{ code: string }>(
    page,
    'POST',
    `/api/trips/${trip}/invites`,
    { data: { role: 'visitor' } },
  )
  const context = await browser.newContext()
  try {
    const guest = await context.newPage()
    hardenNavigation(guest, browserName)
    await guest.setViewportSize({ width: 1280, height: 800 })
    await guest.goto('/login')
    await testLogin(guest, sven)
    await api(guest, 'POST', `/api/join/${encodeURIComponent(invite.code)}`)
    await guest.goto(`/trips/${trip}/schedule`)
    await waitForMapLoaded(guest)
    await guest.getByTestId(`pin-${spots.A}`).click()
    await guest.waitForTimeout(500)
    await expect(guest.getByTestId('plan-add-popup')).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('T-64-05 a failing POST keeps the popup open and the list unchanged; a deleted spot closes it', async ({
  page,
  browser,
  browserName,
}) => {
  test.setTimeout(90_000)
  const trip = await createTrip(page)
  const spots = await createSpots(page, trip, ['A', 'B', 'C', 'D'])
  const tokyo = await createBucket(page, trip)
  await addVisit(page, tokyo, spots.C, day14)
  await addVisit(page, tokyo, spots.D, day14)
  await page.goto(`/trips/${trip}/schedule`)
  await waitForMapLoaded(page)
  await page.getByTestId(`entry-${tokyo}`).click()
  await waitForMapStill(page)

  const failing = async (route: import('@playwright/test').Route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"error":"server"}',
      })
    } else await route.continue()
  }
  await page.route('**/api/plan/*/spots', failing)
  await page.getByTestId(`pin-${spots.A}`).click()
  const popup = page.getByTestId('plan-add-popup')
  const add = popup.getByRole('button', { name: 'Add to Tokyo' })
  await add.click()
  await expect(page.getByTestId('toast')).toBeVisible()
  await expect(popup).toBeVisible()
  await expect(add).toBeEnabled()
  await expect(
    page.getByTestId(`day-group-${tokyo}-any`).getByText('A spot'),
  ).toHaveCount(0)
  expect(await visitsOf(page, trip, tokyo, spots.A)).toEqual([])

  await page.unroute('**/api/plan/*/spots', failing)
  await add.click()
  await expect(popup).toHaveCount(0)
  await expect.poll(() => visitsOf(page, trip, tokyo, spots.A)).toEqual([null])

  // another session deletes the spot of an open popup
  await page.getByTestId(`pin-${spots.B}`).click()
  await expect(popup).toBeVisible()
  const invite = await api<{ code: string }>(
    page,
    'POST',
    `/api/trips/${trip}/invites`,
    { data: { role: 'planner' } },
  )
  const context = await browser.newContext()
  try {
    const guest = await context.newPage()
    hardenNavigation(guest, browserName)
    await guest.goto('/login')
    await testLogin(guest, sven)
    await api(guest, 'POST', `/api/join/${encodeURIComponent(invite.code)}`)
    const response = await apiResponse(guest, 'DELETE', `/api/spots/${spots.B}`)
    expect(response.ok()).toBe(true)
  } finally {
    await context.close()
  }
  await expect(popup).toHaveCount(0, { timeout: 30_000 })
})

async function createTrip(page: Page) {
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name: `Add from map ${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  return trip.id
}

async function createBucket(page: Page, tripId: string) {
  const entry = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/plan`,
    {
      data: {
        type: 'bucket',
        title: 'Tokyo',
        startDate: '2026-04-12',
        endDate: '2026-04-16',
      },
    },
  )
  return entry.id
}

async function createSpots<K extends keyof typeof places>(
  page: Page,
  tripId: string,
  keys: K[],
) {
  const ids = {} as Record<K, string>
  for (const key of keys) {
    const [lat, lng] = places[key]
    const spot = await api<{ id: string }>(
      page,
      'POST',
      `/api/trips/${tripId}/spots`,
      {
        data: {
          title: `${key} spot`,
          lat,
          lng,
          baseCategory: 'maybe',
          address: 'Tokyo',
        },
      },
    )
    ids[key] = spot.id
  }
  return ids
}

async function addVisit(
  page: Page,
  entryId: string,
  spotId: string,
  visitDate: string | null,
) {
  await api(page, 'POST', `/api/plan/${entryId}/spots`, {
    data: { spotId, ...(visitDate ? { visitDate } : {}) },
  })
}

async function visitLinks(
  page: Page,
  tripId: string,
  entryId: string,
  spotId: string,
) {
  const plan = await api<Plan>(page, 'GET', `/api/trips/${tripId}/plan`)
  return plan.entries
    .filter((entry) => entry.id === entryId)
    .flatMap((entry) => entry.spots)
    .filter((link) => link.spotId === spotId)
    .map((link) => link.id)
}

async function visitsOf(
  page: Page,
  tripId: string,
  entryId: string,
  spotId: string,
) {
  const plan = await api<Plan>(page, 'GET', `/api/trips/${tripId}/plan`)
  return plan.entries
    .filter((entry) => entry.id === entryId)
    .flatMap((entry) => entry.spots)
    .filter((link) => link.spotId === spotId)
    .map((link) => link.visitDate)
}

function camera(page: Page) {
  return page.evaluate(() => {
    const map = (
      window as unknown as {
        __tripboardMap?: {
          getCenter: () => { lng: number; lat: number }
          getZoom: () => number
        }
      }
    ).__tripboardMap
    const center = map?.getCenter()
    return {
      lng: center?.lng ?? 0,
      lat: center?.lat ?? 0,
      zoom: map?.getZoom() ?? 0,
    }
  })
}
