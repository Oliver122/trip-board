import { expectNoSeriousViolations } from './a11y'
import { api, apiResponse, testLogin } from './api'
import { answerConfirm } from './confirm'
import { expect, test, type Page } from './fixtures'
import { showLocale } from './locale'
import { freshUser } from './low-data'
import { waitForMap } from './map'

const question = 'Discard unsaved changes?'

/** A new user's trip with two spots; *First spot* has one comment. */
async function setup(page: Page) {
  await page.goto('/login')
  await testLogin(page, freshUser())
  await showLocale(page, 'en')
  const post = (path: string, data: unknown) =>
    api<{ id: string }>(page, 'POST', path, { data })
  const trip = await post('/api/trips', {
    name: 'Kept text',
    timezone: 'Asia/Tokyo',
    region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
  })
  const spot = (title: string, lng: number) =>
    post(`/api/trips/${trip.id}/spots`, {
      title,
      lat: 35,
      lng,
      baseCategory: 'maybe',
      address: 'Japan',
    })
  const first = await spot('First spot', 136)
  const second = await spot('Second spot', 138)
  await post(`/api/spots/${first.id}/comments`, { body: 'Go early' })
  return { tripId: trip.id, first: first.id, second: second.id }
}

const removeTrip = (page: Page, tripId: string) =>
  apiResponse(page, 'DELETE', `/api/trips/${tripId}`)

// The open panel covers the list, so the card is clicked through the DOM.
const pick = (page: Page, spotId: string) =>
  page.getByTestId(`card-${spotId}`).dispatchEvent('click')

const composer = (page: Page) =>
  page.getByRole('textbox', { name: 'Add a comment' })
const titleField = (page: Page) =>
  page.getByRole('textbox', { name: 'Title', exact: true })
const closePanel = async (page: Page) => {
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test.describe('at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('T-76-01 an unsent comment and an unsent update are still there', async ({
    page,
  }) => {
    test.setTimeout(60_000)
    const { tripId, first, second } = await setup(page)
    try {
      await page.goto(`/trips/${tripId}`)
      await pick(page, first)
      await composer(page).fill('Half a thought')

      await pick(page, second)
      await expect(titleField(page)).toHaveValue('Second spot')
      await expect(composer(page)).toHaveValue('')
      await pick(page, first)
      await expect(titleField(page)).toHaveValue('First spot')
      await expect(composer(page)).toHaveValue('Half a thought')

      await closePanel(page)
      await page.getByRole('link', { name: 'Schedule' }).click()
      await expect(
        page.getByRole('heading', { name: 'Schedule' }),
      ).toBeVisible()
      await page.getByRole('link', { name: 'Board', exact: true }).click()
      await pick(page, first)
      await expect(composer(page)).toHaveValue('Half a thought')

      // Photos and comments load above Send and move it: a click that starts
      // before they are in is released beside the button and sends nothing.
      await expect(page.getByText('No photos yet')).toBeVisible()
      await expect(page.getByTestId('comment')).toHaveCount(1)
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await expect(page.getByTestId('comment')).toHaveCount(2)
      await expect(composer(page)).toHaveValue('')
      await closePanel(page)
      await pick(page, first)
      await expect(composer(page)).toHaveValue('')
      await closePanel(page)

      const update = page.getByRole('textbox', { name: 'Update to the trip' })
      await page.getByTestId('news-button').click()
      await update.fill('Trains are')
      await closePanel(page)
      await page.getByTestId('news-button').click()
      await expect(update).toHaveValue('Trains are')
    } finally {
      await removeTrip(page, tripId)
    }
  })

  test('T-76-03 the entry dialog asks before a click beside it drops its fields', async ({
    page,
  }) => {
    const { tripId } = await setup(page)
    try {
      await page.goto(`/trips/${tripId}/schedule`)
      await waitForMap(page)
      await page.getByTestId('add-bucket').click()
      const dialog = page.getByRole('dialog', { name: 'New bucket' })
      await dialog.getByLabel('Title').fill('Kyoto days')

      // At this width the dialog covers the list; beside it is the map.
      const beside = () =>
        page
          .locator('.maplibregl-canvas')
          .click({ position: { x: 300, y: 300 } })
      await beside()
      await expect(page.getByTestId('confirm-dialog')).toContainText(question)
      await expectNoSeriousViolations(page, {
        include: '[data-testid="confirm-dialog"]',
      })
      await answerConfirm(page, 'dismiss')
      await expect(dialog.getByLabel('Title')).toHaveValue('Kyoto days')

      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await answerConfirm(page, 'accept')
      await expect(dialog).toHaveCount(0)

      await page.getByTestId('add-bucket').click()
      await expect(dialog.getByLabel('Title')).toHaveValue('')
      await beside()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    } finally {
      await removeTrip(page, tripId)
    }
  })
})

test.describe('at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('T-76-02 opening another section keeps the comment and the edit', async ({
    page,
  }) => {
    const { tripId, first } = await setup(page)
    try {
      await page.goto(`/trips/${tripId}?spot=${first}`)
      const panel = page.getByRole('dialog')
      const comments = panel.getByTestId('section-comments')
      const photos = panel.getByTestId('section-photos')
      const edit = panel.getByRole('textbox', { name: 'Edit comment' })
      await comments.click()
      await composer(page).fill('Half a thought')
      await panel.getByRole('button', { name: 'Edit', exact: true }).click()
      await edit.fill('Go very early')

      await photos.click()
      await expect(photos).toHaveAttribute('aria-expanded', 'true')
      await expect(composer(page)).toHaveCount(0)
      await comments.click()
      await expect(composer(page)).toHaveValue('Half a thought')
      await expect(edit).toHaveValue('Go very early')

      // Also asked while the section with the edit is collapsed.
      await photos.click()
      await panel.getByRole('button', { name: 'Back', exact: true }).click()
      await expect(page.getByTestId('confirm-dialog')).toContainText(question)
      await answerConfirm(page, 'dismiss')
      await comments.click()
      await expect(edit).toHaveValue('Go very early')
    } finally {
      await removeTrip(page, tripId)
    }
  })
})
