import type { Browser } from '@playwright/test'
import { api, testLogin } from './api'
import { expectNoSeriousViolations } from './a11y'
import { expect, test, type Page } from './fixtures'

const sven = '100000000000000001'
const tom = '100000000000000003'

test('T-83-04 two members vote and both see 2, without a banner over an unsaved edit', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000)
  const { guest, tripId, close } = await pair(browser, page)
  await createSpot(page, tripId, 'Alpha')
  const wanted = await createSpot(page, tripId, 'Zulu')
  await page.goto(`/trips/${tripId}`)
  await guest.goto(`/trips/${tripId}`)
  await page.getByTestId(`card-${wanted}`).click()
  await guest.getByTestId(`card-${wanted}`).click()
  await expect(voteButton(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(voteMark(page, wanted)).toHaveCount(0)

  // Sven votes and starts an edit; Tom, a visitor, votes meanwhile.
  await voteButton(page).click()
  await expect(voteButton(page)).toHaveAttribute('aria-pressed', 'true')
  await titleField(page).fill('Unsaved title')
  await expect(guest.getByTestId('vote-count')).toHaveText('1')
  await voteButton(guest).click()

  for (const member of [page, guest]) {
    await expect(member.getByTestId('vote-count')).toHaveText('2')
    await expect(
      member.getByRole('list', { name: '2 want to go' }).getByRole('listitem'),
    ).toHaveCount(2)
    await expect(voteMark(member, wanted)).toHaveAccessibleName('2 want to go')
  }
  await expect(titleField(page)).toHaveValue('Unsaved title')
  await expect(page.getByTestId('live-banner')).toHaveCount(0)

  // *Most wanted* puts it first, and the choice is in the URL.
  await guest.getByRole('button', { name: 'Close' }).first().click()
  await guest.getByRole('button', { name: 'Sort' }).click()
  await guest.getByRole('radio', { name: 'Most wanted' }).check()
  await expect(guest).toHaveURL(/[?&]sort=votes/)
  await expect.poll(() => cardIds(guest)).toEqual([wanted, expect.any(String)])
  await close()
})

test('T-83-05 a failed vote returns to the old state and shows a toast', async ({
  page,
}) => {
  await signIn(page, sven)
  const tripId = await createTrip(page)
  const spotId = await createSpot(page, tripId, 'Alpha')
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(`**/api/spots/${spotId}/vote`, async (route) => {
    await held
    await route.fulfill({ status: 500, json: { error: 'internal' } })
  })
  await page.goto(`/trips/${tripId}`)
  await page.getByTestId(`card-${spotId}`).click()
  await voteButton(page).click()
  await expect(voteButton(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('vote-count')).toHaveText('1')

  release()
  await expect(page.getByTestId('toast')).toHaveText(
    /Your vote could not be saved/,
  )
  await expect(voteButton(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('vote-count')).toHaveCount(0)
  await expect(voteMark(page, spotId)).toHaveCount(0)
})

for (const theme of ['light', 'dark'] as const) {
  test(`T-83-06 the vote button and the list have no serious issues (${theme})`, async ({
    page,
  }, testInfo) => {
    await page.addInitScript((value) => {
      try {
        localStorage.setItem('theme', value)
      } catch {
        // storage blocked
      }
    }, theme)
    await signIn(page, sven)
    const tripId = await createTrip(page)
    const spotId = await createSpot(page, tripId, 'Alpha')
    await api(page, 'PUT', `/api/spots/${spotId}/vote`)
    for (const width of [1280, 768]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`/trips/${tripId}`)
      await expect(voteMark(page, spotId)).toHaveAccessibleName('1 wants to go')
      await expectNoSeriousViolations(page, `list ${theme} ${width}`)
      await page.getByTestId(`card-${spotId}`).click()
      await expect(
        page.getByRole('button', { name: 'I want to go', pressed: true }),
      ).toBeVisible()
      await expect(page.getByTestId('voters')).toContainText(/sven/i)
      await expectNoSeriousViolations(page, `panel ${theme} ${width}`)
      await testInfo.attach(`votes-${theme}-${width}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      })
    }
  })
}

function voteButton(page: Page) {
  return page.getByRole('button', { name: 'I want to go' })
}

function voteMark(page: Page, spotId: string) {
  return page.getByTestId(`card-${spotId}`).getByTestId('vote-mark')
}

function titleField(page: Page) {
  return page.getByRole('textbox', { name: 'Title', exact: true })
}

async function cardIds(page: Page): Promise<string[]> {
  const cards = page.locator('button[data-testid^="card-"]')
  const ids = await cards.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('data-testid') ?? ''),
  )
  return ids.map((id) => id.replace('card-', ''))
}

/** Sven's page and a second browser context where Tom is a visitor. */
async function pair(browser: Browser, page: Page) {
  await signIn(page, sven)
  const tripId = await createTrip(page)
  const invite = await api<{ code: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/invites`,
    { data: { role: 'visitor' } },
  )
  const context = await browser.newContext()
  const guest = await context.newPage()
  await signIn(guest, tom)
  await api(guest, 'POST', `/api/join/${encodeURIComponent(invite.code)}`)
  return { guest, tripId, close: () => context.close() }
}

async function signIn(page: Page, discordId: string) {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await testLogin(page, discordId)
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
}

async function createTrip(page: Page): Promise<string> {
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name: `Votes ${Date.now()}`,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  return trip.id
}

async function createSpot(
  page: Page,
  tripId: string,
  title: string,
): Promise<string> {
  const spot = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/spots`,
    {
      data: {
        title,
        lat: 35.68,
        lng: 139.76,
        category: 'maybe',
        address: 'Tokyo',
      },
    },
  )
  return spot.id
}
