import { expect, test, type Page } from './fixtures'
import { expectNoSeriousViolations } from './a11y'
import { api } from './api'
import { answerConfirm } from './confirm'
import { setTheme } from './helpers/theme'
import { freshUser, login } from './low-data'

const phone = { width: 390, height: 844 }

/** An owner's trip with one bucket, a dated visit and a night in a hotel. */
async function tripWithPlan(page: Page): Promise<string> {
  await login(page, freshUser())
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name: `Shared plan ${Date.now()}`,
      timezone: 'Asia/Tokyo',
      startDate: '2026-04-12',
      endDate: '2026-04-20',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  const entry = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${trip.id}/plan`,
    {
      data: {
        type: 'bucket',
        title: 'Tokyo days',
        startDate: '2026-04-12',
        endDate: '2026-04-16',
        info: 'Buy a Suica card',
        color: 3,
      },
    },
  )
  const spots = [
    { title: 'Meiji Shrine', address: '1-1 Yoyogi', baseCategory: 'maybe' },
    { title: 'Hotel Gracery', baseCategory: 'home' },
  ]
  for (const spot of spots) {
    const { id } = await api<{ id: string }>(
      page,
      'POST',
      `/api/trips/${trip.id}/spots`,
      { data: { lat: 35.6764, lng: 139.6993, ...spot } },
    )
    await api(page, 'POST', `/api/plan/${entry.id}/spots`, {
      data: { spotId: id, visitDate: '2026-04-13', info: 'Go early' },
    })
  }
  return trip.id
}

async function openDialog(page: Page, tripId: string) {
  await page.goto(`/trips/${tripId}`)
  await page.getByRole('button', { name: 'Members' }).click()
  const dialog = page.getByRole('dialog', { name: 'Members' })
  const create = dialog.getByRole('button', { name: 'Create read-only link' })
  await expect(create).toBeVisible()
  return { dialog, create }
}

async function shot(page: Page, name: string) {
  const image = await page.screenshot({ fullPage: true })
  await test.info().attach(name, { body: image, contentType: 'image/png' })
}

test('T-85-03 a signed-out phone reads the schedule until the owner turns the link off', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => {
    let text = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          text = value
        },
        readText: async () => text,
      },
    })
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  const tripId = await tripWithPlan(page)
  const { dialog, create } = await openDialog(page, tripId)
  await expect(
    dialog.getByText(/can read the schedule, including its notes/),
  ).toBeVisible()
  await create.click()
  await dialog.getByRole('button', { name: 'Copy read-only link' }).click()
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toMatch(/\/shared\/[A-Za-z0-9_-]{32}$/)
  await shot(page, 'read-only-link-1280')
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(dialog.getByTestId('share-link-url')).toBeVisible()
  await shot(page, 'read-only-link-768')
  await expectNoSeriousViolations(page, 'dialog at 768 px')
  await page.setViewportSize({ width: 1280, height: 800 })

  const guest = await browser.newContext({ locale: 'en-US', viewport: phone })
  const reader = await guest.newPage()
  const calls = new Set<string>()
  reader.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/')) calls.add(pathname)
  })
  await reader.goto(copied)
  await expect(
    reader.getByRole('heading', { name: 'Tokyo days' }),
  ).toBeVisible()
  const day = reader.getByRole('region', { name: 'Mon 13 Apr' })
  await expect(day.getByText('Meiji Shrine', { exact: true })).toBeVisible()
  await expect(day.getByText('Go early')).toBeVisible()
  await expect(
    day.getByRole('link', { name: 'Open in Google Maps: Meiji Shrine' }),
  ).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\//)
  await expect(reader.getByText('Hotel Gracery')).toHaveCount(0)
  expect([...calls]).toEqual([`/api${new URL(copied).pathname}`])
  const overflow = await reader.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
  await shot(reader, 'shared-plan-390')
  for (const width of [768, 1280]) {
    await reader.setViewportSize({ width, height: 900 })
    await shot(reader, `shared-plan-${width}`)
  }

  await dialog.getByRole('button', { name: 'Turn off' }).click()
  await answerConfirm(page, 'accept')
  await expect(create).toBeVisible()
  await reader.reload()
  await expect(
    reader.getByRole('heading', { name: 'This link is no longer active' }),
  ).toBeVisible()
  await reader.getByRole('button', { name: 'DE' }).click()
  await expect(
    reader.getByRole('heading', { name: 'Dieser Link ist nicht mehr aktiv' }),
  ).toBeVisible()
  await guest.close()
})

/** Holds every request to `url` until the returned function is called. */
async function hold(page: Page, url: RegExp) {
  let release = () => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  await page.route(url, async (route) => {
    await released
    // React's dev mode cancels the first request of an effect.
    await route.continue().catch(() => undefined)
  })
  return release
}

for (const link of ['no link', 'a link'] as const) {
  test(`T-85-03 the dialog keeps still while the read-only link section loads (${link})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 1000 })
    const tripId = await tripWithPlan(page)
    if (link === 'a link') {
      await api(page, 'POST', `/api/trips/${tripId}/share-link`)
    }
    const releaseFile = await hold(page, /\/ReadOnlyLinkSection\.tsx/)
    const releaseLink = await hold(page, /\/api\/trips\/[^/]+\/share-link$/)
    await page.goto(`/trips/${tripId}`)
    await page.getByRole('button', { name: 'Members' }).click()
    const dialog = page.getByRole('dialog', { name: 'Members' })
    const invite = dialog.getByRole('button', { name: 'Create', exact: true })
    const section = dialog.getByTestId('share-link')

    await expect(section.getByRole('status')).toHaveText('Loading…')
    await expect(invite).toBeVisible()
    const before = await invite.boundingBox()
    expect(before).not.toBeNull()

    const asked = page.waitForRequest(/\/share-link$/)
    releaseFile()
    await asked
    await expect(section.getByRole('status')).toHaveText('Loading…')
    expect(await invite.boundingBox()).toEqual(before)

    releaseLink()
    await expect(
      section.getByRole('button', {
        name: link === 'a link' ? 'Turn off' : 'Create read-only link',
      }),
    ).toBeVisible()
    expect(await invite.boundingBox()).toEqual(before)
  })
}

for (const theme of ['light', 'dark'] as const) {
  test(`T-85-04 the shared page and the dialog section have no serious issues (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    const tripId = await tripWithPlan(page)
    await page.goto(`/trips/${tripId}`)
    await setTheme(page, theme)
    const { dialog, create } = await openDialog(page, tripId)
    await expectNoSeriousViolations(page, `${theme} dialog, link off`)
    await create.click()
    const url = await dialog.getByTestId('share-link-url').innerText()
    await expectNoSeriousViolations(page, `${theme} dialog, link on`)

    await page.setViewportSize(phone)
    await page.goto(url.trim())
    await expect(
      page.getByRole('heading', { name: 'Tokyo days' }),
    ).toBeVisible()
    await expectNoSeriousViolations(page, `${theme} shared page`)
    await page.goto('/shared/unknown')
    await expect(
      page.getByRole('heading', { name: 'This link is no longer active' }),
    ).toBeVisible()
    await expectNoSeriousViolations(page, `${theme} dead link`)
  })
}
