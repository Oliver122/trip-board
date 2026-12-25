import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { api, apiResponse, testLogin } from './api'
import { setTheme } from './helpers/theme'

const sven = '100000000000000001'
const aiko = '100000000000000002'

test('T-17-12 T-45-03 the dashboard charts follow the selected range', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
  await page.goto('/admin')
  await expect(page.getByTestId('chart-active')).toBeVisible()
  // R-45-03: the signups, users and trips charts are gone
  for (const id of ['chart-active', 'chart-activity', 'chart-storage']) {
    await expect(page.getByTestId(id)).toBeVisible()
  }
  await expect(page.getByTestId('service-health')).toBeVisible()
  for (const id of ['chart-signups', 'chart-users', 'chart-trips']) {
    await expect(page.getByTestId(id)).toHaveCount(0)
  }
  const wide = Number(
    await page.getByTestId('chart-active').getAttribute('data-points'),
  )
  const events = await page.getByTestId('kpi-events').innerText()
  await page.getByRole('button', { name: '7 days' }).click()
  await expect(page.getByTestId('chart-active')).not.toHaveAttribute(
    'data-points',
    String(wide),
  )
  const narrow = Number(
    await page.getByTestId('chart-active').getAttribute('data-points'),
  )
  expect(narrow).toBeGreaterThan(0)
  expect(narrow).toBeLessThan(wide)
  for (const id of ['chart-active', 'chart-activity', 'chart-storage']) {
    await expect(page.getByTestId(id)).toBeVisible()
  }
  await expect(page.getByTestId('kpi-events')).not.toHaveText(events)
  await page.setViewportSize({ width: 768, height: 900 })
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
})

test('T-17-13 the feed holds new activity until it is opened', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
  const title = `Temple Gate ${Date.now()}`
  const tripName = `Feed ${Date.now()}`
  const planner = await browser.newContext()
  const other = await planner.newPage()
  await login(other, aiko)
  const trip = await api<{ id: string }>(other, 'POST', '/api/trips', {
    data: {
      name: tripName,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  const tripId = trip.id
  // Other specs add activity all the time, so watch this trip's feed only.
  await page.goto(`/admin/activity?trip=${tripId}`)
  await expect(page.getByText('Live, updates every 15 seconds')).toBeVisible()
  await expect(page.getByText(`Aiko created ${tripName}`)).toBeVisible()
  const created = (
    await apiResponse(other, 'POST', `/api/trips/${tripId}/spots`, {
      data: { title, lat: 35.68, lng: 139.76, baseCategory: 'must_go' },
    })
  ).status()
  expect(created).toBe(201)
  await expect(page.getByRole('button', { name: /\d+ new/ })).toBeVisible({
    timeout: 20_000,
  })
  await page.getByRole('button', { name: /\d+ new/ }).click()
  await expect(
    page.getByText(`Aiko added ${title} to ${tripName}`),
  ).toBeVisible()
  await planner.close()
})

test('T-17-15 dashboard and storage pass axe and charts have a table', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
  await page.goto('/admin')
  await expect(page.getByTestId('chart-active')).toBeVisible()
  const toggles = page.getByRole('button', { name: 'Show as table' })
  await expect(toggles).toHaveCount(4) // three charts and chart-ops
  await toggles.first().click()
  await expect(
    page.getByTestId('chart-active').getByRole('table'),
  ).toBeVisible()
  await expectNoSeriousViolations(page)
  await setTheme(page, 'dark')
  await expect(page.getByTestId('chart-active')).toBeVisible()
  await toggles.first().click()
  await expect(
    page.getByTestId('chart-active').getByRole('table'),
  ).toBeVisible()
  await expectNoSeriousViolations(page)
  await page.goto('/admin/storage')
  await expect(
    page.getByRole('heading', { name: 'Storage', exact: true }),
  ).toBeVisible()
  await expectNoSeriousViolations(page)
})

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
}
