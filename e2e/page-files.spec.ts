import { login } from './low-data'
import { expect, test } from './fixtures'
import { waitForMap } from './map'

const sven = '100000000000000001'
const japanTrip = '/trips/10000000-0000-0000-0000-000000000001'

test('T-74-04 while the schedule file loads, the header and the map stay and the panel shows the loading state', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  let arrive = () => {}
  const held = new Promise<void>((resolve) => (arrive = resolve))
  await page.route(/\/src\/pages\/SchedulePage\.tsx/, async (route) => {
    await held
    await route.continue()
  })
  await login(page, sven)
  // The file is already asked for here, and Firefox fires `load` only after it.
  await page.goto(japanTrip, { waitUntil: 'domcontentloaded' })
  await waitForMap(page)
  await expect(page.getByTestId('panel-skeleton')).toHaveCount(0)
  const map = await page.locator('.maplibregl-canvas').elementHandle()
  const sameMap = () =>
    page
      .locator('.maplibregl-canvas')
      .evaluate((now, before) => now === before, map)

  const tab = page
    .getByRole('banner')
    .getByRole('link', { name: 'Schedule', exact: true })
  await tab.click()
  await expect(page).toHaveURL(/\/schedule$/)
  await expect(page.getByTestId('panel-skeleton')).toBeVisible()
  await expect(tab).toBeVisible()
  await expect(tab).toHaveAttribute('aria-current', 'page')
  expect(await sameMap()).toBe(true)

  arrive()
  await expect(page.getByTestId('panel-skeleton')).toHaveCount(0)
  await expect(page.getByTestId('schedule-scroll')).toBeVisible()
  expect(await sameMap()).toBe(true)

  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Board', exact: true })
    .click()
  await expect(page).toHaveURL(new RegExp(`${japanTrip}$`))
  await expect(page.getByTestId('schedule-scroll')).toHaveCount(0)
  expect(await sameMap()).toBe(true)
})
