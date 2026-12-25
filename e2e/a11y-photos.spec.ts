import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'
import { setTheme } from './helpers/theme'

const planner = '100000000000000002'

test('T-34-11 axe finds no serious issues on the spot panel with the suggestion strip open in both themes', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, planner)
  const tripId = await createTrip(page, 'Photos a11y')
  await createSpot(page, tripId, 'Kinkaku-ji', 35.0394, 135.7292)

  for (const theme of ['dark', 'light'] as const) {
    await page.goto(`/trips/${tripId}`)
    await setTheme(page, theme)
    await page
      .getByTestId('spot-list')
      .getByRole('button', { name: /Kinkaku-ji/ })
      .click()
    const dialog = page.getByRole('dialog', { name: 'Edit spot' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Suggested photos' }).click()
    const items = dialog.getByTestId('photo-suggestions').getByRole('listitem')
    await expect(items.first()).toBeVisible()
    await expect(
      items.first().getByRole('button', { name: /^Add image by/ }),
    ).toBeVisible()
    await expectNoSeriousViolations(page, {
      include: '[role="dialog"]',
      label: `${theme} spot panel with suggestions`,
    })
  }
})

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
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
  await api(page, 'POST', `/api/trips/${tripId}/spots`, {
    data: { title, lat, lng, baseCategory: 'maybe' },
  })
}
