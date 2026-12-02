import { expect, test } from '@playwright/test'
import { apiResponse } from './api'

// T-00-04
test('placeholder page can reach the api health check', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Trip Board' })).toBeVisible()

  const response = await apiResponse(page, 'GET', '/api/health')
  const result = {
    status: response.status(),
    body: (await response.json()) as { status: string; db: string },
  }

  expect(result.body.status).toBe('ok')
  expect(['ok', 'down']).toContain(result.body.db)
  if (process.env.REQUIRE_DB === '1') {
    expect(result.status).toBe(200)
    expect(result.body.db).toBe('ok')
  }

  await expect(page.getByTestId('health')).toHaveText(/api ok|api down/, {
    timeout: 15_000,
  })
})
