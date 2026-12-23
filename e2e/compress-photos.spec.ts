import { api } from './api'
import { expect, test, type Page } from './fixtures'
import { waitForMap } from './map'
import { createTrip, fixture, login, setLocale } from './photobook'

type Stored = { original: { bytes: number } | null }

test.beforeEach(async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 1280, height: 800 })
})

/** A user of its own: the setting would change the uploads of other specs. */
async function newUser(page: Page) {
  const random = Math.floor(Math.random() * 1_000_000)
  await login(page, `67${Date.now()}${random}`)
  await setLocale(page, 'en')
}

const settingSwitch = (page: Page) =>
  page.getByTestId('compress-photos-setting')

async function expectSettingOn(page: Page) {
  await page.goto('/account')
  await expect(settingSwitch(page)).toHaveAttribute('aria-checked', 'true')
}

/** Holds the uploads to this path until `release` is called. */
async function holdUploads(page: Page, path: string) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(path, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await released
    await route.fallback()
  })
  return () => release()
}

async function spotImages(page: Page, spotId: string) {
  const body = await api<{ images: Stored[] }>(
    page,
    'GET',
    `/api/spots/${spotId}/images`,
  )
  return body.images
}

async function createSpot(page: Page, tripId: string, title: string) {
  const spot = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/spots`,
    {
      data: {
        title,
        lat: 35.01,
        lng: 135.76,
        baseCategory: 'maybe',
        address: 'Kyoto',
      },
    },
  )
  return spot.id
}

test('T-67-18 the setting is on at first, off survives a reload, a failed save turns back', async ({
  page,
}) => {
  await newUser(page)
  await expectSettingOn(page)

  await settingSwitch(page).click()
  await expect(settingSwitch(page)).toHaveAttribute('aria-checked', 'false')
  await expect
    .poll(async () => {
      const me = await api<{ compressPhotos: boolean }>(page, 'GET', '/api/me')
      return me.compressPhotos
    })
    .toBe(false)
  await page.reload()
  await expect(settingSwitch(page)).toHaveAttribute('aria-checked', 'false')

  await page.route('**/api/me', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, json: { error: 'internal' } })
      : route.fallback(),
  )
  await settingSwitch(page).click()
  await expect(page.getByTestId('toast')).toContainText(
    'The setting could not be saved.',
  )
  await expect(settingSwitch(page)).toHaveAttribute('aria-checked', 'false')
})

test('T-67-18 the review dialog switch uploads originals and keeps the setting', async ({
  page,
}) => {
  await newUser(page)
  const tripId = await createTrip(page, `Compress review ${Date.now()}`)
  await page.goto(`/trips/${tripId}/photos`)
  const input = page.getByTestId('photo-file-input')
  const review = page.getByTestId('upload-review')
  const toggle = review.getByTestId('compress-switch')

  await input.setInputFiles(fixture('gps-shibuya.jpg'))
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(review.getByTestId('compress-switch-size')).toHaveCount(0)
  await toggle.click()
  await expect(review.getByTestId('compress-switch-size')).toContainText(
    'Originals:',
  )
  const release = await holdUploads(page, `**/api/trips/${tripId}/photos`)
  await page.getByTestId('upload-start').click()
  await expect(toggle).toBeDisabled()
  release()
  await expect(review).toHaveCount(0)

  const list = await api<{ photos: Stored[] }>(
    page,
    'GET',
    `/api/trips/${tripId}/photos`,
  )
  expect(list.photos).toHaveLength(1)
  expect(list.photos[0]?.original).not.toBeNull()

  await input.setInputFiles(fixture('no-gps.png'))
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expectSettingOn(page)
})

test('T-67-18 the gallery has the same switch', async ({ page }) => {
  await newUser(page)
  const tripId = await createTrip(page, `Compress gallery ${Date.now()}`)
  const spotId = await createSpot(page, tripId, 'Kiyomizu')
  await page.goto(`/trips/${tripId}`)
  await waitForMap(page)
  const open = () =>
    page
      .getByTestId('spot-list')
      .getByRole('button', { name: /Kiyomizu/ })
      .click()
  await open()
  const toggle = page.getByTestId('gallery-compress')
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()

  const release = await holdUploads(page, `**/api/spots/${spotId}/images`)
  await page
    .getByTestId('image-drop')
    .locator('input[type="file"]')
    .setInputFiles(fixture('gps-shibuya.jpg'))
  await expect(toggle).toBeDisabled()
  release()
  await expect(toggle).toBeEnabled()
  await expect.poll(async () => (await spotImages(page, spotId)).length).toBe(1)
  expect((await spotImages(page, spotId))[0]?.original).not.toBeNull()

  await page.reload()
  await waitForMap(page)
  if (!(await toggle.isVisible())) await open()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expectSettingOn(page)
})

test('T-67-18 add mode has the same switch', async ({ page }) => {
  await page.route('**/api/geocode/search**', (route) =>
    route.fulfill({
      json: { results: [{ label: 'Kyoto, Japan', lat: 35.01, lng: 135.76 }] },
    }),
  )
  await page.route('**/api/geocode/reverse**', (route) =>
    route.fulfill({ json: { label: 'Kyoto, Japan', lat: 35.01, lng: 135.76 } }),
  )
  await newUser(page)
  const tripId = await createTrip(page, `Compress add ${Date.now()}`)
  await page.goto(`/trips/${tripId}`)
  await waitForMap(page)
  const startDraft = async () => {
    await page.getByTestId('add-new').click()
    await page.getByRole('combobox', { name: 'Address' }).fill('kyoto')
    await page.getByRole('option', { name: /Kyoto/ }).click()
    await page.getByLabel('Title').fill('Nijo')
  }
  await startDraft()
  const dialog = page.getByRole('dialog', { name: 'New spot' })
  const toggle = dialog.getByTestId('draft-compress-switch')
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  await dialog
    .getByTestId('draft-image-drop')
    .locator('input[type="file"]')
    .setInputFiles(fixture('gps-shibuya.jpg'))
  await expect(dialog.getByTestId('draft-compress-switch-size')).toContainText(
    'Originals:',
  )
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const spots = await api<{ spots: { id: string }[] }>(
    page,
    'GET',
    `/api/trips/${tripId}/spots`,
  )
  const spotId = spots.spots[0]!.id
  await expect.poll(async () => (await spotImages(page, spotId)).length).toBe(1)
  expect((await spotImages(page, spotId))[0]?.original).not.toBeNull()

  await startDraft()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expectSettingOn(page)
})
