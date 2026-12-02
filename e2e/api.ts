import type { APIResponse, Page } from '@playwright/test'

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

/** Sends the request and returns the raw response, whatever its status. */
export function apiResponse(
  page: Page,
  method: Method,
  path: string,
  options: Options = {},
): Promise<APIResponse> {
  return page.request.fetch(path, {
    method,
    headers: { origin: origin(page) },
    ...(options.data !== undefined ? { data: options.data } : {}),
    ...(options.multipart ? { multipart: options.multipart } : {}),
  })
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
  await api(page, 'POST', '/api/test/login', { data: { discordId } })
}
