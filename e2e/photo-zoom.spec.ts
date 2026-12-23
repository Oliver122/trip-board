import { expect, test, type Page } from './fixtures'
import { freshUser } from './low-data'
import { largeJpeg, uploadOriginal } from './originals'
import { createTrip, deleteTrip, login, setLocale } from './photobook'

test('T-67-11 the zoom file is requested at the first zoom, takes over in place, moves with drag and arrows, and Next starts at fit', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, freshUser())
  await setLocale(page, 'en')
  const tripId = await createTrip(page, `Zoom ${Date.now()}`)
  try {
    const at = (time: string) => ({
      takenAt: `2026-04-13T${time}:00`,
      lat: '35.6582',
      lng: '139.7022',
    })
    const file = await largeJpeg(page)
    const path = `/api/trips/${tripId}/photos` as const
    const first = await uploadOriginal(page, path, file, at('10:00'))
    const second = await uploadOriginal(page, path, file, at('11:00'))
    // a photo whose zoom file never arrived, so the browser has no copy of it
    const third = await uploadOriginal(page, path, file, at('12:00'))

    const zoomRequests: string[] = []
    page.on('request', (request) => {
      if (/\/images\/[^/]+\/zoom/.test(request.url())) {
        zoomRequests.push(request.url())
      }
    })
    // the zoom file waits until the test lets it through
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(`**/images/${first}/zoom*`, async (route) => {
      await held
      await route.continue()
    })

    await page.goto(`/trips/${tripId}/photos`)
    await page.getByTestId(`book-photo-${first}`).click()
    const viewer = page.getByTestId('photo-lightbox')
    const stage = viewer.getByTestId('zoom-stage')
    const shown = viewer.getByTestId('viewer-photo')
    const zoomIn = viewer.getByTestId('viewer-zoom-in')
    const zoomOut = viewer.getByTestId('viewer-zoom-out')
    await expect(shown).toBeVisible()
    await expect(zoomOut).toBeDisabled()
    await expect(zoomIn).toBeEnabled()
    const fit = await percent(page)
    await expect(viewer.getByTestId('viewer-zoom-level')).toHaveText(`${fit} %`)
    await page.waitForTimeout(500)
    expect(zoomRequests).toEqual([])

    // buttons: the 2048 px file stays, with a progress sign
    await zoomIn.click()
    await expect.poll(() => percent(page)).toBeGreaterThan(fit)
    await expect(viewer.getByTestId('zoom-progress')).toBeVisible()
    await expect(shown).not.toHaveAttribute('data-zoom-file', 'true')
    const before = (await shown.boundingBox())!
    release()
    await expect(shown).toHaveAttribute('data-zoom-file', 'true')
    await expect(viewer.getByTestId('zoom-progress')).toHaveCount(0)
    const after = (await shown.boundingBox())!
    for (const side of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(after[side] - before[side])).toBeLessThan(2)
    }
    await zoomOut.click()
    await expect.poll(() => percent(page)).toBe(fit)

    // wheel around the pointer
    await stage.hover()
    await page.mouse.wheel(0, -300)
    await expect.poll(() => percent(page)).toBeGreaterThan(fit)

    // keys
    await page.keyboard.press('0')
    await expect.poll(() => percent(page)).toBe(fit)
    await page.keyboard.press('+')
    await expect.poll(() => percent(page)).toBeGreaterThan(fit)
    await page.keyboard.press('-')
    await expect.poll(() => percent(page)).toBe(fit)

    // double click: fit and 100 %
    await stage.dblclick()
    await expect.poll(() => percent(page)).toBe(100)
    await expect(zoomIn).toBeDisabled()

    // dragging and arrow keys move the photo, and never change it
    const counter = viewer.getByTestId('viewer-counter')
    const box = (await stage.boundingBox())!
    const x = await offset(page)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, {
      steps: 5,
    })
    await page.mouse.up()
    await expect.poll(() => offset(page)).toBeGreaterThan(x)
    const dragged = await offset(page)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => offset(page)).toBeLessThan(dragged)
    await expect(counter).toHaveText('1 / 3')

    await viewer.getByTestId('viewer-next').click()
    await expect(counter).toHaveText('2 / 3')
    await expect(shown).toHaveAttribute(
      'src',
      new RegExp(`/images/${second}/file`),
    )
    await expect(zoomOut).toBeDisabled()
    await expect.poll(() => percent(page)).toBe(fit)
    expect(zoomRequests.filter((url) => url.includes(second))).toEqual([])

    // an expired URL is renewed once without a message
    let refused = 0
    await page.route(`**/images/${second}/zoom*`, (route) => {
      refused += 1
      return refused === 1
        ? route.fulfill({ status: 403, json: { error: 'forbidden' } })
        : route.continue()
    })
    await zoomIn.click()
    await expect(shown).toHaveAttribute('data-zoom-file', 'true')
    await expect(viewer.getByTestId('zoom-detail-failed')).toHaveCount(0)
    expect(refused).toBe(2)

    // a request that keeps failing shows the message, and Retry works
    await page.route(`**/images/${third}/zoom*`, (route) =>
      route.fulfill({ status: 500 }),
    )
    await viewer.getByTestId('viewer-next').click()
    await expect(counter).toHaveText('3 / 3')
    await zoomIn.click()
    await expect(viewer.getByTestId('zoom-detail-failed')).toContainText(
      'Full detail could not be loaded',
    )
    await zoomIn.click()
    await expect.poll(() => percent(page)).toBeGreaterThan(fit)
    await page.unroute(`**/images/${third}/zoom*`)
    await viewer.getByTestId('zoom-retry').click()
    await expect(shown).toHaveAttribute('data-zoom-file', 'true')
    await expect(viewer.getByTestId('zoom-detail-failed')).toHaveCount(0)
  } finally {
    await deleteTrip(page, tripId)
  }
})

const stageValue = async (page: Page, name: string) =>
  Number(await page.getByTestId('zoom-stage').getAttribute(name))
const percent = (page: Page) => stageValue(page, 'data-zoom-percent')
const offset = (page: Page) => stageValue(page, 'data-zoom-x')
