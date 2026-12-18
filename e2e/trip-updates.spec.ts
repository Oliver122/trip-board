import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from './fixtures'
import { showLocale } from './locale'

test.describe.configure({ mode: 'serial' })

// A trip of its own, mirroring Japan 2026: Sven owns, Aiko plans, Tom visits.
const tripName = `Updates e2e ${Date.now().toString(36)}`
const spotTitle = `Mentions ${Date.now().toString(36)}`
const svenId = '100000000000000001'
const aikoId = '100000000000000002'
const tomId = '100000000000000003'
let tripId = ''

test.beforeAll(async ({ browser }) => {
  const sven = await session(browser, svenId)
  const post = <T>(path: string, data: unknown) =>
    api<T>(sven.page, 'POST', path, { data })
  const trip = await post<{ id: string }>('/api/trips', {
    name: tripName,
    timezone: 'Asia/Tokyo',
    region: {
      bbox: { minLng: 122.94, minLat: 24.4, maxLng: 145.82, maxLat: 45.55 },
    },
  })
  tripId = trip.id
  for (const [discordId, role] of [
    [aikoId, 'planner'],
    [tomId, 'visitor'],
  ] as const) {
    const invite = await post<{ code: string }>(
      `/api/trips/${tripId}/invites`,
      { role },
    )
    const member = await session(browser, discordId)
    await api(member.page, 'POST', `/api/join/${invite.code}`)
    await member.context.close()
  }
  await post(`/api/trips/${tripId}/spots`, {
    title: spotTitle,
    lng: 139.7,
    lat: 35.66,
    baseCategory: 'maybe',
    address: 'Tokyo',
  })
  await sven.context.close()
})

test('T-60-11 a planner sends an update with a mention and a visitor sees it live', async ({
  browser,
}) => {
  const tom = await session(browser, tomId)
  await tom.page.goto(`/trips/${tripId}?news=1`)
  const theirs = tom.page.getByRole('dialog').getByTestId('news-updates')
  await expect(theirs.getByTestId('updates-empty')).toBeVisible()
  await expect(theirs.getByRole('textbox')).toHaveCount(0)
  await expect(theirs.getByText(/^(Send update|Update senden)$/)).toHaveCount(0)
  await expect(tom.page).toHaveURL(new RegExp(`/trips/${tripId}$`))

  const aiko = await session(browser, aikoId)
  await aiko.page.goto(`/trips/${tripId}`)
  await aiko.page.getByTestId('news-button').click()
  const mine = aiko.page.getByRole('dialog').getByTestId('news-updates')
  const field = mine.getByRole('textbox')
  await field.pressSequentially('Booked, @')
  const list = mine.getByRole('listbox')
  await expect(list.getByRole('option')).toHaveCount(2)
  const tomOption = list.getByRole('option', { name: /@tom/ })
  // Arrow down until tom is the active one: the member order is the API's.
  if ((await tomOption.getAttribute('aria-selected')) !== 'true') {
    await field.press('ArrowDown')
  }
  await expect(tomOption).toHaveAttribute('aria-selected', 'true')
  await field.press('Enter')
  await expect(field).toHaveValue('Booked, @tom ')

  // Escape closes the list and leaves the panel open.
  await field.pressSequentially('@')
  await expect(list).toBeVisible()
  await field.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(aiko.page.getByRole('dialog')).toBeVisible()
  await field.press('Backspace')

  await mine.getByRole('button', { name: /^(Send|Senden)$/ }).click()
  await expect(mine.getByTestId('update').first()).toContainText('Booked, @tom')
  await expect(mine.getByTestId('mention')).toHaveText('@tom')
  await expect(theirs.getByTestId('update')).toContainText('Booked, @tom', {
    timeout: 10_000,
  })
  await expect(theirs.getByTestId('mention')).toHaveText('@tom')
  await aiko.context.close()
  await tom.context.close()
})

test('T-60-11 Tab inserts a mention in a spot comment, an address opens no list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await signIn(page, aikoId)
  await openSpot(page)
  const discussion = page.getByTestId('discussion')
  const field = discussion.getByRole('textbox')
  await field.pressSequentially('mail@tom.dev')
  await expect(discussion.getByRole('listbox')).toHaveCount(0)
  await field.fill('')
  await field.pressSequentially('@to')
  await expect(discussion.getByRole('option')).toHaveCount(1)
  await field.press('Tab')
  await expect(field).toHaveValue('@tom ')
  await expect(field).toBeFocused()
  await field.press('ControlOrMeta+Enter')
  await expect(discussion.getByTestId('mention')).toHaveText('@tom')
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`T-60-12 News updates and the mention list pass axe, ${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme })
    await page.setViewportSize({ width: 1280, height: 800 })
    await signIn(page, aikoId)
    await page.goto(`/trips/${tripId}?news=1`)
    const updates = page.getByTestId('news-updates')
    await expect(updates.getByTestId('update').first()).toBeVisible()
    await updates.getByRole('textbox').pressSequentially('@')
    await expect(updates.getByRole('listbox')).toBeVisible()
    await expectNoSeriousViolations(page, `news updates ${colorScheme}`)

    await openSpot(page)
    const discussion = page.getByTestId('discussion')
    await discussion.getByRole('textbox').pressSequentially('@')
    await expect(discussion.getByRole('listbox')).toBeVisible()
    await expectNoSeriousViolations(page, `comment mentions ${colorScheme}`)
  })
}

async function session(
  browser: Browser,
  discordId: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  const page = await context.newPage()
  await signIn(page, discordId)
  return { context, page }
}

async function signIn(page: Page, discordId: string) {
  await testLogin(page, discordId)
  await showLocale(page, 'en')
}

async function openSpot(page: Page) {
  await page.goto(`/trips/${tripId}`)
  await page
    .getByTestId('spot-list')
    .getByRole('button', { name: new RegExp(spotTitle) })
    .click()
  await expect(page.getByTestId('discussion')).toBeVisible()
}
