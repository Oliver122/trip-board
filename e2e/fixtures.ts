import { test as base, expect, type Page } from '@playwright/test'
import { watchWebgl } from './map'

// WebKit in CI sometimes fails a navigation against the Vite dev server: the
// goto throws "WebKit encountered an internal error", or the load finishes
// with an empty #root (a blank white page). Neither is the app's behaviour,
// and with failOnFlakyTests (R-48-02) each one turns a PR red. So goto and
// reload retry once in exactly those two cases, and record a
// `navigation-retry` annotation so the report still shows every retry.
// The engine error comes with a restart of WebKit's network process, which
// holds the context's cookies in memory, so the session from testLogin is
// gone afterwards and the retried load lands on /login (T-18-07). On WebKit
// the cookies are copied before each navigation and put back before a retry.
const engineError = /WebKit encountered an internal error/

async function appMounted(page: Page): Promise<boolean> {
  try {
    await page.waitForFunction(
      () => {
        const root = document.getElementById('root')
        // pages without the app root (an API response, about:blank) count as mounted
        return root ? root.childElementCount > 0 : true
      },
      null,
      { timeout: 10_000 },
    )
    return true
  } catch {
    return false
  }
}

function note(what: string, cause: string) {
  try {
    base.info().annotations.push({
      type: 'navigation-retry',
      description: `${what}: ${cause}`,
    })
  } catch {
    // outside a test (global setup): nothing to annotate
  }
  console.warn(`navigation-retry ${what}: ${cause}`)
}

/** Retries page.goto / page.reload once on a WebKit engine error or a blank app root. */
export function hardenNavigation(page: Page, browserName: string) {
  const goto = page.goto.bind(page)
  const reload = page.reload.bind(page)
  const webkit = browserName === 'webkit'

  async function retrying<T>(what: string, navigate: () => Promise<T>) {
    const cookies = webkit ? await page.context().cookies() : []
    try {
      const response = await navigate()
      if (await appMounted(page)) return response
      note(what, 'blank page')
    } catch (error) {
      if (!engineError.test(String(error))) throw error
      note(what, String(error).split('\n')[0])
    }
    if (cookies.length > 0) await page.context().addCookies(cookies)
    return navigate()
  }

  page.goto = (url, options) =>
    retrying(`goto ${url}`, () => goto(url, options))
  page.reload = (options) => retrying('reload', () => reload(options))
}

export const test = base.extend({
  page: async ({ page, browserName }, use) => {
    watchWebgl(page)
    hardenNavigation(page, browserName)
    await use(page)
  },
})

export { expect }
export type { Browser, Locator, Page } from '@playwright/test'
