import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { restoreSession } from './api'
import { settle } from './settle'

// When WebKit's network process crashes, Vite's client reloads the page (see
// fixtures.ts), which cuts off a running axe check. The check only reads, so on
// WebKit it runs once more, but only when the page comes back with the same
// content. Otherwise (a closed dialog, /login) the first error stands.
async function analyze(
  page: Page,
  run: () => ReturnType<AxeBuilder['analyze']>,
) {
  if (page.context().browser()?.browserType().name() !== 'webkit') return run()
  const url = page.url()
  const body = page.locator('body')
  const before = await body.ariaSnapshot()
  try {
    return await run()
  } catch (error) {
    if (!String(error).includes('Execution context was destroyed')) throw error
    try {
      await page.waitForLoadState('load', { timeout: 10_000 })
      if ((await restoreSession(page)) || page.url() !== url)
        await page.goto(url)
      await expect
        .poll(() => body.ariaSnapshot().catch(() => ''), { timeout: 10_000 })
        .toBe(before)
    } catch {
      throw error
    }
    test.info().annotations.push({ type: 'axe-retry', description: url })
    console.warn(`axe-retry ${url}`)
    await settle(page)
    return run()
  }
}

export async function expectNoSeriousViolations(
  page: Page,
  options?: { include?: string; label?: string } | string,
) {
  const label = typeof options === 'string' ? options : options?.label
  const include = typeof options === 'string' ? undefined : options?.include
  await settle(page)
  const results = await analyze(page, () => {
    const builder = new AxeBuilder({ page })
    if (include) builder.include(include)
    return builder.analyze()
  })
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === 'serious' || violation.impact === 'critical',
  )
  expect(serious, label).toEqual([])
}
