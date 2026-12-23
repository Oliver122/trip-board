import { expect, test, type Locator } from './fixtures'
import { freshUser } from './low-data'
import { largeJpeg, uploadOriginal } from './originals'
import { createTrip, deleteTrip, login, setLocale } from './photobook'

for (const size of [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
]) {
  test(`T-67-12 full picture covers the window, fades its controls and Escape leaves it first, at ${size.width} px`, async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(size)
    await login(page, freshUser())
    await setLocale(page, 'en')
    const tripId = await createTrip(page, `Full picture ${Date.now()}`)
    try {
      const file = await largeJpeg(page)
      const path = `/api/trips/${tripId}/photos` as const
      const first = await uploadOriginal(page, path, file, {
        takenAt: '2026-04-13T10:00:00',
      })
      await uploadOriginal(page, path, file, {
        takenAt: '2026-04-13T11:00:00',
      })

      await page.goto(`/trips/${tripId}/photos`)
      await page.getByTestId(`book-photo-${first}`).click()
      const viewer = page.getByTestId('photo-lightbox')
      const area = viewer.getByTestId('viewer-photo-area')
      const toggle = viewer.getByTestId('viewer-full-picture')
      const close = viewer.getByRole('button', { name: 'Close' })
      const controls = [
        close,
        viewer.getByTestId('viewer-previous'),
        viewer.getByTestId('viewer-next'),
        viewer.getByTestId('viewer-zoom-in').locator('..'),
      ]
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')

      // the key
      await page.keyboard.press('f')
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await expect(toggle).toHaveAccessibleName('Exit full picture')
      await expect
        .poll(() => area.boundingBox())
        .toEqual({ x: 0, y: 0, ...size })
      await expect(viewer.getByTestId('lightbox-time')).toHaveCount(0)
      await expect(viewer.getByRole('heading')).toHaveCount(0)
      await expect(viewer.getByTestId('viewer-counter')).toBeHidden()
      await opacity(controls, '0')
      await page.mouse.move(size.width / 2, size.height / 2)
      await opacity(controls, '1')

      // a focused control never fades
      await close.focus()
      await page.waitForTimeout(4000)
      await opacity(controls, '1')

      // the mode survives Next
      await viewer.getByTestId('viewer-next').click()
      await expect(viewer.getByTestId('viewer-counter')).toHaveText('2 / 2')
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await opacity(controls, '0')
      // a key brings them back
      await page.keyboard.press('ArrowLeft')
      await opacity(controls, '1')

      await page.keyboard.press('Escape')
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await expect(viewer.getByTestId('lightbox-time')).toBeVisible()

      // the button, with the pointer
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'true')
      await opacity(controls, '0')
      await page.mouse.move(size.width / 3, size.height / 2)
      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await toggle.click()

      await page.keyboard.press('Escape')
      await expect(toggle).toHaveAttribute('aria-pressed', 'false')
      await page.keyboard.press('Escape')
      await expect(viewer).toHaveCount(0)
    } finally {
      await deleteTrip(page, tripId)
    }
  })
}

async function opacity(controls: Locator[], value: '0' | '1') {
  // shown is 1, or 0.4 for a disabled *Previous* or *Next*
  const expected = value === '0' ? '0' : /^(1|0\.4)$/
  for (const control of controls) {
    await expect(control).toHaveCSS('opacity', expected, { timeout: 6000 })
  }
}
