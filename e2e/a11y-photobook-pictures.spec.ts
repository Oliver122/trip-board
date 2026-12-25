import { expectNoSeriousViolations } from './a11y'
import { expect, test } from './fixtures'
import { waitForMap, waitForMapStill } from './map'
import { login, photosUrl, setLocale, tom } from './photobook'
import {
  allShots,
  pictureTotal,
  placedShots,
  routePhotos,
  shots,
} from './pictures'

for (const scheme of ['light', 'dark'] as const) {
  test(`T-57-10 axe finds no serious issues on the big pictures, their empty state and in low data (${scheme})`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await login(page, tom)
    await setLocale(page, 'en')
    const check = async (state: string) => {
      await testInfo.attach(`${state}-${scheme}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      })
      await expectNoSeriousViolations(page, `${state} ${scheme}`)
    }
    const open = async () => {
      await page.goto(`${photosUrl}?view=pictures`)
      await expect(page.locator('html')).toHaveClass(
        scheme === 'dark' ? /(^|\s)dark(\s|$)/ : /^(?!.*(^|\s)dark(\s|$)).*$/,
      )
    }

    await routePhotos(page, allShots)
    await open()
    await waitForMap(page)
    await expect.poll(() => pictureTotal(page)).toBe(placedShots.length)
    await waitForMapStill(page)
    // both kinds are there, and the line about the photos without a place
    await expect(page.getByTestId('picture-stack').first()).toBeVisible()
    await expect(page.getByTestId('picture-card').first()).toBeVisible()
    await expect(page.getByTestId('pictures-unplaced')).toBeVisible()
    await check('pictures')

    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await routePhotos(page, shots.unplaced)
    await open()
    await expect(page.getByTestId('pictures-empty')).toBeVisible()
    await check('empty')

    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await routePhotos(page, allShots)
    await page.evaluate(() => localStorage.setItem('dataSaver', 'on'))
    await open()
    await page.getByRole('button', { name: 'Load map' }).click()
    await expect(page.getByTestId('pictures-load-all')).toBeVisible()
    await expect.poll(() => pictureTotal(page)).toBe(placedShots.length)
    await waitForMapStill(page)
    await check('low-data')
  })
}
