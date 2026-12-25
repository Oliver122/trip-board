import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

// T-55-04 runs against the real build on http://tripboard.test:<port>, which
// is not a secure context, like the deployed site: navigator.clipboard is
// missing, so only the text-field fallback can copy. No clipboard fake.
// Started by scripts/ci-map-check.sh.

const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:5180'
const token = process.env.MAP_CHECK_TOKEN || ''
const japan = '/trips/10000000-0000-0000-0000-000000000001'

// A real text field outside the app: whatever the keyboard pastes is what the
// clipboard holds.
async function pasteIntoField(page: Page): Promise<string> {
  await page.evaluate(() => {
    const field = document.createElement('textarea')
    field.id = 'paste-target'
    field.setAttribute('aria-label', 'paste target')
    field.style.cssText = 'position:fixed;bottom:0;left:0;width:300px'
    field.value = ''
    document.body.appendChild(field)
    field.focus()
  })
  await page.keyboard.press('Control+V')
  const value = await page.locator('#paste-target').inputValue()
  await page.evaluate(() => document.getElementById('paste-target')?.remove())
  return value
}

test.beforeEach(async ({ context }) => {
  expect(token, 'run through scripts/ci-map-check.sh').not.toBe('')
  await context.addCookies([{ name: 'tb_session', value: token, url: origin }])
})

test('T-55-04 copy buttons work on a page that is not a secure context', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.goto(`${origin}${japan}`)
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false)
  expect(await page.evaluate(() => 'clipboard' in navigator)).toBe(false)

  // Copy link: the invite is created through the dialog.
  await page.getByRole('button', { name: 'Members' }).click()
  const dialog = page.getByRole('dialog', { name: 'Members' })
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith('/invites'),
  )
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  const { code } = (await (await created).json()) as { code: string }
  // Not simply the first card: the database may hold older invites.
  const card = dialog.getByTestId('invite-card').filter({ hasText: code })
  const url = (await card.getByTestId('invite-url').innerText()).trim()
  expect(url).toBe(`${origin}/join/${code}`)
  await card.getByRole('button', { name: 'Copy link' }).click()
  await expect(card.getByRole('button', { name: 'Copied' })).toBeVisible()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  expect(await pasteIntoField(page)).toBe(url)
  await card.getByRole('button', { name: 'Revoke' }).click()
  await page.keyboard.press('Escape')

  // Copy address: the first spot that has one.
  const address = page.getByRole('button', { name: 'Copy address' }).first()
  if ((await address.count()) === 0) {
    await page
      .getByTestId('spot-list-items')
      .getByRole('button')
      .first()
      .click()
  }
  await expect(address).toBeVisible()
  await address.click()
  await expect(
    page.getByRole('button', { name: 'Copied' }).first(),
  ).toBeVisible()
  // The panel's address field holds the text that must be on the clipboard.
  const shown = await page.getByLabel('Address').first().inputValue()
  expect(shown.length).toBeGreaterThan(0)
  expect(await pasteIntoField(page)).toBe(shown)

  // The bookmarklet's Copy.
  await page.goto(`${origin}/account`)
  const section = page.getByTestId('google-maps-section')
  const bookmarklet = section.getByTestId('bookmarklet')
  // The href is set in an effect after the link renders (React 19 refuses
  // javascript: URLs), so wait for it instead of reading it straight away.
  await expect(bookmarklet).toHaveAttribute('href', /^javascript:/)
  const href = await bookmarklet.getAttribute('href')
  await section.getByRole('button', { name: 'Copy' }).click()
  await expect(section.getByRole('status')).toHaveText('Copied')
  expect(await pasteIntoField(page)).toBe(href)
})
