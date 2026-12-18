import { expect, test } from './fixtures'
import { apiResponse } from './api'

// T-00-04
test('the api health check answers and / asks to log in', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login\?next=%2Ftrips$/)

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
})
