import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'
import { waitForMapLoaded, waitForMapStill } from './map'
import { setTheme } from './helpers/theme'

const aiko = '100000000000000002'
const swatches = ['auto', '1', '2', '3', '4', '5', '6', '7', '8']

test('T-64-11 axe finds nothing serious with the add popup and the entry dialog open, light and dark', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  const { trip, tokyo, spot } = await setup(page)
  await page.goto(`/trips/${trip}/schedule`)
  await waitForMapLoaded(page)

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme)
    await waitForMapLoaded(page)
    await page.getByTestId(`entry-${tokyo}`).click()
    await waitForMapStill(page)
    await page.getByTestId(`pin-${spot}`).click()
    await expect(page.getByTestId('plan-add-popup')).toBeVisible()
    await expectNoSeriousViolations(page, { label: `${theme} add popup` })
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('plan-add-popup')).toHaveCount(0)

    await page.getByRole('button', { name: 'Edit Tokyo' }).click()
    await expect(page.getByRole('radiogroup', { name: 'Colour' })).toBeVisible()
    await expectNoSeriousViolations(page, { label: `${theme} entry dialog` })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('radiogroup')).toHaveCount(0)
  }
})

test('T-64-11 every colour swatch is at least 44 × 44 px at 390 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const { trip } = await setup(page)
  await page.goto(`/trips/${trip}/schedule`)
  await page.getByRole('button', { name: 'Edit Tokyo' }).click()
  await expect(page.getByRole('radiogroup', { name: 'Colour' })).toBeVisible()
  for (const choice of swatches) {
    const swatch = page.getByTestId(`entry-color-${choice}`)
    await swatch.scrollIntoViewIfNeeded()
    // the radio itself or the label around it is the hit area
    const own = await swatch.boundingBox()
    const wrap = await swatch.locator('xpath=..').boundingBox()
    const width = Math.max(own?.width ?? 0, wrap?.width ?? 0)
    const height = Math.max(own?.height ?? 0, wrap?.height ?? 0)
    expect(width, `${choice} width`).toBeGreaterThanOrEqual(44)
    expect(height, `${choice} height`).toBeGreaterThanOrEqual(44)
  }
})

async function setup(page: Page) {
  await page.goto('/login')
  await testLogin(page, aiko)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name: `A11y add ${Date.now()}`,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  const entry = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${trip.id}/plan`,
    {
      data: {
        type: 'bucket',
        title: 'Tokyo',
        startDate: '2026-04-12',
        endDate: '2026-04-16',
      },
    },
  )
  const spots: string[] = []
  for (const [title, lat, lng] of [
    ['Alpha', 35.6, 139.6],
    ['Beta', 35.8, 139.8],
    ['Gamma', 35.62, 139.78],
  ] as const) {
    const spot = await api<{ id: string }>(
      page,
      'POST',
      `/api/trips/${trip.id}/spots`,
      {
        data: { title, lat, lng, baseCategory: 'maybe', address: 'Tokyo' },
      },
    )
    spots.push(spot.id)
  }
  for (const spotId of spots.slice(0, 2)) {
    await api(page, 'POST', `/api/plan/${entry.id}/spots`, {
      data: { spotId, visitDate: '2026-04-14' },
    })
  }
  return { trip: trip.id, tokyo: entry.id, spot: spots[2]! }
}
