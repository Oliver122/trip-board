import { expect, hardenNavigation, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'
import { startDateAt } from './helpers/date'
import { setTheme } from './helpers/theme'
import { waitForMapLoaded, waitForMapStill } from './map'

const sven = '100000000000000001'
const aiko = '100000000000000002'

// 05:00 on 14 April in Tokyo, still 13 April in UTC: the trip's zone counts.
const now = '2026-04-13T20:00:00Z'
const today = '2026-04-14'

for (const width of [390, 1280]) {
  test(`T-82-03 the schedule opens with the stops of today at ${width} px`, async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width, height: 844 })
    await startDateAt(page, now)
    const { trip, tokyo, visits } = await setup(page)
    await page.goto(`/trips/${trip}/schedule`)

    const block = page.getByTestId('today-block')
    await expect(block).toHaveAttribute('data-date', today)
    await expect(
      block.getByRole('heading', { name: 'Today · Tue 14 Apr' }),
    ).toBeInViewport()
    // The timed visit comes first, though it was added last.
    await expect(
      block.getByTestId('today-stops').getByRole('listitem'),
    ).toHaveText([/^1\s*Late Temple\s*09:00/, /^2\s*Far Garden/])
    await expect(
      block.getByTestId(`today-visit-${visits.temple}`),
    ).toBeInViewport()
    await expect(block.getByTestId('today-any-day')).toContainText('Some Shop')
    const blockBox = (await block.boundingBox())!
    const listBox = (await page.getByTestId('schedule-list').boundingBox())!
    expect(blockBox.y).toBeLessThan(listBox.y)

    // Only the header of today carries the word.
    await expect(page.getByTestId('today-mark')).toHaveCount(1)
    await expect(
      page.getByTestId(`day-header-${tokyo}-${today}`),
    ).toContainText('Today')

    if (width === 1280) {
      await waitForMapLoaded(page)
      await waitForMapStill(page)
      const shown = [visits.temple, visits.garden]
      await expect.poll(() => pinsInsideMap(page, shown)).toBe(true)
      // The map frames today, not the whole first entry.
      expect(await pinsInsideMap(page, [visits.airport])).toBe(false)
    }
  })
}

test('T-82-03 outside the trip dates there is no block', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 })
  await startDateAt(page, '2026-04-20T16:00:00Z')
  const { trip } = await setup(page)
  await page.goto(`/trips/${trip}/schedule`)
  await expect(page.getByTestId('schedule-list')).toBeVisible()
  await expect(page.getByTestId('today-block')).toHaveCount(0)
  await expect(page.getByTestId('today-mark')).toHaveCount(0)
})

test('T-82-04 a visitor opens a visit in Google Maps and its spot on the board', async ({
  page,
  browser,
  browserName,
}) => {
  test.setTimeout(90_000)
  const { trip, visits } = await setup(page)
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
    await guest.setViewportSize({ width: 390, height: 844 })
    await startDateAt(guest, now)
    await guest.goto('/login')
    await testLogin(guest, sven)
    await api(guest, 'POST', `/api/join/${encodeURIComponent(invite.code)}`)

    for (const [title, maps] of [
      [`today-title-${visits.temple}`, `today-maps-${visits.temple}`],
      [`visit-title-${visits.temple}`, `visit-maps-${visits.temple}`],
    ] as const) {
      await guest.goto(`/trips/${trip}/schedule`)
      const link = guest.getByTestId(maps)
      await expect(link).toHaveAttribute(
        'href',
        'https://www.google.com/maps/search/?api=1&query=35.71,139.79',
      )
      const box = (await link.boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)

      await guest.getByTestId(title).click()
      await expect(guest).toHaveURL(new RegExp(`/trips/${trip}(?:[?#]|$)`))
      await expect(
        guest.getByTestId('spot-panel-body').locator('input').first(),
      ).toHaveValue('Late Temple')
    }
  } finally {
    await context.close()
  }
})

test('T-82-05 axe finds nothing in the Today block, light and dark', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await startDateAt(page, now)
  const { trip } = await setup(page)
  await page.goto(`/trips/${trip}/schedule`)
  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme)
    await expect(page.getByTestId('today-stops')).toBeVisible()
    await expect(page.getByTestId('today-mark')).toBeVisible()
    await expectNoSeriousViolations(page, { label: `${theme} schedule` })
  }
})

/** A trip in Tokyo, 12 to 20 April, with a far stop on the first day. */
async function setup(page: Page) {
  await page.goto('/login')
  await testLogin(page, aiko)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
  const post = (path: string, data: unknown) =>
    api<{ id: string }>(page, 'POST', path, { data })
  const { id: trip } = await post('/api/trips', {
    name: `Today ${Date.now()}`,
    timezone: 'Asia/Tokyo',
    startDate: '2026-04-12',
    endDate: '2026-04-20',
    region: { bbox: { minLng: 135, minLat: 34, maxLng: 141, maxLat: 37 } },
  })
  const { id: tokyo } = await post(`/api/trips/${trip}/plan`, {
    type: 'bucket',
    title: 'Tokyo',
    startDate: '2026-04-12',
    endDate: '2026-04-16',
  })
  const visit = async (
    title: string,
    lat: number,
    lng: number,
    when: { visitDate?: string; visitTime?: string },
  ) => {
    const spot = await post(`/api/trips/${trip}/spots`, {
      title,
      lat,
      lng,
      baseCategory: 'maybe',
      address: 'Japan',
    })
    const link = await post(`/api/plan/${tokyo}/spots`, {
      spotId: spot.id,
      ...when,
    })
    return link.id
  }
  return {
    trip,
    tokyo,
    visits: {
      airport: await visit('First Airport', 34.5, 135.5, {
        visitDate: '2026-04-12',
      }),
      garden: await visit('Far Garden', 35.66, 139.7, { visitDate: today }),
      shop: await visit('Some Shop', 35.7, 139.77, {}),
      temple: await visit('Late Temple', 35.71, 139.79, {
        visitDate: today,
        visitTime: '09:00',
      }),
    },
  }
}

/** Every given plan pin is drawn inside the map canvas. */
async function pinsInsideMap(page: Page, links: string[]) {
  const canvas = await page.locator('.maplibregl-canvas').first().boundingBox()
  if (!canvas) return false
  for (const link of links) {
    const box = await page.getByTestId(`plan-pin-${link}`).boundingBox()
    if (
      !box ||
      box.x < canvas.x ||
      box.y < canvas.y ||
      box.x + box.width > canvas.x + canvas.width ||
      box.y + box.height > canvas.y + canvas.height
    ) {
      return false
    }
  }
  return true
}
