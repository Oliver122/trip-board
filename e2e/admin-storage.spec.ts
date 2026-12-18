import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { apiResponse, testLogin } from './api'
import { setTheme } from './helpers/theme'

const sven = '100000000000000001'

test('T-59-09 the storage page shows the photo storage and its traffic', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, sven)
  await page.goto('/admin/storage')
  const card = page.getByTestId('storage-backend')
  await expect(
    card.getByRole('heading', { name: 'Photo storage' }),
  ).toBeVisible()
  await expect(page.getByTestId('storage-provider')).toHaveText('MinIO (local)')
  await expect(page.getByTestId('storage-bucket')).toHaveText('tripboard')
  await expect(page.getByTestId('storage-status')).toContainText('Reachable ·')

  const traffic = page.getByTestId('chart-traffic')
  await expect(traffic).toHaveAttribute('data-points', /^[1-9]/)
  await expect(page.getByTestId('served-30d')).toContainText(
    'Served in the last 30 days',
  )
  await expect(page.getByRole('heading', { name: 'Tables' })).toBeVisible()
  await expectNoSeriousViolations(page)
  await shot(page, 'storage-1280')

  await traffic.getByRole('button', { name: 'Show as table' }).click()
  await expect(traffic.getByRole('table')).toBeVisible()
  await setTheme(page, 'dark')
  await expect(card).toBeVisible()
  await expectNoSeriousViolations(page)

  await page.setViewportSize({ width: 768, height: 900 })
  await expect(card).toBeVisible()
  await shot(page, 'storage-768')
})

async function shot(page: Page, name: string) {
  // A file, not only a body: the list reporter keeps no in-memory attachment.
  const path = test.info().outputPath(`${name}.png`)
  await page.screenshot({ path, fullPage: true })
  await test.info().attach(name, { path, contentType: 'image/png' })
}

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
  await apiResponse(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
}
