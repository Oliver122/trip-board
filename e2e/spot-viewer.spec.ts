import { readFile } from 'node:fs/promises'
import { api, apiResponse } from './api'
import { expect, test, type Page } from './fixtures'
import { largeJpeg, uploadOriginal } from './originals'
import {
  aiko,
  japan,
  login,
  photoList,
  photosUrl,
  setLocale,
  sven,
} from './photobook'

const commons = 'File:Kinkaku-ji Golden Pavilion.jpg'

test('T-67-13 the spot gallery opens the shared viewer: both photos, the credit, zoom, delete, focus and the original download', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
  await setLocale(page, 'en')
  const title = `Viewer spot ${Date.now()}`
  const spot = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${japan}/spots`,
    { data: { title, lat: 35.0394, lng: 135.7292, baseCategory: 'maybe' } },
  )
  try {
    const file = await largeJpeg(page)
    const own = await uploadOriginal(page, `/api/spots/${spot.id}/images`, file)
    const { id: web } = await api<{ id: string }>(
      page,
      'POST',
      `/api/spots/${spot.id}/images/from-commons`,
      { data: { fileTitle: commons } },
    )

    // the Commons photo is not in the photobook
    const ids = (await photoList(page)).photos.map((item) => item.id)
    expect(ids).toContain(own)
    expect(ids).not.toContain(web)
    await page.goto(photosUrl)
    await expect(page.getByTestId(`book-photo-${own}`)).toBeVisible()
    await expect(page.getByTestId(`book-photo-${web}`)).toHaveCount(0)

    await openSpot(page, title)
    const viewer = page.getByTestId('photo-lightbox')
    const counter = viewer.getByTestId('viewer-counter')
    await thumbnail(page, own).click()
    await expect(counter).toHaveText('1 / 2')
    await expect(viewer.getByTestId('viewer-source')).toHaveCount(0)
    await expect(viewer.getByTestId('viewer-show-on-map')).toHaveCount(0)
    await expect(viewer.getByTestId('caption-edit')).toHaveCount(0)

    // the uploader downloads the original, byte for byte
    const link = viewer.getByTestId('viewer-download-original')
    await expect(link).toContainText('Download original (')
    const downloading = page.waitForEvent('download')
    await link.click()
    const download = await downloading
    expect((await readFile(await download.path())).equals(file)).toBe(true)

    await viewer.getByTestId('viewer-zoom-in').click()
    await expect(viewer.getByTestId('viewer-zoom-out')).toBeEnabled()
    await expect(viewer.getByTestId('viewer-photo')).toHaveAttribute(
      'data-zoom-file',
      'true',
    )

    await viewer.getByTestId('viewer-next').click()
    await expect(counter).toHaveText('2 / 2')
    await expect(
      viewer.getByRole('link', { name: /Wikimedia Commons/ }),
    ).toBeVisible()
    await expect(link).toHaveCount(0)

    // deleting asks first
    await viewer.getByTestId('lightbox-delete').click()
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    await page.getByTestId('confirm-cancel').click()
    await expect(counter).toHaveText('2 / 2')

    // closing focuses the thumbnail of the last viewed photo
    await page.keyboard.press('Escape')
    await expect(viewer).toHaveCount(0)
    await expect(thumbnail(page, web)).toBeFocused()

    await thumbnail(page, web).click()
    await viewer.getByTestId('lightbox-delete').click()
    await page.getByTestId('confirm-accept').click()
    await expect(counter).toHaveText('1 / 1')
    await page.keyboard.press('Escape')
    await expect(thumbnail(page, own)).toBeFocused()

    // another member has no download button
    const other = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    })
    try {
      await login(other, aiko)
      await setLocale(other, 'en')
      await openSpot(other, title)
      await thumbnail(other, own).click()
      await expect(other.getByTestId('viewer-photo')).toBeVisible()
      await expect(other.getByTestId('viewer-download-original')).toHaveCount(0)
    } finally {
      await other.close()
    }
  } finally {
    await apiResponse(page, 'DELETE', `/api/spots/${spot.id}`)
  }
})

const thumbnail = (page: Page, id: string) =>
  page.locator(`li[data-photo-id="${id}"] button`).first()

async function openSpot(page: Page, title: string) {
  await page.goto(`/trips/${japan}`)
  await page
    .getByTestId('spot-list')
    .getByRole('button', { name: new RegExp(title) })
    .click()
  await expect(page.getByRole('dialog', { name: 'Edit spot' })).toBeVisible()
}
