import { login } from './low-data'
import { expect, test, type Page } from './fixtures'
import { waitForMap } from './map'

const sven = '100000000000000001'
const japanTrip = '/trips/10000000-0000-0000-0000-000000000001'

/** Holds a page file back until the returned function is called. */
async function holdFile(page: Page, file: RegExp) {
  let arrive = () => {}
  const held = new Promise<void>((resolve) => (arrive = resolve))
  await page.route(file, async (route) => {
    await held
    await route.continue()
  })
  return () => arrive()
}

/**
 * Opens the trip while a page file is held. Firefox fires `load` only after
 * the imports that started before it, so waiting for `load` would never end.
 */
async function openTrip(page: Page) {
  await page.goto(japanTrip, { waitUntil: 'domcontentloaded' })
}

test('T-74-04 while the schedule file loads, the header and the map stay and the panel shows the loading state', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const arrive = await holdFile(page, /\/src\/pages\/SchedulePage\.tsx/)
  await login(page, sven)
  await openTrip(page)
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

test('T-74-04 the map opens on the spots while the board file loads, and stays there', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const arrive = await holdFile(page, /\/src\/pages\/BoardPage\.tsx/)
  await login(page, sven)
  await openTrip(page)
  await waitForMap(page)
  await expect(page.getByTestId('panel-skeleton')).toBeVisible()
  const opened = await zoom(page)
  // The whole region of the trip is zoom 4 to 5, its spots are at 7.
  expect(opened).toBeGreaterThan(6)

  arrive()
  await expect(page.getByTestId('spot-list')).toBeVisible()
  await expect(page.getByTestId('panel-skeleton')).toHaveCount(0)
  expect(await zoom(page)).toBeCloseTo(opened, 1)
})

function zoom(page: Page) {
  return page.evaluate(
    () =>
      (
        window as unknown as { __tripboardMap?: { getZoom: () => number } }
      ).__tripboardMap?.getZoom() ?? 0,
  )
}
