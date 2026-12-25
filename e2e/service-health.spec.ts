import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { apiResponse, testLogin } from './api'
import { showLocale } from './locale'

const sven = '100000000000000001'

test('T-45-10 the service health panel shows jobs and runs one', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
  await page.goto('/admin')
  const panel = page.getByTestId('service-health')
  await expect(panel).toBeVisible()
  await expect(
    panel.getByRole('heading', { name: 'Service health' }),
  ).toBeVisible()
  await expect(page.getByTestId('ops-started')).toContainText('Up since')

  const invites = page.getByTestId('job-invites')
  await expect(invites).toHaveAttribute('data-overdue', 'true')
  await expect(invites).toContainText('Overdue')
  await expect(page.getByTestId('job-geocode')).toContainText('Not yet run')

  const ops = page.getByTestId('chart-ops')
  await ops.getByRole('button', { name: 'Show as table' }).click()
  await expect(ops.getByRole('table')).toBeVisible()

  const sessions = page.getByTestId('job-sessions')
  await sessions.getByRole('button', { name: 'Run now' }).click()
  await expect(sessions).toHaveAttribute('data-result', 'ok')
  await expect(sessions).toContainText(/now|seconds? ago|minute/i)
})

test('T-45-10 the dashboard with the panel passes axe and is captured', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page, sven)
  await page.goto('/admin')
  const panel = page.getByTestId('service-health')
  await expect(panel).toBeVisible()
  await expect(page.getByTestId('job-invites')).toBeVisible()
  await expectNoSeriousViolations(page)
  await panel.scrollIntoViewIfNeeded()
  await shot(page, 'service-health-1280')
  await page.setViewportSize({ width: 768, height: 900 })
  await expect(panel).toBeVisible()
  await panel.scrollIntoViewIfNeeded()
  await shot(page, 'service-health-768')
})

for (const [locale, waiting, oldest, problem] of [
  [
    'en',
    'Photo files waiting for deletion: 3',
    'Oldest queued: 2 days ago',
    'Problem: older than 24 hours',
  ],
  [
    'de',
    'Fotodateien, die auf das Löschen warten: 3',
    'Älteste eingereiht: vorgestern',
    'Problem: älter als 24 Stunden',
  ],
] as const) {
  test(`T-78-04 the panel shows the waiting deletions (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/login')
    await testLogin(page, sven)
    await showLocale(page, locale)
    // The worker empties the real queue every minute, so this page gets a full one.
    await page.route('**/api/admin/ops?*', async (route) => {
      const response = await route.fetch()
      if (!response.ok()) return route.fulfill({ response })
      const ops = (await response.json()) as Record<string, unknown>
      const oldestAt = new Date(Date.now() - 49 * 3_600_000).toISOString()
      await route.fulfill({
        response,
        json: { ...ops, waitingDeletions: { count: 3, oldestAt } },
      })
    })
    await page.goto('/admin')
    const deletions = page.getByTestId('ops-deletions')
    await expect(deletions).toContainText(waiting)
    await expect(deletions).toContainText(oldest)
    await expect(deletions).toContainText(problem)
    await expect(deletions).toHaveAttribute('data-problem', 'true')
    await expectNoSeriousViolations(page)
    await deletions.scrollIntoViewIfNeeded()
    await shot(page, `waiting-deletions-${locale}-1280`)
    await page.setViewportSize({ width: 768, height: 900 })
    await deletions.scrollIntoViewIfNeeded()
    await shot(page, `waiting-deletions-${locale}-768`)
  })
}

async function shot(page: Page, name: string) {
  const image = await page.screenshot()
  await test.info().attach(name, { body: image, contentType: 'image/png' })
}

async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
  await apiResponse(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
}
