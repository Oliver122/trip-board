import { expect, test } from './fixtures'
import {
  deleteCreatedTrips,
  freshUser,
  login,
  tripWithPhotos,
} from './low-data'

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(async ({ page }) => {
  await deleteCreatedTrips(page)
})

test('T-42-17 the More sheet has setting rows and keeps the bottom bar', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await login(page, freshUser())
  const { tripId } = await tripWithPhotos(page, 'More rows', 0)
  await page.goto(`/trips/${tripId}`)
  const bar = page.getByRole('navigation', { name: 'Trip sections' })
  await bar.getByRole('button', { name: 'More' }).click()
  const sheet = page.getByRole('dialog', { name: 'More' })
  await expect(sheet).toBeVisible()

  // Rows start at the 16 px edge and show their value.
  const rows = [
    sheet.getByRole('link', { name: /^Settings/ }),
    sheet.getByRole('button', { name: /^Low data/ }),
  ]
  for (const row of rows) {
    const box = await row.boundingBox()
    expect(box?.x).toBe(0)
    const text = await row.locator('span').first().boundingBox()
    expect(text?.x).toBeGreaterThanOrEqual(16)
  }
  // T-62-01: no Theme row
  await expect(sheet.getByRole('button', { name: /^Theme/ })).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: /^Low data/ })).toContainText(
    'Auto',
  )

  // The bar is visible under the sheet.
  const sheetBox = await sheet.boundingBox()
  const barBox = await bar.boundingBox()
  expect((sheetBox?.y ?? 0) + (sheetBox?.height ?? 0)).toBeLessThanOrEqual(
    (barBox?.y ?? 0) + 1,
  )

  // Low data opens Auto / On / Off with the explanation and switches on.
  await sheet.getByRole('button', { name: /^Low data/ }).click()
  await expect(sheet.getByText(/Low data loads no photos/)).toBeVisible()
  await sheet.getByRole('radio', { name: 'On' }).check()
  await expect(sheet.getByRole('button', { name: /^Low data/ })).toContainText(
    'On',
  )
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByTestId('data-saver-badge')).toBeVisible()

  // The bar stays usable while the sheet is open.
  await bar.getByRole('button', { name: 'More' }).click()
  await bar.getByRole('link', { name: 'List' }).click()
  await expect(page.getByRole('dialog', { name: 'More' })).toHaveCount(0)
  await expect(bar.getByRole('link', { name: 'List' })).toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('T-42-17 the account page shows theme and language as rows', async ({
  page,
}) => {
  await login(page, freshUser())
  await page.goto('/account')
  await expect(page.getByTestId('storage-meter')).toHaveCount(1)
  const language = page.getByRole('group', { name: 'Language' })
  const themeGroup = page.getByRole('group', { name: 'Theme' })
  await expect(language).toBeVisible()
  await expect(themeGroup).toBeVisible()
  // T-62-04: rows, their labels on one edge with the card title
  const heading = await page
    .getByRole('heading', { name: 'Appearance' })
    .boundingBox()
  const label = await page.getByText('Language', { exact: true }).boundingBox()
  expect(label?.x).toBe(heading?.x)
  await expect(page.getByTestId('list-follows-map')).toHaveAttribute(
    'role',
    'switch',
  )
})
