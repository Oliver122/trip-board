import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { apiResponse, testLogin } from './api'
import { showLocale } from './locale'

// Pages reload against a Vite dev server that other specs hit as well.
test.beforeEach(() => {
  test.slow()
})

const sven = { discordId: '100000000000000001', username: 'sven' }
const aiko = { discordId: '100000000000000002', username: 'aiko' }
const tom = { discordId: '100000000000000003', username: 'tom' }

test('T-60-01 / leads to My trips, through the login when signed out', async ({
  page,
}) => {
  await showLocale(page, 'en')
  await page.goto('/')
  await expect(page).toHaveURL(/\/login\?next=%2Ftrips$/)
  await testLogin(page, sven.discordId)
  const next = new URL(page.url()).searchParams.get('next')!
  await page.goto(next)
  await expect(page).toHaveURL(/\/trips$/)

  await page.goto('/')
  await expect(page).toHaveURL(/\/trips$/)
  await expect(page.getByRole('heading', { name: 'My trips' })).toBeVisible()
  await expect(page.getByText(/api ok/i)).toHaveCount(0)

  await page.goto('/no-such-page')
  await page
    .getByTestId('not-found')
    .getByRole('link', { name: 'Back home' })
    .click()
  await expect(page).toHaveURL(/\/trips$/)
})

const words = {
  en: {
    title: 'Discord notifications',
    messages: 'Messages A DM for new comments and updates in my trips',
    mentions: (name: string) => `Mentions A DM when someone writes @${name}`,
    help: 'You need to share a Discord server with the Trip Board bot.',
    unavailable: 'Discord notifications are not set up on this server.',
    saveError: 'The setting could not be saved. Please try again.',
  },
  de: {
    title: 'Discord-Benachrichtigungen',
    messages:
      'Nachrichten Eine DM bei neuen Kommentaren und Updates in meinen Reisen',
    mentions: (name: string) =>
      `Erwähnungen Eine DM, wenn jemand @${name} schreibt`,
    help: 'Dafür musst du einen Discord-Server mit dem Trip-Board-Bot teilen.',
    unavailable:
      'Discord-Benachrichtigungen sind auf diesem Server nicht eingerichtet.',
    saveError:
      'Die Einstellung konnte nicht gespeichert werden. Bitte versuch es erneut.',
  },
}

/** The e2e API has no bot token: this page is told that there is one. */
async function withBot(page: Page, locale: 'en' | 'de') {
  await page.route('**/api/me', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    const user = (await response.json()) as Record<string, unknown>
    await route.fulfill({
      response,
      json: { ...user, locale, discordNotificationsAvailable: true },
    })
  })
}

async function reset(page: Page) {
  const response = await apiResponse(page, 'PATCH', '/api/me', {
    data: { notifyMessages: false, notifyMentions: false },
  })
  expect(response.status()).toBe(200)
}

for (const locale of ['en', 'de'] as const) {
  test(`T-60-04 the Discord switches save, revert and can be unavailable (${locale})`, async ({
    page,
    browserName,
  }) => {
    // The browser projects run side by side on one database, and en and de
    // must not share a user either.
    const users = { chromium: tom, firefox: aiko, webkit: sven }
    const others = { chromium: aiko, firefox: sven, webkit: tom }
    const user = (locale === 'en' ? users : others)[browserName]
    const text = words[locale]

    await page.goto('/login')
    await testLogin(page, user.discordId)
    await reset(page)

    // Token unset: the API's own answer.
    await showLocale(page, locale)
    await page.goto('/account')
    const section = page.getByTestId('discord-notifications')
    const messages = section.getByRole('switch', { name: text.messages })
    const mentions = section.getByRole('switch', {
      name: text.mentions(user.username),
    })
    await expect(
      section.getByRole('heading', { name: text.title }),
    ).toBeVisible()
    await expect(messages).toBeDisabled()
    await expect(mentions).toBeDisabled()
    await expect(section.getByText(text.unavailable)).toBeVisible()
    await expect(section.getByText(text.help)).toHaveCount(0)

    await withBot(page, locale)
    await page.reload()
    await expect(section.getByText(text.help)).toBeVisible()
    await expect(messages).not.toBeChecked()
    await expect(mentions).not.toBeChecked()

    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/me') &&
        response.request().method() === 'PATCH',
    )
    await mentions.click()
    await expect(mentions).toBeChecked()
    expect((await saved).status()).toBe(200)
    await page.reload()
    await expect(mentions).toBeChecked()
    await expect(messages).not.toBeChecked()

    await reset(page)
    await page.reload()
    await expect(mentions).not.toBeChecked()

    // A failing save: held back first, so the optimistic state is visible.
    let fail = () => {}
    const failing = new Promise<void>((resolve) => (fail = resolve))
    await page.route('**/api/me', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback()
      await failing
      await route.fulfill({ status: 500, json: { error: 'internal' } })
    })
    await mentions.click()
    await expect(mentions).toBeChecked()
    fail()
    await expect(page.getByRole('alert')).toContainText(text.saveError)
    await expect(mentions).not.toBeChecked()
  })
}

for (const theme of ['light', 'dark'] as const) {
  test(`T-60-12 axe finds no serious issues on the Discord notification settings (${theme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.goto('/login')
    await testLogin(page, sven.discordId)
    const section = page.getByTestId('discord-notifications')

    await showLocale(page, 'en')
    await page.goto('/account')
    await expect(section.getByRole('switch').first()).toBeDisabled()
    await expectNoSeriousViolations(page, { label: `${theme} unavailable` })

    await withBot(page, 'en')
    await page.reload()
    await expect(section.getByRole('switch').first()).toBeEnabled()
    await expectNoSeriousViolations(page, { label: `${theme} available` })
  })
}
