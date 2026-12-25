import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'
import { expect, test, type Page } from './fixtures'
import { waitForMapLoaded } from './map'

// The dev server serves every part from its source path. T-73-02 checks the
// files of the production build (e2e/production/failed-loads.spec.ts).
const mapFile = /\/src\/map\/TripMap\.tsx/
const importFile = /\/src\/import\/ImportDialog\.tsx/
const photobookFile = /\/src\/pages\/PhotobookPage\.tsx/
const adminFile = /\/src\/admin\/AdminLayout\.tsx/

const japanTrip = '/trips/10000000-0000-0000-0000-000000000001'
const fushimi = '20000000-0000-0000-0000-000000000003'

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await testLogin(page, '100000000000000001')
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
})

const block = (page: Page, file: RegExp) =>
  page.route(file, (route) => route.abort())

// The app sets the class a moment after the system theme changes. Only then do
// the colours start to fade, which the axe check waits for.
const expectTheme = (page: Page, theme: 'light' | 'dark') =>
  expect
    .poll(() =>
      page.evaluate(() => document.documentElement.classList.contains('dark')),
    )
    .toBe(theme === 'dark')

test('T-73-03 a blocked map file leaves the list and an open draft alone', async ({
  page,
}) => {
  await block(page, mapFile)
  await page.goto(japanTrip)
  const error = page.getByTestId('map-load-error')
  await expect(error).toContainText('The map could not be loaded.')
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(error).toBeInViewport()
    await page.screenshot({ path: `test-results/73/map-${width}.png` })
  }

  await page.getByTestId(`card-${fushimi}`).click()
  const panel = page.getByRole('dialog', { name: 'Edit spot' })
  const title = panel.getByRole('textbox', { name: 'Title', exact: true })
  await title.fill('An unsaved title')
  await expect(error).toBeVisible()

  // A reload would lose the draft, so it asks, and Cancel keeps everything.
  await page.unroute(mapFile)
  await error.getByRole('button', { name: 'Try again' }).click()
  const question = page.getByRole('dialog', { name: 'Discard changes?' })
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(question).toBeHidden()
  await expect(title).toHaveValue('An unsaved title')

  await error.getByRole('button', { name: 'Try again' }).click()
  await question.getByRole('button', { name: 'Discard' }).click()
  await waitForMapLoaded(page)
  await expect(error).toBeHidden()
})

test('T-73-03 a blocked import file leaves the board and shows an error', async ({
  page,
}) => {
  await block(page, importFile)
  await page.goto(japanTrip)
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Import spots' })
  await expect(dialog.getByRole('alert')).toHaveText(
    'The import could not be loaded.',
  )
  await expect(page.getByTestId(`card-${fushimi}`)).toBeVisible()
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(dialog.getByRole('alert')).toBeInViewport()
    await page.screenshot({ path: `test-results/73/import-${width}.png` })
  }
  await expectNoSeriousViolations(page, 'import error')

  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  await page.getByTestId(`card-${fushimi}`).click()
  await expect(page.getByRole('dialog', { name: 'Edit spot' })).toBeVisible()
})

test('T-73-04 the page error has no serious axe issue and leaves the focus on the link', async ({
  page,
}) => {
  await block(page, photobookFile)
  await page.goto(japanTrip)
  const link = page.getByRole('link', { name: 'Photobook' })
  await link.focus()
  await page.keyboard.press('Enter')
  const error = page.getByTestId('page-error')
  await expect(error.getByRole('alert')).toHaveText(
    'This page could not be loaded.',
  )
  await expect(link).toBeFocused()

  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(error).toBeInViewport()
    await page.screenshot({ path: `test-results/73/page-${width}.png` })
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expectTheme(page, colorScheme)
    await expectNoSeriousViolations(page, `page error ${colorScheme}`)
  }

  // On the phone the bottom bar stays usable, and leaving clears the error.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(error).toBeVisible()
  await page.screenshot({ path: 'test-results/73/page-390.png' })
  await page
    .getByTestId('tab-bar')
    .getByRole('link', { name: 'Schedule' })
    .click()
  await expect(page).toHaveURL(/\/schedule/)
  await expect(error).toBeHidden()
})

test('T-73-04 the full-page error has no serious axe issue and moves no focus', async ({
  page,
}) => {
  // The admin area has its own shell, so its file fails outside the page area.
  await block(page, adminFile)
  await page.goto('/admin')
  const error = page.getByTestId('app-error')
  await expect(
    error.getByRole('heading', { name: 'Something went wrong' }),
  ).toBeVisible()
  await expect(page.locator('body')).toBeFocused()

  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 800 })
    await page.screenshot({ path: `test-results/73/app-${width}.png` })
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    // Nothing of the app is left to follow the system theme, so open it anew.
    await page.emulateMedia({ colorScheme })
    await page.goto('/admin')
    await expect(error).toBeVisible()
    await expectTheme(page, colorScheme)
    await expectNoSeriousViolations(page, `app error ${colorScheme}`)
  }

  await page.unroute(adminFile)
  await error.getByRole('button', { name: 'Reload' }).click()
  await expect(error).toBeHidden()
  await expect(page.getByRole('navigation')).toBeVisible()
})
