// Step 62: the account page's cards, section links and theme control. This is
// the only spec that clicks a Light, Dark or System button (R-62-07).
import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { setTheme } from './helpers/theme'
import { showLocale } from './locale'
import {
  deleteCreatedTrips,
  freshUser,
  login,
  tripWithPhotos,
} from './low-data'

const cards = [
  ['profile', 'Profile'],
  ['appearance', 'Appearance'],
  ['map-data', 'Map and data'],
  ['discord-notifications', 'Discord notifications'],
  ['storage', 'Storage'],
  ['google-maps', 'Google Maps'],
] as const

const darkClass = /(^|\s)dark(\s|$)/

async function openAccount(page: Page, locale: 'en' | 'de' = 'en') {
  await showLocale(page, locale)
  await login(page, freshUser())
  await page.goto('/account')
}

function themeButton(page: Page, name: 'Light' | 'Dark' | 'System') {
  return page.locator('#appearance').getByRole('button', { name, exact: true })
}

const storedTheme = (page: Page) =>
  page.evaluate(() => localStorage.getItem('theme'))

test.afterEach(async ({ page }) => {
  await deleteCreatedTrips(page)
})

test('T-03-06 T-62-02 Dark applies at once, is stored and survives a reload', async ({
  page,
}) => {
  await openAccount(page)
  const html = page.locator('html')
  await themeButton(page, 'Light').click()
  await expect(html).not.toHaveClass(darkClass)
  await themeButton(page, 'Dark').click()
  await expect(html).toHaveClass(darkClass)
  expect(await storedTheme(page)).toBe('dark')

  const { tripId } = await tripWithPhotos(page, 'Theme board', 0)
  await page.goto(`/trips/${tripId}`)
  await expect(html).toHaveClass(darkClass)
  await page.reload()
  await expect(html).toHaveClass(darkClass)
})

test('T-62-02 System follows the colour scheme without a reload', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await openAccount(page)
  const html = page.locator('html')
  await themeButton(page, 'Light').click()
  await expect(html).not.toHaveClass(darkClass)
  await themeButton(page, 'System').click()
  await expect(html).toHaveClass(darkClass)
  expect(await storedTheme(page)).toBe('system')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html).not.toHaveClass(darkClass)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveClass(darkClass)
})

test('T-62-02 a theme stored before load is applied', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'))
  await openAccount(page)
  await expect(page.locator('html')).toHaveClass(darkClass)
  await expect(themeButton(page, 'Dark')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('T-62-05 at 1280 px the section links, the rows and the column', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await openAccount(page)
  await expect(page.getByTestId('account-quota')).toBeVisible()

  const nav = page.getByRole('navigation', { name: 'Settings sections' })
  await expect(nav).toHaveAttribute('data-testid', 'settings-nav')
  await expect(nav.getByRole('link')).toHaveText(cards.map(([, name]) => name))
  for (const [id] of cards) {
    await expect(page.locator(`section#${id}`)).toHaveCount(1)
    const box = await page.locator(`section#${id}`).boundingBox()
    expect(box?.width, id).toBeLessThanOrEqual(720)
  }

  await nav.getByRole('link', { name: 'Storage' }).click()
  await expect(page.locator('#storage')).toBeInViewport()
  await expect(page.locator('#storage-title')).toBeFocused()

  await page.locator('section#google-maps').evaluate((element) => {
    element.scrollIntoView({ block: 'end' })
  })
  await page.mouse.move(640, 300)
  await page.mouse.wheel(0, 4000)
  await expect(page.locator('section#google-maps')).toBeInViewport()
  await expect(nav).toBeInViewport({ ratio: 1 })

  const rows = page.locator('[data-settings-row]')
  expect(await rows.count()).toBeGreaterThanOrEqual(4)
  for (const row of await rows.all()) {
    const box = await row.boundingBox()
    expect(box?.height).toBeGreaterThanOrEqual(56)
  }
  const buttons = page.locator('[role="group"] button[aria-pressed]')
  // language 2, theme 3, low data 3
  await expect(buttons).toHaveCount(8)
  for (const button of await buttons.all()) {
    const box = await button.boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(44)
    expect(box?.height).toBeGreaterThanOrEqual(44)
  }
})

test('T-62-05 the Low data badge lands on the low data row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 })
  await page.addInitScript(() => localStorage.setItem('dataSaver', 'on'))
  await showLocale(page, 'en')
  await login(page, freshUser())
  await page.goto('/trips')
  await page.getByTestId('data-saver-badge').click()
  await expect(page).toHaveURL(/\/account#data-saver$/)
  await expect(page.locator('#data-saver')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#data-saver')).toHaveAttribute(
    'data-testid',
    'data-saver-setting',
  )
})

test('T-62-05 at 360 px in German the cards stack and controls wrap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await openAccount(page, 'de')
  await expect(page.getByTestId('account-quota')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Konto & Einstellungen' }),
  ).toBeVisible()
  await expect(page.getByTestId('settings-nav')).toBeHidden()
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0)

  // The List follows map switch is its own label, so it has nothing to sit below.
  const controls = page.locator('[data-settings-row] [role="group"]')
  // language, theme, low data
  await expect(controls).toHaveCount(3)
  for (const control of await controls.all()) {
    const below = await control.evaluate((element) => {
      const row = element.closest('[data-settings-row]')!
      // the row's first child is its label and hint
      const label = row.firstElementChild!.getBoundingClientRect()
      return element.getBoundingClientRect().top >= label.bottom - 1
    })
    expect(below).toBe(true)
  }
})

for (const width of [1280, 390]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`T-62-06 axe finds no serious issues on the account page at ${width} px in ${theme}`, async ({
      page,
    }) => {
      test.setTimeout(60_000)
      await page.setViewportSize({ width, height: 844 })
      await openAccount(page)
      await setTheme(page, theme)
      await expect(page.getByTestId('account-quota')).toBeVisible()
      await expectNoSeriousViolations(page, `${theme} quota loaded`)

      await page.route('**/api/me/quota', (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({ status: 500, json: { error: 'internal' } })
          : route.fallback(),
      )
      await page.reload()
      await expect(
        page.getByText('Could not load storage usage.'),
      ).toBeVisible()
      await expect(
        page.locator('#storage').getByRole('button', { name: 'Try again' }),
      ).toBeVisible()
      // the failed quota never blocks the other cards (R-62-06)
      await expect(page.locator('#appearance')).toBeVisible()
      await expectNoSeriousViolations(page, `${theme} quota error`)
    })
  }
}
