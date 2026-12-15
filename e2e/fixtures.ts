import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from '@playwright/test'
import { restoreSession } from './api'
import { watchWebgl } from './map'

// WebKit in CI sometimes fails a navigation against the Vite dev server: the
// goto throws "WebKit encountered an internal error", or the load finishes
// with an empty #root (a blank white page). Neither is the app's behaviour,
// and with failOnFlakyTests (R-48-02) each one turns a PR red. So goto and
// reload retry once in those cases, and record a `navigation-retry` annotation
// so the report still shows every retry.
// The common cause looks like a crash of WebKit's network process. Killing it
// by hand (pkill WPENetworkProcess) empties the context's cookies, so the page
// lands on /login, and drops Vite's socket, so Vite's client reloads the page
// and cuts off a goto that has just started. So on WebKit the cookies are
// copied before each navigation and put back before a retry, and two more cases
// are retried: a load that ends without the testLogin session, and a goto
// interrupted by a reload of the page it was leaving or opening.
const engineError = /WebKit encountered an internal error/

// A reload of the page being left or of the page being opened; a navigation to
// anywhere else is the app's doing and stays an error.
function cutOffByReload(error: unknown, from: string): boolean {
  const text = String(error)
  if (text.includes('Frame load interrupted')) return true
  const match =
    /Navigation to "([^"]+)" is interrupted by another navigation to "([^"]+)"/.exec(
      text,
    )
  return match !== null && (match[2] === from || match[2] === match[1])
}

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

const hardened = new WeakSet<Page>()

/** Retries page.goto / page.reload once when WebKit or the dev server broke the load (see above). */
export function hardenNavigation(page: Page, browserName: string) {
  if (hardened.has(page)) return
  hardened.add(page)
  const goto = page.goto.bind(page)
  const reload = page.reload.bind(page)
  const webkit = browserName === 'webkit'

  async function retrying<T>(
    what: string,
    navigate: () => Promise<T>,
    again: () => Promise<T> = navigate,
  ) {
    if (webkit) await restoreSession(page)
    const from = page.url()
    const cookies = webkit ? await page.context().cookies() : []
    try {
      const response = await navigate()
      if (!(await appMounted(page))) note(what, 'blank page')
      else if (webkit && (await restoreSession(page)))
        note(what, 'session cookie lost')
      else return response
    } catch (error) {
      const reloaded = webkit && cutOffByReload(error, from)
      if (!reloaded && !engineError.test(String(error))) throw error
      note(what, String(error).split('\n')[0])
    }
    // let Vite's own reload finish first, or it cuts off the retry as well
    if (webkit) {
      await page.waitForTimeout(500)
      // bounded: after a crash the old load may never finish, which hung a test
      await page
        .waitForLoadState('load', { timeout: 10_000 })
        .catch(() => undefined)
    }
    if (cookies.length > 0) await page.context().addCookies(cookies)
    return again()
  }

  page.goto = (url, options) =>
    retrying(`goto ${url}`, () => goto(url, options))
  page.reload = (options) => {
    const url = page.url()
    return retrying(
      'reload',
      () => reload(options),
      // without its session the page has moved to /login: go back, not reload
      () => (page.url() === url ? reload(options) : goto(url, options)),
    )
  }
}

function hardenContext(context: BrowserContext, browserName: string) {
  const newPage = context.newPage.bind(context)
  context.newPage = async () => {
    const page = await newPage()
    hardenNavigation(page, browserName)
    return page
  }
}

export const test = base.extend<object, { hardenedBrowser: void }>({
  // Second users open their own contexts and pages: harden those as well.
  hardenedBrowser: [
    async ({ browser, browserName }, use) => {
      const newContext = browser.newContext.bind(browser)
      const newPage = browser.newPage.bind(browser)
      browser.newContext = async (options) => {
        const context = await newContext(options)
        hardenContext(context, browserName)
        return context
      }
      browser.newPage = async (options) => {
        const page = await newPage(options)
        hardenNavigation(page, browserName)
        return page
      }
      await use()
    },
    { scope: 'worker', auto: true },
  ],
  page: async ({ page, browserName }, use) => {
    watchWebgl(page)
    hardenNavigation(page, browserName)
    await use(page)
    // a request still inside a route handler at the end is no failure
    await page.unrouteAll({ behavior: 'ignoreErrors' })
  },
})

export { expect }
export type { Browser, Locator, Page } from '@playwright/test'
