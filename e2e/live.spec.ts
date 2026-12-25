import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { api, apiResponse, testLogin } from './api'
import { waitForMapLoaded } from './map'

const sven = '100000000000000001'
const aiko = '100000000000000002'

test('T-19-08 a second member sees a new spot without moving the map', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const { owner, guest, tripId, close } = await pair(browser, page)
  await owner.goto(`/trips/${tripId}`)
  await waitForMapLoaded(owner)
  await owner.evaluate(() => {
    const map = (
      window as unknown as {
        __tripboardMap?: { jumpTo: (options: object) => void }
      }
    ).__tripboardMap
    map?.jumpTo({ center: [139.75, 35.68], zoom: 11 })
  })
  await expect
    .poll(async () => owner.evaluate(() => location.hash))
    .toMatch(/^#\d/)
  const hash = await owner.evaluate(() => location.hash)
  const view = await mapView(owner)
  const title = `Live Pin ${Date.now()}`
  const spotId = await createSpot(guest, tripId, title, 35.68, 139.76)
  await expect(owner.getByTestId(`card-${spotId}`)).toBeVisible({
    timeout: 2_000,
  })
  await expect(owner.getByTestId(`pin-${spotId}`)).toBeVisible()
  expect(await owner.evaluate(() => location.hash)).toBe(hash)
  const after = await mapView(owner)
  expect(after.zoom).toBeCloseTo(view.zoom, 1)
  expect(after.lat).toBeCloseTo(view.lat, 2)
  expect(after.lng).toBeCloseTo(view.lng, 2)
  await close()
})

test('T-19-09 a reorder on one schedule shows up on the other', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const { owner, guest, tripId, close } = await pair(browser, page)
  const firstTitle = `Alpha ${Date.now()}`
  const secondTitle = `Beta ${Date.now()}`
  const first = await createSpot(owner, tripId, firstTitle, 35.65, 139.7)
  const second = await createSpot(owner, tripId, secondTitle, 35.66, 139.71)
  const entryId = await createBucket(
    owner,
    tripId,
    'Tokyo',
    '2026-04-12',
    '2026-04-16',
  )
  const firstLink = await addVisit(owner, entryId, first, '2026-04-13')
  await addVisit(owner, entryId, second, '2026-04-13')
  await owner.goto(`/trips/${tripId}/schedule`)
  await guest.goto(`/trips/${tripId}/schedule`)
  await expect.poll(() => visitTitles(owner)).toEqual([firstTitle, secondTitle])
  await expect.poll(() => visitTitles(guest)).toEqual([firstTitle, secondTitle])
  await guest.getByTestId(`row-menu-${firstLink}`).click()
  await guest.getByRole('menuitem', { name: 'Move down' }).click()
  await expect.poll(() => visitTitles(owner)).toEqual([secondTitle, firstTitle])
  await close()
})

test('T-19-10 saving over someone else opens a conflict and use mine wins', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const { owner, guest, tripId, close } = await pair(browser, page)
  const spotId = await createSpot(owner, tripId, 'Shared spot', 35.68, 139.76)
  await owner.goto(`/trips/${tripId}`)
  await guest.goto(`/trips/${tripId}`)
  await owner.getByTestId(`card-${spotId}`).click()
  await titleField(owner).fill('Sven title')
  await api(guest, 'PATCH', `/api/spots/${spotId}`, {
    data: { title: 'Aiko title' },
  })
  await expect(owner.getByTestId('live-banner')).toContainText('Aiko')
  await owner.getByRole('button', { name: 'Save' }).click()
  await expect(owner.getByTestId('conflict-dialog')).toContainText('Aiko')
  await expect(owner.getByTestId('conflict-dialog')).toContainText('Sven title')
  await expect(owner.getByTestId('conflict-dialog')).toContainText('Aiko title')
  await owner.getByTestId('conflict-mine').click()
  await expect(owner.getByTestId('conflict-dialog')).toHaveCount(0)
  await expect(owner.getByTestId(`card-${spotId}`)).toContainText('Sven title')
  await close()
})

