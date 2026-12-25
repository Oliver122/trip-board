import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expectNoSeriousViolations } from './a11y'
import { api, testLogin } from './api'
import { expect, test, type Page } from './fixtures'

// T-33-08 and T-84-02 to T-84-04 run against a production build served by
// `vite preview`; the preview shares the dev server's /api proxy and the
// browser's cookies. Stopping it is the lost connection: page and service
// worker get no answer at all, in every browser.
const webDir = fileURLToPath(new URL('../apps/web', import.meta.url))
const previewPort = 5193
const preview = `http://127.0.0.1:${previewPort}`

test.describe.configure({ mode: 'serial', timeout: 120_000 })

let server: ChildProcess | undefined

test.beforeAll(async () => {
  execFileSync('pnpm', ['exec', 'vite', 'build'], {
    cwd: webDir,
    stdio: 'ignore',
    timeout: 110_000,
  })
  await startServer()
})

async function startServer() {
  server = spawn(
    'pnpm',
    ['exec', 'vite', 'preview', '--port', String(previewPort), '--strictPort'],
    { cwd: webDir, stdio: 'ignore', detached: true },
  )
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await answers()) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error('vite preview did not start')
}

function answers() {
  return fetch(`${preview}/manifest.webmanifest`).then(
    (response) => response.ok,
    () => false,
  )
}

function killServer() {
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGTERM')
    } catch {
      // already gone
    }
  }
  server = undefined
}

async function stopServer() {
  killServer()
  await expect.poll(answers).toBe(false)
}

test.afterAll(killServer)

test('T-33-08 serves a complete manifest, its icons and a link to it', async ({
  page,
  request,
}) => {
  const response = await request.get(`${preview}/manifest.webmanifest`)
  expect(response.ok()).toBe(true)
  const manifest = (await response.json()) as Record<string, unknown> & {
    icons: { src: string; sizes: string; purpose?: string }[]
  }
  expect(manifest).toMatchObject({
    start_url: '/trips',
    display: 'standalone',
    share_target: {
      action: '/share',
      method: 'GET',
      params: { title: 'title', text: 'text', url: 'url' },
    },
  })
  for (const key of ['name', 'short_name', 'theme_color', 'background_color']) {
    expect(typeof manifest[key], key).toBe('string')
  }
  const icons = manifest.icons
  expect(icons.map((icon) => icon.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  )
  expect(icons.some((icon) => icon.purpose === 'maskable')).toBe(true)
  for (const icon of icons) {
    const file = await request.get(`${preview}${icon.src}`)
    expect(file.ok(), icon.src).toBe(true)
    expect(file.headers()['content-type']).toContain('image/png')
  }

  await page.goto(`${preview}/`)
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  )
})

