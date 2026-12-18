import { expect, test } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import {
  deleteCreatedTrips,
  freshUser,
  login,
  tripWithPhotos,
} from './low-data'
import { setTheme } from './helpers/theme'

test.use({ viewport: { width: 390, height: 844 } })

test.afterEach(async ({ page }) => {
  await deleteCreatedTrips(page)
})

// T-38-14, phone layout parts: board Map and List, the More sheet and the
// panel with a section open. The low-data parts live in a11y-low-data.spec.ts.
for (const theme of ['dark', 'light'] as const) {
  test(`T-38-14 axe finds no serious issues on the phone layout (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await login(page, freshUser())
    const { tripId } = await tripWithPhotos(page, `A11y phone ${theme}`)
    await page.goto(`/trips/${tripId}`)
    await setTheme(page, theme)
    await page.getByRole('button', { name: 'More' }).click()
    await expect(page.getByRole('dialog', { name: 'More' })).toBeVisible()
    await expectNoSeriousViolations(page, { label: `${theme} More sheet` })
    await page
      .getByRole('dialog', { name: 'More' })
      .getByRole('button', { name: 'Close' })
      .click()
    await expectNoSeriousViolations(page, { label: `${theme} Map` })

    await page.goto(`/trips/${tripId}?view=list`)
    await page.getByRole('switch', { name: 'Only visible on map' }).uncheck()
    await expectNoSeriousViolations(page, { label: `${theme} List` })

    await page
      .getByTestId('spot-list')
      .getByRole('button', { name: /Kinkaku-ji/ })
      .click()
    await expectNoSeriousViolations(page, { label: `${theme} panel` })
    await page.getByRole('button', { name: /^Comments/ }).click()
    await expect(
      page.getByRole('button', { name: /^Comments/ }),
    ).toHaveAttribute('aria-expanded', 'true')
    await expectNoSeriousViolations(page, { label: `${theme} panel section` })
  })
}
