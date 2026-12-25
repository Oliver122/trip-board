import { expectNoSeriousViolations } from './a11y'
import { api } from './api'
import { expect, test } from './fixtures'
import { setTheme } from './helpers/theme'
import { freshUser } from './low-data'
import { largeJpeg, uploadOriginal } from './originals'
import { createTrip, deleteTrip, login, setLocale } from './photobook'

const names = {
  en: {
    controls: [
      'Close',
      'Previous',
      'Next',
      'Zoom in',
      'Zoom out',
      'Full picture',
    ],
    exit: 'Exit full picture',
  },
  de: {
    controls: [
      'Schließen',
      'Zurück',
      'Weiter',
      'Vergrößern',
      'Verkleinern',
      'Ganzes Bild',
    ],
    exit: 'Ganzes Bild beenden',
  },
}

test('T-67-15 axe finds no serious issues on the gallery viewer, zoomed and in full picture, in light and dark, with named controls in en and de', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, freshUser())
  await setLocale(page, 'en')
  const tripId = await createTrip(page, `Viewer a11y ${Date.now()}`)
  try {
    const spot = await api<{ id: string }>(
      page,
      'POST',
      `/api/trips/${tripId}/spots`,
      {
        data: {
          title: 'Kinkaku-ji',
          lat: 35.0394,
          lng: 135.7292,
          baseCategory: 'maybe',
        },
      },
    )
    const file = await largeJpeg(page)
    const path = `/api/spots/${spot.id}/images` as const
    const first = await uploadOriginal(page, path, file)
    await uploadOriginal(page, path, file)

    for (const [locale, theme] of [
      ['en', 'light'],
      ['en', 'dark'],
      ['de', 'light'],
      ['de', 'dark'],
    ] as const) {
      await setLocale(page, locale)
      await page.goto(`/trips/${tripId}`)
      await setTheme(page, theme)
      await page
        .getByTestId('spot-list')
        .getByRole('button', { name: /Kinkaku-ji/ })
        .click()
      await page.locator(`li[data-photo-id="${first}"] button`).first().click()
      const viewer = page.getByTestId('photo-lightbox')
      await expect(viewer.getByTestId('viewer-photo')).toBeVisible()
      for (const name of names[locale].controls) {
        await expect(
          viewer.getByRole('button', { name, exact: true }),
        ).toHaveCount(1)
      }
      const check = (state: string) =>
        expectNoSeriousViolations(page, {
          include: '[data-testid="photo-lightbox"]',
          label: `${state} ${locale} ${theme}`,
        })
      await check('viewer')

      await viewer.getByTestId('viewer-zoom-in').click()
      await expect(viewer.getByTestId('viewer-zoom-said')).toHaveText(
        /^Zoom \d+ %$/,
      )
      await expect(viewer.getByTestId('viewer-zoom-said')).toHaveAttribute(
        'aria-live',
        'polite',
      )
      await expect(viewer.getByTestId('viewer-photo')).toHaveAttribute(
        'data-zoom-file',
        'true',
      )
      await check('zoomed')

      await page.keyboard.press('f')
      const exit = viewer.getByRole('button', { name: names[locale].exit })
      await expect(exit).toHaveAttribute('aria-pressed', 'true')
      // focused, so the controls do not fade under the check
      await exit.focus()
      await check('full picture')
    }
  } finally {
    await setLocale(page, 'en')
    await deleteTrip(page, tripId)
  }
})
