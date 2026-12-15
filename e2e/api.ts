import type { APIResponse, Page } from '@playwright/test'
import { test } from '@playwright/test'

// Test setup talks to the API through the page's request context, not a
// fetch() inside the page. The request context shares the browser context's
// cookies (a login here signs the page in), but not the page's navigation:
// on WebKit in CI an in-page fetch dies with "Load failed" or never settles
// when the page navigates or reloads meanwhile, and the flaky gate (R-48-02)
// turns that into a red job. Keep an in-page fetch only where the test is
// about the browser itself (page.route mocks, service worker, offline,
// counted requests).

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

type Options = {
  /** JSON body. */
  data?: unknown
  /** Multipart body (file uploads): field name -> string or file. */
  multipart?: Record<
    string,
    string | { name: string; mimeType: string; buffer: Buffer }
  >
}

const fallbackOrigin = `http://127.0.0.1:${process.env.WEB_PORT || 5180}`

/** The API refuses writes without the app's Origin (CSRF); the request context sends none by itself. */
function origin(page: Page): string {
  const url = page.url()
  return /^https?:/.test(url) ? new URL(url).origin : fallbackOrigin
}

type Cookie = Awaited<
  ReturnType<ReturnType<Page['context']>['cookies']>
>[number]

// WebKit in CI sometimes loses the context's cookies (see fixtures.ts for the
// likely cause), so the session from testLogin is gone and the next request answers 401 (R-48-02). testLogin keeps the session cookie, and
// a 401 while the context has no session cookie puts it back and sends the
// request once more, with a `session-restore` annotation. A 401 with a session
// cookie in place is the app's answer and stays a failure. The navigation
// wrapper in fixtures.ts uses the same restore around goto and reload.
const sessions = new WeakMap<Page, Cookie>()

/** Puts the testLogin session back if the context lost it; true when it did. */
export async function restoreSession(page: Page): Promise<boolean> {
  const session = sessions.get(page)
  if (!session) return false
  const cookies = await page.context().cookies()
  if (cookies.some((c) => c.name === session.name)) return false
  await page.context().addCookies([session])
  try {
    test.info().annotations.push({
      type: 'session-restore',
      description: 'the session cookie was gone from the browser context',
    })
  } catch {
    // outside a test: nothing to annotate
  }
  console.warn(
    'session-restore: the session cookie was gone from the browser context',
  )
  return true
}

/** Sends the request and returns the raw response, whatever its status. */
export async function apiResponse(
  page: Page,
  method: Method,
  path: string,
  options: Options = {},
): Promise<APIResponse> {
  const send = () =>
    page.request.fetch(path, {
      method,
      headers: { origin: origin(page) },
      ...(options.data !== undefined ? { data: options.data } : {}),
      ...(options.multipart ? { multipart: options.multipart } : {}),
    })
  const response = await send()
  if (response.status() === 401 && (await restoreSession(page))) return send()
  return response
}

/** Sends the request, throws on a non-2xx status, returns the JSON body (or null for an empty one). */
export async function api<T = unknown>(
  page: Page,
  method: Method,
  path: string,
  options: Options = {},
): Promise<T> {
  const response = await apiResponse(page, method, path, options)
  if (!response.ok()) {
    throw new Error(
      `${method} ${path} ${response.status()}: ${await response.text()}`,
    )
  }
  const text = await response.text()
  return (text ? JSON.parse(text) : null) as T
}

/** Signs the page's browser context in as the user with this Discord id (NODE_ENV=test only). */
export async function testLogin(page: Page, discordId: string): Promise<void> {
  sessions.delete(page)
  const response = await apiResponse(page, 'POST', '/api/test/login', {
    data: { discordId },
  })
  if (!response.ok()) {
    throw new Error(
      `POST /api/test/login ${response.status()}: ${await response.text()}`,
    )
  }
  // From the reply, not from the context: WebKit can lose the cookie right
  // after the login, and then there was nothing to restore (401 on setLocale).
  const value = response
    .headersArray()
    .filter((h) => h.name.toLowerCase() === 'set-cookie')
    .map((h) => /^tb_session=([^;]+)/.exec(h.value)?.[1])
    .find(Boolean)
  if (!value) throw new Error('POST /api/test/login set no tb_session cookie')
  sessions.set(page, {
    name: 'tb_session',
    value,
    domain: new URL(response.url()).hostname,
    path: '/',
    expires: -1,
    httpOnly: true,
    secure: false,
    sameSite: 'Lax',
  })
}