test('T-33-08 registers a service worker that leaves /api uncached', async ({
  page,
}) => {
  await page.goto('/login')
  await login(page, '100000000000000002')
  const tripId = await createTrip(page, 'Pwa trip')
  const spotId = await createSpot(page, tripId, 'Before')

  await page.goto(`${preview}/trips`)
  await workerActive(page)
  await page.reload()
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller !== null),
    )
    .toBe(true)

  expect(await spotTitle(page, tripId)).toBe('Before')
  // The change is made from the dev origin; the preview page must see it.
  const writer = await page.context().newPage()
  await writer.goto('/login')
  await writer.evaluate(async (id) => {
    const response = await fetch(`/api/spots/${id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'After' }),
    })
    if (!response.ok) throw new Error(await response.text())
  }, spotId)
  await writer.close()
  await page.reload()
  expect(await spotTitle(page, tripId)).toBe('After')
})

test.describe('without a connection', () => {
  test.beforeEach(async () => {
    if (!(await answers())) await startServer()
  })

  test('T-84-02 a trip opened before shows its schedule and list read-only', async ({
    page,
  }) => {
    const { tripId, spotId, entryId } = await openPlannedTrip(page)
    await stopServer()
    await page.reload()

    const banner = page.getByTestId('offline-banner')
    await expect(banner).toContainText('Offline – saved')
    const schedule = page.getByTestId('schedule-list')
    await expect(schedule).toContainText('Ryokan Gion')
    await expect(schedule).toContainText('1 Gion, Kyoto')
    await expect(schedule).toContainText('Check in at 3')
    await expect(page.getByTestId('map-offline')).toBeVisible()
    await expect(page.getByTestId('add-bucket')).toHaveCount(0)
    await expect(page.getByTestId('add-single')).toHaveCount(0)
    await expect(page.getByTestId(`add-spot-${entryId}`)).toHaveCount(0)
    await expect(page.locator('[data-testid^="row-menu-"]')).toHaveCount(0)
    await expectNoSeriousViolations(page, 'schedule offline')

    await page.goto(`${preview}/trips/${tripId}`)
    await expect(banner).toBeVisible()
    await expect(page.getByTestId('add-new')).toHaveCount(0)
    await page.getByTestId(`card-${spotId}`).click()
    const address = page.getByRole('combobox', { name: 'Address', exact: true })
    await expect(address).toHaveValue('1 Gion, Kyoto')
    await expect(address).toHaveJSProperty('readOnly', true)
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
    await expect(page.getByTestId('spot-delete')).toHaveCount(0)
    await expect(page.getByTestId('vote-button')).toHaveCount(0)
    await expectNoSeriousViolations(page, 'spot offline')
  })

  test('T-84-02 the installed app starts at the saved trips on a phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    const { name } = await openPlannedTrip(page)
    await stopServer()
    await page.goto(`${preview}/trips`)
    await expect(page.getByTestId('offline-banner')).toBeVisible()
    await expect(page.getByRole('button', { name: 'New trip' })).toHaveCount(0)
    await expectNoSeriousViolations(page, 'trips offline')

    await page.getByRole('heading', { name }).click()
    await expect(page.getByTestId('trip-name')).toHaveText(name)
    await expect(page.getByTestId('map-offline')).toBeVisible()
    const tabs = page.getByTestId('tab-bar')
    await tabs.getByText('List').click()
    await expect(page.getByTestId('spot-list')).toContainText('Ryokan Gion')
    await tabs.getByText('Schedule').click()
    await expect(page.getByTestId('schedule-list')).toContainText(
      '1 Gion, Kyoto',
    )
    await expectNoSeriousViolations(page, 'phone schedule offline')
  })

  test('T-84-03 back online, a change by another member appears and the banner goes', async ({
    page,
    browser,
    baseURL,
  }) => {
    const { tripId, spotId } = await openPlannedTrip(page)
    // From the web origin: the API refuses the preview's as a foreign one.
    const owner = await page.context().newPage()
    await owner.goto('/login')
    const invite = await api<{ code: string }>(
      owner,
      'POST',
      `/api/trips/${tripId}/invites`,
      { data: { role: 'planner' } },
    )
    await owner.close()
    await stopServer()
    await page.reload()
    await expect(page.getByTestId('offline-banner')).toBeVisible()

    const context = await browser.newContext({ baseURL })
    const member = await context.newPage()
    await member.goto('/login')
    await testLogin(member, '100000000000000001')
    await api(member, 'POST', `/api/join/${encodeURIComponent(invite.code)}`)
    await api(member, 'PATCH', `/api/spots/${spotId}`, {
      data: { title: 'Ryokan Pontocho' },
    })
    await context.close()

    await startServer()
    await expect(page.getByTestId('schedule-list')).toContainText(
      'Ryokan Pontocho',
      { timeout: 30_000 },
    )
    await expect(page.getByTestId('offline-banner')).toHaveCount(0)
    await expect(page.getByTestId('add-bucket')).toBeVisible()
  })

  test('T-84-04 after logout an offline start shows no trip data', async ({
    page,
  }) => {
    const { tripId, name } = await openPlannedTrip(page)
    await page.getByRole('button', { name: /^Account/ }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await expect(page).toHaveURL(/\/login/)
    await stopServer()
    for (const path of [`/trips/${tripId}/schedule`, '/trips']) {
      await page.goto(`${preview}${path}`)
      await expect(page.getByRole('alert')).toBeVisible()
      await expect(page.getByTestId('offline-banner')).toHaveCount(0)
      await expect(page.getByText('Ryokan Gion')).toHaveCount(0)
      await expect(page.getByText(name)).toHaveCount(0)
    }
  })
})

/** A trip with one planned spot, open on the production build and saved there. */
async function openPlannedTrip(page: Page) {
  await page.goto('/login')
  await testLogin(page, '100000000000000002')
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
  const name = `Offline ${Date.now()}`
  const { id: tripId } = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  const { id: spotId } = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/spots`,
    {
      data: {
        title: 'Ryokan Gion',
        lat: 35.01,
        lng: 135.76,
        baseCategory: 'maybe',
        address: '1 Gion, Kyoto',
      },
    },
  )
  const { id: entryId } = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${tripId}/plan`,
    {
      data: {
        type: 'bucket',
        title: 'Kyoto days',
        startDate: '2026-04-12',
        endDate: '2026-04-16',
      },
    },
  )
  await api(page, 'POST', `/api/plan/${entryId}/spots`, {
    data: { spotId, visitDate: '2026-04-13', info: 'Check in at 3' },
  })
  await page.goto(`${preview}/trips/${tripId}/schedule`)
  await expect(page.getByTestId('schedule-list')).toContainText('Ryokan Gion')
  await workerActive(page)
  // The first saved trip has the worker keep the files of both trip pages, also
  // the parts they share. The build wrote their list into the worker.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const worker = await (await fetch('/sw.js')).text()
        const list = /const build = (\{.*\})/.exec(worker)?.[1] ?? '{}'
        const { trip = [] } = JSON.parse(list) as { trip?: string[] }
        if (trip.length === 0) return ['no trip files in sw.js']
        const cache = await caches.open('app-files')
        const kept = (await cache.keys()).map(
          (request) => new URL(request.url).pathname,
        )
        return trip.filter((file) => !kept.includes(file))
      }),
    )
    .toEqual([])
  return { tripId, spotId, entryId, name }
}

/** Active means installed: the app's files are kept. */
async function workerActive(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration()
        return registration?.active?.state ?? null
      }),
    )
    .toBe('activated')
}

function spotTitle(page: Page, tripId: string) {
  return page.evaluate(async (id) => {
    const response = await fetch(`/api/trips/${id}/spots`, {
      credentials: 'include',
    })
    const body = (await response.json()) as { spots: { title: string }[] }
    return body.spots[0]?.title ?? null
  }, tripId)
}

async function login(page: Page, discordId: string) {
  await page.evaluate(async (id) => {
    const response = await fetch('/api/test/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ discordId: id }),
    })
    if (!response.ok) throw new Error(await response.text())
  }, discordId)
}

async function createTrip(page: Page, name: string) {
  return page.evaluate(async (tripName) => {
    const response = await fetch('/api/trips', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: tripName,
        timezone: 'Asia/Tokyo',
        region: {
          bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 },
        },
      }),
    })
    if (!response.ok) throw new Error(await response.text())
    return ((await response.json()) as { id: string }).id
  }, name)
}

async function createSpot(page: Page, tripId: string, title: string) {
  return page.evaluate(
    async ({ id, spotTitle }) => {
      const response = await fetch(`/api/trips/${id}/spots`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: spotTitle,
          lat: 35.01,
          lng: 135.76,
          baseCategory: 'maybe',
          address: 'Kyoto',
        }),
      })
      if (!response.ok) throw new Error(await response.text())
      return ((await response.json()) as { id: string }).id
    },
    { id: tripId, spotTitle: title },
  )
}