test('T-75-06 saving trip settings over a rename opens the conflict dialog and use theirs shows the new name', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const { owner, guest, tripId, close } = await pair(browser, page)
  const newName = `Renamed ${Date.now()}`
  await owner.goto(`/trips/${tripId}/settings`)
  await guest.goto(`/trips/${tripId}/settings`)
  const name = (of: Page) =>
    of.getByRole('textbox', { name: 'Name', exact: true })
  await owner.getByLabel('Start date').fill('2026-04-01')
  await name(guest).fill(newName)
  await guest.getByRole('button', { name: 'Save', exact: true }).click()

  // the live update has arrived: the heading is new, the form is not
  await expect(owner.getByRole('heading', { name: newName })).toBeVisible()
  await expect(name(owner)).not.toHaveValue(newName)
  await expect(owner.getByLabel('Start date')).toHaveValue('2026-04-01')
  await owner.getByRole('button', { name: 'Save', exact: true }).click()

  const conflict = owner.getByTestId('conflict-dialog')
  await expect(conflict).toContainText('Aiko')
  await expect(conflict).toContainText(newName)
  await expectNoSeriousViolations(owner)
  await owner.getByTestId('conflict-theirs').click()
  await expect(conflict).toHaveCount(0)
  await expect(name(owner)).toHaveValue(newName)
  await expect(owner.getByLabel('Start date')).toHaveValue('')
  await close()
})

test('T-19-11 deleting an open spot closes it with a toast', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const { owner, guest, tripId, close } = await pair(browser, page)
  const spotId = await createSpot(owner, tripId, 'Doomed spot', 35.68, 139.76)
  await owner.goto(`/trips/${tripId}`)
  await owner.getByTestId(`card-${spotId}`).click()
  await expect(owner.getByRole('dialog', { name: 'Edit spot' })).toBeVisible()
  const removed = (
    await apiResponse(guest, 'DELETE', `/api/spots/${spotId}`)
  ).status()
  expect(removed).toBe(204)
  await expect(owner.getByRole('dialog', { name: 'Edit spot' })).toHaveCount(0)
  await expect(owner.getByTestId('toast')).toHaveText('Deleted by Aiko')
  await close()
})

test('T-19-12 a blocked event stream still picks up changes by polling', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const { owner, guest, tripId, close } = await pair(browser, page)
  let failures = 0
  await owner.route(`**/api/trips/${tripId}/events*`, async (route) => {
    failures += 1
    await route.abort()
  })
  await owner.goto(`/trips/${tripId}`)
  await expect(owner.getByText('No spots yet')).toBeVisible()
  await expect
    .poll(() => failures, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(3)
  const title = `Polled ${Date.now()}`
  const spotId = await createSpot(guest, tripId, title, 35.68, 139.76)
  await expect(owner.getByTestId(`card-${spotId}`)).toBeVisible({
    timeout: 20_000,
  })
  await close()
})

test('T-71-03 after an outage the missed spot and comment appear and updates are live again', async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000)
  const { owner, guest, tripId, close } = await pair(browser, page)
  const openId = await createSpot(owner, tripId, 'Open spot', 35.68, 139.76)
  const events = `**/api/trips/${tripId}/events*`
  let failures = 0
  await owner.route(events, async (route) => {
    failures += 1
    await route.abort()
  })
  let planReads = 0
  owner.on('request', (request) => {
    if (request.url().endsWith(`/api/trips/${tripId}/plan`)) planReads += 1
  })
  await owner.goto(`/trips/${tripId}`)
  await owner.getByTestId(`card-${openId}`).click()
  await expect(owner.getByTestId('discussion-empty')).toBeVisible()
  await expect
    .poll(() => failures, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(3)

  const missedId = await createSpot(guest, tripId, 'Missed', 35.66, 139.7)
  await api(guest, 'POST', `/api/spots/${openId}/comments`, {
    data: { body: 'Written during the outage' },
  })
  const reopened = owner.waitForResponse(
    (response) => response.url().endsWith('/events') && response.ok(),
    { timeout: 40_000 },
  )
  await owner.unroute(events)
  await reopened
  await expect(owner.getByTestId(`card-${missedId}`)).toBeVisible()
  await expect(owner.getByTestId('discussion')).toContainText(
    'Written during the outage',
  )

  // A poll reads the plan every 15 s; with the stream open none follows.
  await owner.waitForTimeout(1_000)
  const readsBefore = planReads
  await owner.waitForTimeout(16_000)
  expect(planReads).toBe(readsBefore)
  const nextId = await createSpot(guest, tripId, 'Live again', 35.67, 139.72)
  await expect(owner.getByTestId(`card-${nextId}`)).toBeVisible({
    timeout: 3_000,
  })
  await close()
})

