import { expect, test, type Page } from './fixtures'
import { api } from './api'
import { showLocale } from './locale'
import { freshUser, login } from './low-data'

const pages = [
  ['/trips', 'trips'],
  ['/account', 'account'],
  ['/this-page-does-not-exist', 'not-found'],
] as const

test.beforeEach(async ({ page }) => {
  await showLocale(page, 'en')
})

// Each test has its own user, so parallel specs never share a session.
async function signIn(page: Page) {
  await login(page, freshUser())
}

async function makeTrip(page: Page): Promise<string> {
  const body = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name: 'Japan 2026',
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  return body.id
}

for (const width of [390, 768, 360]) {
  test.describe(`T-42-07 header at ${width}`, () => {
    test.use({ viewport: { width, height: 844 } })

    for (const [path, name] of pages) {
      test(`T-42-07 ${name} has a one-row header without a theme switch`, async ({
        page,
      }) => {
        await signIn(page)
        await page.goto(path)
        const header = page.getByRole('banner')
        await expect(header).toBeVisible()
        const box = await header.boundingBox()
        expect(box?.height).toBeLessThanOrEqual(56)
        await expect(header.getByRole('group', { name: 'Theme' })).toHaveCount(
          0,
        )
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        )
        expect(overflow).toBeLessThanOrEqual(0)
        const headerOverflow = await header.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        )
        expect(headerOverflow).toBeLessThanOrEqual(0)
      })
    }
  })
}

const sven = '100000000000000001'
const japan = '/trips/10000000-0000-0000-0000-000000000001'

async function expectNoThemeControls(page: Page) {
  const header = page.getByRole('banner')
  await expect(header.getByRole('group', { name: 'Theme' })).toHaveCount(0)
  await expect(header.getByRole('button', { name: 'Light' })).toHaveCount(0)
  await expect(header.getByRole('button', { name: 'Dark' })).toHaveCount(0)
  await expect(header.getByRole('button', { name: 'System' })).toHaveCount(0)
}

for (const [width, path] of [
  [1280, '/trips'],
  [1280, japan],
  [1280, '/admin'],
  [1024, '/trips'],
  [1024, japan],
] as const) {
  test(`T-62-01 the header of ${path} at ${width} px has no theme control`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await login(page, sven)
    await page.goto(path)
    const header = page.getByRole('banner')
    // the admin header has no avatar menu, only the way back to the app
    await expect(
      path === '/admin'
        ? header.getByRole('link', { name: 'Back to app' })
        : header.getByRole('button', { name: 'Account menu' }),
    ).toBeVisible()
    if (path === japan) {
      await expect(
        header.getByRole('button', { name: /^Members/ }),
      ).toBeVisible()
    }
    await expectNoThemeControls(page)
    if (path !== '/admin') {
      const box = await header.boundingBox()
      expect(box?.height).toBeLessThanOrEqual(56)
    }
  })
}

for (const width of [390, 1024]) {
  test(`T-62-01 the avatar menu at ${width} px has no theme items`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await login(page, sven)
    await page.goto('/trips')
    await page.getByRole('button', { name: 'Account menu' }).click()
    const menu = page.getByRole('menu')
    await expect(
      menu.getByRole('menuitem', { name: 'Account & settings' }),
    ).toBeVisible()
    await expect(menu.getByTestId('data-saver-menu-item')).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Admin' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Log out' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Light' })).toHaveCount(0)
    await expect(menu.getByRole('menuitem', { name: 'Dark' })).toHaveCount(0)
    await expect(menu.getByRole('menuitem', { name: 'System' })).toHaveCount(0)
    await expect(menu.getByText('Theme', { exact: true })).toHaveCount(0)
  })
}

test('T-62-01 the More sheet at 390 px has no theme row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await login(page, sven)
  await page.goto(japan)
  const bar = page.getByRole('navigation', { name: 'Trip sections' })
  await bar.getByRole('button', { name: 'More' }).click()
  const sheet = page.getByRole('dialog', { name: 'More' })
  await expect(sheet.getByTestId('data-saver-switch')).toBeVisible()
  await expect(sheet.getByTestId('theme-row')).toHaveCount(0)
  await expect(sheet.getByText('Theme', { exact: true })).toHaveCount(0)
})

test.describe('T-42-07 trip card and settings', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test.afterEach(async ({ page }) => {
    const body = await api<{ trips: { id: string }[] }>(
      page,
      'GET',
      '/api/trips',
    )
    for (const trip of body.trips) {
      await api(page, 'DELETE', `/api/trips/${trip.id}`)
    }
  })

  test('T-42-07 the card has a 44 px actions menu with Trip settings', async ({
    page,
  }) => {
    await signIn(page)
    await makeTrip(page)
    await page.goto('/trips')
    const actions = page.getByRole('button', {
      name: 'Actions for Japan 2026',
    })
    await expect(actions).toBeVisible()
    const box = await actions.boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(44)
    expect(box?.height).toBeGreaterThanOrEqual(44)
    await actions.click()
    await page.getByRole('menuitem', { name: 'Trip settings' }).click()
    await expect(page).toHaveURL(/\/trips\/[^/]+\/settings$/)
  })

  test('T-42-07 phone settings show no heading and no My trips link', async ({
    page,
  }) => {
    await signIn(page)
    const id = await makeTrip(page)
    await page.goto(`/trips/${id}/settings`)
    const main = page.getByRole('main')
    const heading = main.getByRole('heading', { level: 1 })
    await expect(heading).toHaveCount(1)
    const box = await heading.boundingBox()
    expect(box?.width).toBeLessThanOrEqual(1)
    await expect(main.getByRole('link', { name: 'My trips' })).toHaveCount(0)
  })

  test('T-42-07 at 768 the My trips link is at least 44 px high', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 1024 })
    await signIn(page)
    const id = await makeTrip(page)
    await page.goto(`/trips/${id}/settings`)
    const link = page.getByRole('main').getByRole('link', { name: 'My trips' })
    await expect(link).toBeVisible()
    const box = await link.boundingBox()
    expect(box?.height).toBeGreaterThanOrEqual(44)
  })
})
