import { expect, test, type Page } from './fixtures'
import { api, testLogin } from './api'
import { focusByKeyboard } from './keyboard'
import { readTypedDates } from './typed-dates'

// Asks Chromium for German, so its date fields show the day first. The tests
// still read the order from the browser: they hold in either order, and the
// `date-order` annotation says which one a run had. The month-first order of
// the other specs is covered by the keyboard test in responsive.spec.ts.
test.use({
  launchOptions: {
    args: ['--lang=de-DE'],
    env: {
      ...process.env,
      LANG: 'de_DE.UTF-8',
      LC_ALL: 'de_DE.UTF-8',
      LANGUAGE: 'de',
    } as Record<string, string>,
  },
})

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/login')
  await testLogin(page, '100000000000000002')
  await api(page, 'PATCH', '/api/me', { data: { locale: 'en' } })
})

test('T-70-02 dates typed in the order of the field are the dates that are saved @chromium', async ({
  page,
}) => {
  const tripId = await openSchedule(page, 'Typed dates')
  const dates = await typedDates(page)

  await page.getByTestId('add-bucket').click()
  await page
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Osaka days')
  const start = page.getByLabel('Start date')
  const end = page.getByLabel('End date')
  await start.focus()
  await page.keyboard.type(dates.keys('2026-04-05'))
  await expect(start).toHaveValue('2026-04-05')
  await end.focus()
  await page.keyboard.type(dates.keys('2026-04-14'))
  await expect(end).toHaveValue('2026-04-14')
  await save(page)

  expect(await savedDates(page, tripId)).toEqual(['2026-04-05', '2026-04-14'])
})

test('T-70-02 typing a new day keeps the month and the year @chromium', async ({
  page,
}) => {
  const tripId = await openSchedule(page, 'Typed day', [
    '2026-04-12',
    '2026-04-16',
  ])
  const dates = await typedDates(page)

  await page.getByRole('button', { name: 'Edit Osaka days' }).click()
  const start = page.getByLabel('Start date')
  await expect(start).toHaveValue('2026-04-12')
  await start.focus()
  for (let part = 0; part < dates.toDay; part += 1) {
    await page.keyboard.press('ArrowRight')
  }
  await page.keyboard.type('14')
  await expect(start).toHaveValue('2026-04-14')
  await save(page)

  expect(await savedDates(page, tripId)).toEqual(['2026-04-14', '2026-04-16'])
})

test('T-70-03 an incomplete date blocks Save until it is completed from the keyboard @chromium', async ({
  page,
}) => {
  const tripId = await openSchedule(page, 'Incomplete date', [
    '2026-04-12',
    '2026-04-16',
  ])
  const dates = await typedDates(page)

  await page.getByRole('button', { name: 'Edit Osaka days' }).click()
  const start = page.getByLabel('Start date')
  const end = page.getByLabel('End date')
  const saveButton = page.getByRole('button', { name: 'Save' })
  await expect(start).toHaveValue('2026-04-12')
  await focusByKeyboard(page, start)
  await page.keyboard.press('Backspace')
  await expect(page.getByText('Enter a real date.')).toBeVisible()
  await expect(start).toHaveAttribute('aria-invalid', 'true')
  await expect(saveButton).toBeDisabled()

  // the error row appears around the field without taking the focus from it
  await expect(start).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(end).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(start).toBeFocused()
  await page.keyboard.type(dates.keys('2026-04-13'))
  await expect(start).toHaveValue('2026-04-13')
  await expect(page.getByText('Enter a real date.')).toHaveCount(0)
  await focusByKeyboard(page, saveButton)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  expect(await savedDates(page, tripId)).toEqual(['2026-04-13', '2026-04-16'])
})

async function typedDates(page: Page) {
  const dates = await readTypedDates(page)
  test.info().annotations.push({ type: 'date-order', description: dates.order })
  return dates
}

async function save(page: Page) {
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

/** Opens the schedule of a new trip, with one bucket when dates are given. */
async function openSchedule(
  page: Page,
  name: string,
  bucket?: [start: string, end: string],
) {
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  if (bucket) {
    await api(page, 'POST', `/api/trips/${trip.id}/plan`, {
      data: {
        type: 'bucket',
        title: 'Osaka days',
        startDate: bucket[0],
        endDate: bucket[1],
      },
    })
  }
  await page.goto(`/trips/${trip.id}/schedule`)
  await expect(page.getByTestId('add-bucket')).toBeVisible()
  return trip.id
}

async function savedDates(page: Page, tripId: string) {
  const plan = await api<{ entries: { startDate: string; endDate: string }[] }>(
    page,
    'GET',
    `/api/trips/${tripId}/plan`,
  )
  expect(plan.entries).toHaveLength(1)
  return [plan.entries[0]?.startDate, plan.entries[0]?.endDate]
}
