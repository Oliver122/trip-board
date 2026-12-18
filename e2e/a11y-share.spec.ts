import { api, testLogin } from './api'
import { expectNoSeriousViolations } from './a11y'
import { expect, test, type Page } from './fixtures'

// T-33-10: /share and the account page section, in both themes.
for (const theme of ['light', 'dark'] as const) {
  test(`T-33-10 /share and the account section have no serious issues (${theme})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.addInitScript((value) => {
      try {
        localStorage.setItem('theme', value)
      } catch {
        // storage blocked
      }
    }, theme)
    await login(page, '100000000000000002')
    await setLocale(page, 'en')

    await page.goto(
      '/share?url=' + encodeURIComponent('https://maps.app.goo.gl/abc'),
    )
    await expect(page.getByRole('radio').first()).toBeVisible()
    await expect(page.locator('html')).toHaveClass(
      theme === 'dark' ? /dark/ : /^(?!.*dark).*$/,
    )
    await expectNoSeriousViolations(page, `share ${theme}`)

    await page.goto('/account')
    const section = page.getByRole('region', {
      name: 'Google Maps',
      exact: true,
    })
    await expect(section).toBeVisible()
    await expectNoSeriousViolations(page, {
      include: '[data-testid="google-maps-section"]',
      label: `account ${theme}`,
    })
  })
}

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
}

async function setLocale(page: Page, locale: 'en' | 'de') {
  await api(page, 'PATCH', '/api/me', { data: { locale } })
}
