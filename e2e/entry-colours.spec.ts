import { expect, hardenNavigation, test, type Page } from './fixtures'
import { api, testLogin } from './api'
import { waitForMapLoaded } from './map'

const sven = '100000000000000001'
const aiko = '100000000000000002'
const day13 = '2026-04-13'
const day14 = '2026-04-14'
const day15 = '2026-04-15'

test('T-64-10 an entry colour reaches marker, dots, numbers, pins and cards, live for others', async ({
  page,
  browser,
  browserName,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await testLogin(page, aiko)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name: `Colours ${Date.now()}`,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  const tokyo = await bucket(page, trip.id, 'Tokyo', '2026-04-12', '2026-04-14')
  const kyoto = await bucket(page, trip.id, 'Kyoto', '2026-04-15', '2026-04-16')
  const a = await visit(page, trip.id, tokyo, 'Alpha Spot', day13, 1)
  const b = await visit(page, trip.id, tokyo, 'Beta Spot', day14, 2)
  const k = await visit(page, trip.id, kyoto, 'Kappa Spot', day15, 3)

  await page.goto(`/trips/${trip.id}/schedule`)
  await waitForMapLoaded(page)
  await expect(page.getByTestId(`plan-pin-${a}`)).toBeVisible()
  if (!(await page.getByTestId(`day-card-${day13}`).isVisible())) {
    await page.getByTestId('day-cards-switch').click()
  }
  await expect(page.getByTestId(`day-card-${day13}`)).toBeVisible()
  await page.getByTestId(`entry-${tokyo}`).click()

  const background = (testId: string) =>
    page
      .getByTestId(testId)
      .evaluate((element) => getComputedStyle(element).backgroundColor)
  const cardBar = (day: string) =>
    page
      .getByTestId(`day-card-${day}`)
      .locator('span')
      .first()
      .evaluate((element) => getComputedStyle(element).backgroundColor)
  const token = (n: number) => tokenColour(page, `--day-${n}`)

  // before: automatic colours (no trip start: 13 Apr is day 1, 14 Apr day 2, 15 Apr day 3)
  await expect(page.getByTestId(`entry-color-marker-${tokyo}`)).toHaveCount(0)
  expect(await background(`stop-number-${a}`)).toBe(await token(1))
  expect(await background(`plan-pin-${a}`)).toBe(await token(1))
  expect(await cardBar(day13)).toBe(await token(1))

  // a second session with the schedule open
  const context = await browser.newContext()
  try {
    const guest = await context.newPage()
    hardenNavigation(guest, browserName)
    await guest.setViewportSize({ width: 1280, height: 800 })
    await guest.goto('/login')
    await testLogin(guest, sven)
    await api(guest, 'PATCH', '/api/me', { data: { locale: 'en' } })
    const invite = await api<{ code: string }>(
      page,
      'POST',
      `/api/trips/${trip.id}/invites`,
      { data: { role: 'planner' } },
    )
    await api(guest, 'POST', `/api/join/${encodeURIComponent(invite.code)}`)
    await guest.goto(`/trips/${trip.id}/schedule`)
    await waitForMapLoaded(guest)
    await expect(guest.getByTestId(`plan-pin-${a}`)).toBeVisible()
    await guest.waitForTimeout(1_000)
    const before = await view(guest)

    // pick Blue (6) for Tokyo in the dialog
    await page.getByRole('button', { name: 'Edit Tokyo' }).click()
    const group = page.getByRole('radiogroup', { name: 'Colour' })
    await expect(group.getByTestId('entry-color-auto')).toBeChecked()
    await group.getByTestId('entry-color-6').check()
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByTestId('entry-color-6')).toHaveCount(0)

    const marker = page.getByTestId(`entry-color-marker-${tokyo}`)
    await expect(marker).toContainText('Colour: Blue')
    const blue = await token(6)
    expect(await background(`entry-color-marker-${tokyo}`)).toBe(blue)
    expect(await background(`stop-number-${a}`)).toBe(blue)
    expect(await background(`stop-number-${b}`)).toBe(blue)
    for (const day of [day13, day14]) {
      expect(
        await page
          .getByTestId(`day-header-${tokyo}-${day}`)
          .getByTestId('day-dot')
          .evaluate((element) => getComputedStyle(element).backgroundColor),
      ).toBe(blue)
    }
    // the title keeps the normal text colour
    const titleColour = await page
      .getByTestId(`entry-${tokyo}`)
      .locator('span')
      .first()
      .evaluate((element) => getComputedStyle(element).color)
    expect(titleColour).not.toBe(blue)
    await expect.poll(() => background(`plan-pin-${a}`)).toBe(blue)
    expect(await background(`plan-pin-${b}`)).toBe(blue)
    // a day with only Tokyo stops: card bar too; Kyoto keeps its day colour
    expect(await cardBar(day13)).toBe(blue)
    expect(await cardBar(day14)).toBe(blue)
    expect(await background(`plan-pin-${k}`)).toBe(await token(3))
    expect(await cardBar(day15)).toBe(await token(3))
    await expect(page.getByTestId(`entry-color-marker-${kyoto}`)).toHaveCount(0)

    // the other session sees it without a reload, map unmoved
    await expect
      .poll(
        () =>
          guest
            .getByTestId(`plan-pin-${a}`)
            .evaluate((element) => getComputedStyle(element).backgroundColor),
        { timeout: 5_000 },
      )
      .toBe(blue)
    await expect(guest.getByTestId(`entry-color-marker-${tokyo}`)).toBeVisible()
    const after = await view(guest)
    expect(after.lng).toBeCloseTo(before.lng, 4)
    expect(after.lat).toBeCloseTo(before.lat, 4)
    expect(after.zoom).toBeCloseTo(before.zoom, 4)

    // Automatic brings the day colours back
    await page.getByRole('button', { name: 'Edit Tokyo' }).click()
    await page.getByTestId('entry-color-auto').check()
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByTestId(`entry-color-marker-${tokyo}`)).toHaveCount(0)
    expect(await background(`stop-number-${a}`)).toBe(await token(1))
    expect(await background(`stop-number-${b}`)).toBe(await token(2))
    await expect.poll(() => background(`plan-pin-${a}`)).toBe(await token(1))
    expect(await cardBar(day13)).toBe(await token(1))
  } finally {
    await context.close()
  }
})