test('T-71-04 an outage shows one error message and keeps an open draft', async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000)
  const { owner, tripId, close } = await pair(browser, page)
  const spotId = await createSpot(owner, tripId, 'Shared spot', 35.68, 139.76)
  let failures = 0
  await owner.route(`**/api/trips/${tripId}/events*`, async (route) => {
    failures += 1
    await route.abort()
  })
  await owner.goto(`/trips/${tripId}`)
  await owner.getByTestId(`card-${spotId}`).click()
  await titleField(owner).fill('My draft')
  await expect
    .poll(() => failures, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(3)
  await owner.evaluate(() => {
    const seen = window as unknown as { toasts: number }
    seen.toasts = 0
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && node.matches('[data-testid="toast"]'))
            seen.toasts += 1
        }
      }
    }).observe(document.body, { childList: true, subtree: true })
  })

  let failedPolls = 0
  await owner.route('**/api/**', async (route) => {
    if (route.request().url().endsWith(`/api/trips/${tripId}/plan`)) {
      failedPolls += 1
    }
    await route.abort()
  })
  await expect(owner.getByTestId('toast')).toHaveText('Could not load spots.', {
    timeout: 20_000,
  })
  await expect.poll(() => failedPolls, { timeout: 40_000 }).toBe(3)
  await owner.waitForTimeout(1_000)
  expect(
    await owner.evaluate(
      () => (window as unknown as { toasts: number }).toasts,
    ),
  ).toBe(1)
  await expect(titleField(owner)).toHaveValue('My draft')
  await close()
})

async function pair(
  browser: {
    newContext: () => Promise<{
      newPage: () => Promise<Page>
      close: () => Promise<void>
    }>
  },
  page: Page,
) {
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
  await setLocale(page, 'en')
  const tripId = await createTrip(page, `Live ${Date.now()}`)
  const context = await browser.newContext()
  const guest = await context.newPage()
  await guest.setViewportSize({ width: 1280, height: 800 })
  await login(guest, aiko)
  await setLocale(guest, 'en')
  await share(page, guest, tripId)
  return {
    owner: page,
    guest,
    tripId,
    close: () => context.close(),
  }
}

async function share(owner: Page, guest: Page, tripId: string) {
  const body = await api<{ code: string }>(
    owner,
    'POST',
    `/api/trips/${tripId}/invites`,
    { data: { role: 'planner' } },
  )
  await api(guest, 'POST', `/api/join/${encodeURIComponent(body.code)}`)
}

function titleField(page: Page) {
  return page.getByRole('textbox', { name: 'Title', exact: true })
}

function visitTitles(page: Page) {
  return page.locator('[data-testid^="visit-title-"]').allTextContents()
}

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
}

async function setLocale(page: Page, locale: 'en' | 'de') {
  await api(page, 'PATCH', '/api/me', { data: { locale } })
}

async function createTrip(page: Page, name: string) {
  const body = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name,
      timezone: 'Asia/Tokyo',
      region: {
        bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 },
      },
    },
  })
  return body.id
}

async function createSpot(
  page: Page,
  tripId: string,
  title: string,
  lat: number,
  lng: number,
) {
  const body = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/spots`,
    { data: { title, lat, lng, baseCategory: 'maybe', address: 'Tokyo' } },
  )
  return body.id
}

async function createBucket(
  page: Page,
  tripId: string,
  title: string,
  startDate: string,
  endDate: string,
) {
  const body = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/plan`,
    { data: { type: 'bucket', title, startDate, endDate } },
  )
  return body.id
}

async function addVisit(
  page: Page,
  entryId: string,
  spotId: string,
  visitDate: string,
) {
  const body = await api<{ id: string }>(
    page,
    'POST',
    `/api/plan/${entryId}/spots`,
    { data: { spotId, visitDate } },
  )
  return body.id
}

async function mapView(page: Page) {
  return page.evaluate(() => {
    const map = (
      window as unknown as {
        __tripboardMap?: {
          getCenter: () => { lng: number; lat: number }
          getZoom: () => number
        }
      }
    ).__tripboardMap
    if (!map) return { lng: 0, lat: 0, zoom: 0 }
    const center = map.getCenter()
    return { lng: center.lng, lat: center.lat, zoom: map.getZoom() }
  })
}
