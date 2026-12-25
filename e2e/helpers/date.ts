import type { Page } from '@playwright/test'

/**
 * Starts the page's `Date` at a fixed moment. Only `Date` moves: Playwright's
 * own clock also replaces the timers and animation frames the map draws with.
 * Call it before the first navigation.
 */
export async function startDateAt(page: Page, iso: string) {
  await page.addInitScript((start) => {
    const RealDate = Date
    const shift = start - RealDate.now()
    window.Date = new Proxy(RealDate, {
      construct: (target, args) =>
        args.length === 0
          ? new target(target.now() + shift)
          : Reflect.construct(target, args),
      get: (target, key) =>
        key === 'now'
          ? () => target.now() + shift
          : Reflect.get(target, key, target),
    })
  }, Date.parse(iso))
}
