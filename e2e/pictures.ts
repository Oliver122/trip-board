import type { Locator, Page } from './fixtures'

/** The photos of the big pictures specs, in book order (step 57). */
type Shot = {
  id: string
  width: number
  height: number
  point: { lng: number; lat: number } | null
}

const shibuya = { lng: 139.7022, lat: 35.6582 }
/** The middle of the three photos that lie within 100 m of each other. */
export const kyoto = { lng: 135.76845, lat: 35.0119 }
export const sapporo = { lng: 141.3545, lat: 43.0621 }

const idOf = (index: number) =>
  `57000000-0000-4000-8000-${String(index).padStart(12, '0')}`

const shot = (
  index: number,
  point: Shot['point'],
  width = 1200,
  height = 800,
): Shot => ({ id: idOf(index), width, height, point })

export const shots = {
  /** The airport at home, far outside the trip region. */
  outside: shot(1, { lng: 8.5706, lat: 50.0333 }, 800, 1200),
  samePoint: [2, 3, 4, 5, 6].map((index) => shot(index, shibuya)),
  close: [
    shot(7, { lng: 135.7681, lat: 35.0116 }),
    shot(8, { lng: 135.7688, lat: 35.0116 }),
    shot(9, { lng: 135.7681, lat: 35.0122 }),
  ],
  cities: [
    shot(10, { lng: 130.4017, lat: 33.5902 }, 2400, 800),
    shot(11, { lng: 132.4553, lat: 34.3853 }, 900, 900),
    shot(12, sapporo),
  ],
  unplaced: [shot(13, null), shot(14, null)],
}

export const placedShots = [
  shots.outside,
  ...shots.samePoint,
  ...shots.close,
  ...shots.cities,
]
export const allShots = [...placedShots, ...shots.unplaced]
export { shibuya }

/** Answers the photo list, the files and the place names without the server. */
export async function routePhotos(page: Page, list: Shot[]) {
  const photos = list.map((item, index) => ({
    id: item.id,
    tripId: '10000000-0000-0000-0000-000000000001',
    url: `/images/${item.id}/file`,
    width: item.width,
    height: item.height,
    bytes: 250_000,
    lat: item.point?.lat ?? null,
    lng: item.point?.lng ?? null,
    takenAt: `2026-04-${String(10 + index).padStart(2, '0')}T10:00:00`,
    spotId: null,
    spotTitle: null,
    placeSource: item.point ? 'exif' : null,
    caption: null,
    uploadedBy: null,
    createdAt: '2026-05-01T00:00:00.000Z',
    zoom: null,
    original: null,
  }))
  await page.route('**/api/trips/*/photos', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { photos, uploadsEnabled: true } })
      : route.fallback(),
  )
  await page.route('**/api/images/*/file*', (route) => {
    const item = list.find(({ id }) => route.request().url().includes(id))
    if (!item) return route.fallback()
    const { width, height } = item
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#3b7a8c"/><circle cx="50%" cy="50%" r="200" fill="#f2c14e"/></svg>`,
    })
  })
  await page.route('**/api/geocode/reverse**', (route) =>
    route.fulfill({ json: { label: 'Japan', lat: 35.66, lng: 139.7 } }),
  )
}

/** The card or stack that holds the photo. */
export const pictureOf = (page: Page, id: string): Locator =>
  page.locator(`[data-pictures~="${id}"]`)

/** All photos on the map: the single cards and the numbers on the stacks. */
export function pictureTotal(page: Page) {
  return page
    .getByTestId('pictures')
    .evaluate(
      (root) =>
        root.querySelectorAll('[data-testid="picture-card"]').length +
        [...root.querySelectorAll('[data-testid="picture-count"]')].reduce(
          (sum, badge) => sum + Number(badge.textContent),
          0,
        ),
    )
}
