// Step 81: moving one entry and the whole trip keeps visit dates and times.
import { expect, hardenNavigation, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'
import { showLocale } from './locale'

const sven = '100000000000000001'
const aiko = '100000000000000002'

async function login(page: Page, discordId: string) {
  await showLocale(page, 'en')
  await page.goto('/login')
  await testLogin(page, discordId)
}

const create = async (page: Page, path: string, data: object) =>
  (await api<{ id: string }>(page, 'POST', path, { data })).id

/** Tokyo 2–6 Apr with a timed, a dated and an undated visit, a single and a hotel. */
async function plannedTrip(page: Page, name: string) {
  const tripId = await create(page, '/api/trips', {
    name,
    timezone: 'Asia/Tokyo',
    startDate: '2026-04-01',
    endDate: '2026-04-14',
    region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
  })
  const spot = (title: string, more: object) =>
    create(page, `/api/trips/${tripId}/spots`, {
      title,
      lat: 35.65,
      lng: 139.7,
      ...more,
    })
  const tower = await spot('Tower', { baseCategory: 'maybe' })
  const hotel = await spot('Hotel', {
    baseCategory: 'home',
    stayFrom: '2026-04-01',
    stayTo: '2026-04-06',
  })
  const tokyo = await create(page, `/api/trips/${tripId}/plan`, {
    type: 'bucket',
    title: 'Tokyo',
    startDate: '2026-04-02',
    endDate: '2026-04-06',
  })
  await create(page, `/api/trips/${tripId}/plan`, {
    type: 'single',
    title: 'Dinner',
    date: '2026-04-09',
  })
  const visit = (more: object) =>
    create(page, `/api/plan/${tokyo}/spots`, { spotId: tower, ...more })
  const timed = await visit({ visitDate: '2026-04-03', visitTime: '09:30' })
  const dated = await visit({ visitDate: '2026-04-06' })
  await visit({})
  return { tripId, hotel, tokyo, timed, dated }
}

/** axe and a screenshot of the open dialog at both widths of G-6. */
async function checkWidths(page: Page, name: string) {
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await expectNoSeriousViolations(page, `${name} at ${width} px`)
    await test.info().attach(`${name}-${width}`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
  }
}

test('T-81-04 an entry and then the trip move with their visits', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, aiko)
  const { tripId, hotel, timed, dated } = await plannedTrip(
    page,
    `Move ${Date.now()}`,
  )

  await page.goto(`/trips/${tripId}/schedule`)
  await page.getByRole('button', { name: 'Edit Tokyo' }).click()
  await page.getByLabel('Start date').fill('2026-04-03')
  const along = page.getByRole('checkbox', { name: 'Move visits along' })
  await expect(along).toBeChecked()
  await expect(page.getByTestId('clear-warning')).toHaveText(
    '1 visit date will be cleared',
  )
  await along.uncheck()
  await expect(page.getByTestId('clear-warning')).toHaveCount(0)
  await along.check()
  await page.getByLabel('End date').fill('2026-04-07')
  await expect(page.getByTestId('clear-warning')).toHaveCount(0)
  await expect(along).toBeVisible()
  await checkWidths(page, 'entry-dialog')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId(`visit-${timed}`)).toContainText(
    '4 Apr 2026 09:30',
  )
  await expect(page.getByTestId(`visit-${dated}`)).toContainText('7 Apr 2026')

  await page.goto(`/trips/${tripId}/settings`)
  await page.getByRole('button', { name: 'Move trip…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Move trip' })
  await dialog.getByLabel('New start date').fill('2026-04-08')
  await expect(dialog.getByRole('listitem')).toHaveText([
    'New dates: 8 Apr 2026 – 21 Apr 2026',
    '2 entries move',
    '2 dated visits move',
    '1 stay moves',
  ])
  await checkWidths(page, 'move-trip')
  await dialog.getByRole('button', { name: 'Move trip' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('8 Apr 2026 – 21 Apr 2026')).toBeVisible()
  // the form follows, so Save does not bring the old dates back
  await expect(page.getByLabel('Start date')).toHaveValue('2026-04-08')
  await expect(page.getByLabel('End date')).toHaveValue('2026-04-21')

  await page.goto(`/trips/${tripId}/schedule`)
  await expect(page.getByTestId(`visit-${timed}`)).toContainText(
    '11 Apr 2026 09:30',
  )
  await expect(page.getByTestId(`visit-${dated}`)).toContainText('14 Apr 2026')
  expect(await api(page, 'GET', `/api/spots/${hotel}`)).toMatchObject({
    stayFrom: '2026-04-08',
    stayTo: '2026-04-13',
  })
})

test('T-81-05 a second browser follows the move and the feed has one entry', async ({
  browser,
  browserName,
  page,
}) => {
  test.setTimeout(90_000)
  await login(page, sven)
  const name = `Move live ${Date.now()}`
  const { tripId, tokyo, timed } = await plannedTrip(page, name)
  const invite = await api<{ code: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/invites`,
    { data: { role: 'visitor' } },
  )

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  const guest = await context.newPage()
  hardenNavigation(guest, browserName)
  await login(guest, aiko)
  await api(guest, 'POST', `/api/join/${encodeURIComponent(invite.code)}`)
  await guest.goto(`/trips/${tripId}/schedule`)
  await expect(guest.getByTestId(`visit-${timed}`)).toContainText('3 Apr 2026')
  await guest.evaluate(() => Object.assign(window, { notReloaded: true }))

  const { updatedAt } = await api<{ updatedAt: string }>(
    page,
    'GET',
    `/api/trips/${tripId}`,
  )
  await api(page, 'POST', `/api/trips/${tripId}/shift`, {
    data: { days: 30, expectedUpdatedAt: updatedAt },
  })
  await expect(guest.getByTestId(`visit-${timed}`)).toContainText(
    '3 May 2026 09:30',
  )
  // the hotel's stay moved along, so it is still the bucket's home
  await expect(guest.getByTestId(`entry-row-${tokyo}`)).toContainText('⌂ Hotel')
  await expect(guest.getByText('Outside the trip dates')).toHaveCount(0)
  expect(await guest.evaluate(() => 'notReloaded' in window)).toBe(true)
  await context.close()

  await page.goto(`/admin/activity?trip=${tripId}`)
  await expect(page.getByText(`Sven moved ${name} by 30 day(s)`)).toHaveCount(1)
})
