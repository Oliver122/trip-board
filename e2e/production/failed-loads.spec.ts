import { expect, test } from '@playwright/test'

// T-73-02 needs the hashed files of the real build, which a deploy replaces.
// Started by scripts/ci-map-check.sh.

const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:5180'
const token = process.env.MAP_CHECK_TOKEN || ''
const japan = '/trips/10000000-0000-0000-0000-000000000001'
const photobookFile = /\/assets\/PhotobookPage-[^/]*\.js/

test('T-73-02 a photobook file that is gone shows an error, and Try again opens the photobook', async ({
  context,
  page,
}) => {
  expect(token, 'run through scripts/ci-map-check.sh').not.toBe('')
  await context.addCookies([{ name: 'tb_session', value: token, url: origin }])
  let loads = 0
  page.on('load', () => {
    loads += 1
  })
  await page.route(photobookFile, (route) =>
    route.fulfill({ status: 404, body: 'Not found' }),
  )

  await page.goto(`${origin}${japan}`)
  const link = page.getByRole('link', { name: 'Photobook' })
  await link.click()
  const error = page.getByTestId('page-error')
  await expect(error).toContainText('This page could not be loaded.')
  await expect(link).toBeVisible()
  // The app does not reload on its own.
  expect(loads).toBe(1)

  await page.unroute(photobookFile)
  await error.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByTestId('photobook-map')).toBeVisible()
  await expect(error).toBeHidden()
  await expect.poll(() => loads).toBe(2)
})
