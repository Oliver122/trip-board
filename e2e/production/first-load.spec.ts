import { expect, test, type BrowserContext, type Page } from '@playwright/test'

// T-74-03 runs against the real build (scripts/ci-map-check.sh): only there a
// page is one file with its name in the address.

const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:5180'
const token = process.env.MAP_CHECK_TOKEN || ''
const boardFile = /\/assets\/BoardPage-[^/]+\.js$/
const scheduleFile = /\/assets\/SchedulePage-[^/]+\.js$/

function requestsOf(page: Page) {
  const urls: string[] = []
  page.on('request', (request) => urls.push(request.url()))
  return (file: RegExp) => urls.filter((url) => file.test(url))
}

async function signIn(context: BrowserContext) {
  expect(token, 'run through scripts/ci-map-check.sh').not.toBe('')
  await context.addCookies([{ name: 'tb_session', value: token, url: origin }])
}

const tripCard = (page: Page) =>
  page.getByRole('link', { name: /Japan 2026/ }).first()

test('T-74-03 /login loads no board or schedule file', async ({ page }) => {
  const requested = requestsOf(page)
  await page.goto('/login')
  await expect(
    page.getByRole('link', { name: 'Continue with Discord' }),
  ).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(requested(/\/assets\/index-[^/]+\.js$/)).not.toEqual([])
  expect(requested(boardFile)).toEqual([])
  expect(requested(scheduleFile)).toEqual([])
})

test('T-74-03 the trip list loads the board file without a click', async ({
  context,
  page,
}) => {
  await signIn(context)
  const requested = requestsOf(page)
  await page.goto('/trips')
  await expect(tripCard(page)).toBeVisible()
  await expect.poll(() => requested(boardFile).length).toBe(1)
})

test('T-74-03 with low data the board file waits until a trip is opened', async ({
  context,
  page,
}) => {
  await signIn(context)
  await page.addInitScript(() => localStorage.setItem('dataSaver', 'on'))
  const requested = requestsOf(page)
  await page.goto('/trips')
  await expect(tripCard(page)).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(requested(boardFile)).toEqual([])

  await tripCard(page).click()
  await expect.poll(() => requested(boardFile).length).toBe(1)
  await expect(page.getByTestId('map-gate')).toBeVisible()
  expect(requested(scheduleFile)).toEqual([])
})

test('T-74-03 a trip address loads the board file before the trip data is here', async ({
  context,
  page,
}) => {
  await signIn(context)
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route(/\/api\/trips\/[^/]+$/, async (route) => {
    await held
    await route.continue()
  })
  const requested = requestsOf(page)
  await page.goto('/trips/10000000-0000-0000-0000-000000000001')
  await expect.poll(() => requested(boardFile).length).toBe(1)
  await expect(page.getByTestId('page-loading')).toBeVisible()
  answer()
  await expect(page.getByTestId('page-loading')).toHaveCount(0)
})