test('T-64-10 the colour radios are keyboard-operable and 44 px at 390 px width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/login')
  await testLogin(page, aiko)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name: `Swatches ${Date.now()}`,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  await bucket(page, trip.id, 'Tokyo', '2026-04-12', '2026-04-14')
  await page.goto(`/trips/${trip.id}/schedule`)
  await page.getByRole('button', { name: 'Edit Tokyo' }).click()
  const auto = page.getByTestId('entry-color-auto')
  await expect(auto).toBeChecked()
  await auto.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('entry-color-1')).toBeChecked()
  for (const choice of ['auto', '1', '2', '3', '4', '5', '6', '7', '8']) {
    await page.getByTestId(`entry-color-${choice}`).scrollIntoViewIfNeeded()
    const box = await page
      .getByTestId(`entry-color-${choice}`)
      .locator('xpath=..')
      .boundingBox()
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44)
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
  }
})

async function bucket(
  page: Page,
  tripId: string,
  title: string,
  startDate: string,
  endDate: string,
) {
  const entry = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/plan`,
    { data: { type: 'bucket', title, startDate, endDate } },
  )
  return entry.id
}

async function visit(
  page: Page,
  tripId: string,
  entryId: string,
  title: string,
  visitDate: string,
  n: number,
) {
  const spot = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/spots`,
    {
      data: {
        title,
        lat: 35.6 + n * 0.05,
        lng: 139.6 + n * 0.05,
        baseCategory: 'maybe',
        address: 'Tokyo',
      },
    },
  )
  const link = await api<{ id: string }>(
    page,
    'POST',
    `/api/plan/${entryId}/spots`,
    { data: { spotId: spot.id, visitDate } },
  )
  return link.id
}

function tokenColour(page: Page, name: string) {
  return page.evaluate((token) => {
    const probe = document.createElement('div')
    probe.style.background = `var(${token})`
    document.body.append(probe)
    const colour = getComputedStyle(probe).backgroundColor
    probe.remove()
    return colour
  }, name)
}

function view(page: Page) {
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
