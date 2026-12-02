import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'
import { expect, test, type Page } from './fixtures'

for (const scheme of ['light', 'dark'] as const) {
  test(`T-33-10 axe finds no serious issues on the add panel with a Google Maps link error in ${scheme} mode`, async ({
    page,
  }) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await page.route('**/api/trips/*/places/from-link', (route) =>
      route.fulfill({
        status: 400,
        json: { error: 'link_not_google_maps' },
      }),
    )
    await login(page, '100000000000000002')
    const tripId = await createTrip(page, `Places a11y ${scheme}`)
    await page.goto(`/trips/${tripId}`)
    await page.getByTestId('add-new').click()
    const dialog = page.getByRole('dialog', { name: 'New spot' })
    await expectNoSeriousViolations(page, `add panel ${scheme}`)

    await dialog.getByLabel('Google Maps link').fill('https://example.com')
    await dialog.getByRole('button', { name: 'Fill in' }).click()
    await expect(page.getByTestId('maps-link-error')).toHaveText(
      'This is not a Google Maps link.',
    )
    await expect(dialog.getByLabel('Google Maps link')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    await expectNoSeriousViolations(page, `add panel with error ${scheme}`)
  })
}

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
}

async function createTrip(page: Page, name: string) {
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  return trip.id
}
