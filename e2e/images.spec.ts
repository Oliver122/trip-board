import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
).toString('base64')

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
})

test('T-08-11 planner drops two images, sees progress, and opens the lightbox', async ({
  page,
}, testInfo) => {
  await login(page, '100000000000000002')
  await setLocale(page, 'en')
  const tripId = await createTrip(page, 'Photo drop')
  await createSpot(page, tripId, 'Temple')
  await page.goto(`/trips/${tripId}`)
  await page
    .getByTestId('spot-list')
    .getByRole('button', { name: /Temple/ })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Edit spot' })
  await expect(dialog).toBeVisible()
  await expect(page.getByTestId('quota-counter')).toBeVisible()
  const before = await page.getByTestId('quota-counter').innerText()

  const progress = page.getByRole('progressbar', { name: 'Uploading' })
  const seen = progress.waitFor({ state: 'visible' })
  await dropImages(page)
  await seen
  await expect(
    page.getByRole('button', { name: 'Photo', exact: true }),
  ).toHaveCount(2)
  await expect(page.getByTestId('quota-counter')).not.toHaveText(before)

  // The gallery renders its buttons again once the upload settles, and on
  // WebKit a click can land on the button that is replaced right after, so
  // click until the lightbox shows.
  const lightbox = page.getByTestId('photo-lightbox')
  await expect(async () => {
    if (await lightbox.isVisible()) return
    await page
      .getByRole('button', { name: 'Photo', exact: true })
      .first()
      .click()
    await expect(lightbox).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15_000 })
  await expect(lightbox.getByRole('img', { name: 'Photo' })).toBeVisible()

  await expectNoSeriousViolations(page, { include: '[role="dialog"]' })
  await testInfo.attach('gallery-1280', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })

  await page.goto('/account')
  await expect(page.getByRole('progressbar', { name: 'Storage' })).toBeVisible()
  await expect(page.getByTestId('account-quota')).toContainText('MB of')
  await testInfo.attach('account-1280', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })
  await page.setViewportSize({ width: 768, height: 1024 })
  await testInfo.attach('account-768', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })

  await api(page, 'DELETE', `/api/trips/${tripId}`)
})

test('T-08-12 a full quota disables the drop zone', async ({ page }) => {
  await page.route('**/api/me/quota', (route) =>
    route.fulfill({
      json: {
        usedImages: 100,
        maxImages: 100,
        usedBytes: 0,
        maxBytes: 209715200,
        maxFileBytes: 10485760,
      },
    }),
  )
  await login(page, '100000000000000002')
  await setLocale(page, 'en')
  const tripId = await createTrip(page, 'Quota full')
  await createSpot(page, tripId, 'Temple')
  await page.goto(`/trips/${tripId}`)
  await page
    .getByTestId('spot-list')
    .getByRole('button', { name: /Temple/ })
    .click()
  const drop = page.getByTestId('image-drop')
  await expect(drop).toHaveText('Image limit reached')
  await expect(drop).toHaveAttribute('aria-disabled', 'true')
  await expect(drop.locator('input')).toHaveCount(0)
})

async function dropImages(page: Page) {
  await page.evaluate((file) => {
    const zone = document.querySelector('[data-testid="image-drop"]')
    if (!(zone instanceof HTMLElement)) throw new Error('missing drop zone')
    const transfer = new DataTransfer()
    for (const name of ['one.png', 'two.png']) {
      const bytes = Uint8Array.from(atob(file), (char) => char.charCodeAt(0))
      transfer.items.add(new File([bytes], name, { type: 'image/png' }))
    }
    zone.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    )
  }, png)
}

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
}

async function setLocale(page: Page, locale: 'en' | 'de') {
  await api(page, 'PATCH', '/api/me', { data: { locale } })
}

async function createTrip(page: Page, name: string) {
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  return trip.id
}

async function createSpot(page: Page, tripId: string, title: string) {
  await api(page, 'POST', `/api/trips/${tripId}/spots`, {
    data: {
      title,
      lat: 35.01,
      lng: 135.76,
      baseCategory: 'maybe',
      address: 'Kyoto',
    },
  })
}
