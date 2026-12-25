import { expectNoSeriousViolations } from './a11y'
import { api, apiResponse, testLogin } from './api'
import { expect, test, type Page } from './fixtures'
import { waitForMapLoaded } from './map'

const sven = '100000000000000001'
const aiko = '100000000000000002'
const emptyText = 'No spots yet'

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
})

test('T-72-01 sorted and filtered boards follow added, renamed and deleted spots', async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000)
  const tripId = await createTrip(page)
  const { kinds } = await api<{ kinds: { id: string; preset: string }[] }>(
    page,
    'GET',
    `/api/trips/${tripId}/kinds`,
  )
  const kindId = (preset: string) =>
    kinds.find((kind) => kind.preset === preset)!.id
  // A degree apart, so no two pins share a cluster.
  const banana = await createSpot(page, tripId, 'Banana', 136, [
    kindId('maybe'),
  ])
  const daikon = await createSpot(page, tripId, 'Daikon', 137, [kindId('food')])

  const context = await browser.newContext()
  const guest = await context.newPage()
  await guest.setViewportSize({ width: 1280, height: 800 })
  await login(guest, aiko)
  const invite = await api<{ code: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/invites`,
    { data: { role: 'planner' } },
  )
  await api(guest, 'POST', `/api/join/${encodeURIComponent(invite.code)}`)

  await page.goto(`/trips/${tripId}?sort=az`)
  await guest.goto(`/trips/${tripId}?cat=${kindId('food')}`)
  await waitForMapLoaded(page)
  await waitForMapLoaded(guest)
  await expect.poll(() => cards(page)).toEqual([banana, daikon])
  await expect.poll(() => cards(guest)).toEqual([daikon])
  await expect(page.getByTestId(`pin-${banana}`)).toBeVisible()
  const hash = await page.evaluate(() => location.hash)

  // Only pins inside the visible map are drawn, and the guest's map is fitted
  // closely around Daikon, so Cherry has to be near it to be in both views.
  const added = await createSpot(guest, tripId, 'Cherry', 136.94, [
    kindId('food'),
  ])
  await expect.poll(() => cards(page)).toEqual([banana, added, daikon])
  await expect.poll(() => cards(guest)).toEqual([added, daikon])
  await expect(page.getByTestId(`pin-${added}`)).toBeVisible()
  await expect(guest.getByTestId(`pin-${added}`)).toBeVisible()
  await expect(guest.getByTestId('spot-count')).toHaveText('2 of 3 spots')

  await api(guest, 'PATCH', `/api/spots/${added}`, {
    data: { title: 'Zucchini' },
  })
  await expect.poll(() => cards(page)).toEqual([banana, daikon, added])
  await expect.poll(() => cards(guest)).toEqual([daikon, added])
  await expect(page.getByTestId(`card-${added}`)).toContainText('Zucchini')

  const removed = await apiResponse(guest, 'DELETE', `/api/spots/${banana}`)
  expect(removed.status()).toBe(204)
  await expect.poll(() => cards(page)).toEqual([daikon, added])
  await expect(page.getByTestId(`pin-${banana}`)).toHaveCount(0)
  await expect(guest.getByTestId('spot-count')).toHaveText('2 of 2 spots')
  expect(await page.evaluate(() => location.hash)).toBe(hash)

  // The tab gets no live event for its own save and must refetch by itself.
  await guest.getByTestId(`card-${daikon}`).click()
  const picker = guest.getByTestId('kind-picker')
  await picker.getByRole('button', { name: 'Maybe' }).click()
  await picker.getByRole('button', { name: 'Food' }).click()
  await guest.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => cards(guest)).toEqual([added])
  await expect(guest.getByTestId(`pin-${daikon}`)).toHaveCount(0)
  await expect(guest.getByTestId('spot-count')).toHaveText('1 of 2 spots')
  await expect.poll(() => cards(page)).toEqual([daikon, added])
  await context.close()
})

test('T-72-02 a slow or failed search keeps the cards and can be tried again', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const tripId = await createTrip(page)
  const banana = await createSpot(page, tripId, 'Banana', 136)
  const daikon = await createSpot(page, tripId, 'Daikon', 137)
  await page.goto(`/trips/${tripId}`)
  await expect.poll(() => cards(page)).toEqual([banana, daikon])
  await watchForText(page, emptyText)

  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const searches = await onSearch(page, tripId, () => held)
  const list = page.getByTestId('spot-list-items')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const box = page.getByRole('searchbox', { name: 'Search' })
  await box.fill('banana')
  await expect.poll(() => searches.count).toBe(1)
  await expect(list).toHaveAttribute('aria-busy', 'true')
  expect(await cards(page)).toEqual([banana, daikon])
  release()
  await expect.poll(() => cards(page)).toEqual([banana])
  await expect(list).toHaveAttribute('aria-busy', 'false')

  searches.fail = true
  await box.fill('daikon')
  const error = page.getByTestId('spot-list').getByRole('alert')
  await expect(error).toHaveText('Could not load spots.')
  expect(await cards(page)).toEqual([banana])
  searches.fail = false
  const before = searches.count
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => cards(page)).toEqual([daikon])
  expect(searches.count).toBe(before + 1)
  await expect(error).toHaveCount(0)
  expect(await sawText(page)).toBe(false)
})

test('T-72-02 a filtered link that fails on first load can be tried again', async ({
  page,
}) => {
  const tripId = await createTrip(page)
  await createSpot(page, tripId, 'Banana', 136)
  const daikon = await createSpot(page, tripId, 'Daikon', 137)
  const searches = await onSearch(page, tripId)
  searches.fail = true
  await page.goto(`/trips/${tripId}?q=daikon`)
  const error = page.getByTestId('spot-list').getByRole('alert')
  await expect(error).toHaveText('Could not load spots.')
  await expect(page.getByText(emptyText)).toHaveCount(0)
  searches.fail = false
  const before = searches.count
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => cards(page)).toEqual([daikon])
  expect(searches.count).toBe(before + 1)
  await expect(page.getByTestId('spot-count')).toHaveText('1 of 2 spots')
})

for (const scheme of ['light', 'dark'] as const) {
  test(`T-72-04 axe finds no serious issues on the inline list error in ${scheme} mode`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000)
    await page.emulateMedia({ colorScheme: scheme })
    const tripId = await createTrip(page)
    await createSpot(page, tripId, 'Banana', 136)
    await page.goto(`/trips/${tripId}`)
    const searches = await onSearch(page, tripId)
    searches.fail = true
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByRole('searchbox', { name: 'Search' }).fill('banana')
    await expect(page.getByTestId('spot-list').getByRole('alert')).toBeVisible()
    await expectNoSeriousViolations(page, `list error ${scheme}`)
    for (const width of [1280, 768]) {
      await page.setViewportSize({ width, height: 800 })
      await page.screenshot({
        path: testInfo.outputPath(`list-error-${scheme}-${width}.png`),
      })
    }
  })
}

/** Counts the list requests with a search and can hold or fail them. */
async function onSearch(
  page: Page,
  tripId: string,
  wait: () => Promise<void> = () => Promise.resolve(),
) {
  const searches = { count: 0, fail: false }
  await page.route(
    (url) =>
      url.pathname === `/api/trips/${tripId}/spots` &&
      url.searchParams.has('q'),
    async (route) => {
      searches.count += 1
      await wait()
      if (searches.fail)
        await route.fulfill({ status: 500, json: { error: 'internal' } })
      else await route.continue()
    },
  )
  return searches
}

type Watched = { __sawText?: boolean }

/** Remembers whether a text was in the page at any moment from now on. */
async function watchForText(page: Page, text: string) {
  await page.evaluate((wanted) => {
    const look = () => {
      if (document.body.textContent?.includes(wanted))
        (window as Watched).__sawText = true
    }
    look()
    new MutationObserver(look).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    })
  }, text)
}

function sawText(page: Page) {
  return page.evaluate(() => (window as Watched).__sawText === true)
}

/** The spot ids of the list's cards, in order. */
function cards(page: Page) {
  return page
    .getByTestId('spot-list')
    .locator('[id^="spot-card-"]')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.id.replace('spot-card-', '')),
    )
}

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
}

async function createTrip(page: Page) {
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name: `Filtered ${Date.now()}`,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  return trip.id
}

async function createSpot(
  page: Page,
  tripId: string,
  title: string,
  lng: number,
  kindIds?: string[],
) {
  const spot = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/spots`,
    {
      data: {
        title,
        lat: 35,
        lng,
        address: 'Japan',
        ...(kindIds ? { kindIds } : { baseCategory: 'maybe' }),
      },
    },
  )
  return spot.id
}
