import type { Page } from '@playwright/test'
import { api, apiResponse, testLogin } from './api'

export const planner = '100000000000000002'
export const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
).toString('base64')

/** A new numeric Discord id per call, so a test has its own photo quota and upload limit. */
export function freshUser() {
  return `9${Date.now()}${Math.floor(1000 + Math.random() * 9000)}`
}

export async function login(page: Page, discordId: string) {
  await page.goto('/login')
  await testLogin(page, discordId)
}

const created = new WeakMap<Page, string[]>()

/** Deletes the trips made by {@link tripWithPhotos}, which frees the planner's photo quota. */
export async function deleteCreatedTrips(page: Page) {
  const ids = created.get(page) ?? []
  created.delete(page)
  if (ids.length === 0) return
  for (const id of ids) await apiResponse(page, 'DELETE', `/api/trips/${id}`)
}

/** A trip with "Kinkaku-ji" and three uploaded photos. Returns the trip and spot ids. */
export async function tripWithPhotos(page: Page, name: string, photos = 3) {
  const trip = await api<{ id: string }>(page, 'POST', '/api/trips', {
    data: {
      name,
      timezone: 'Asia/Tokyo',
      region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
    },
  })
  const spot = await api<{ id: string }>(
    page,
    'POST',
    `/api/trips/${trip.id}/spots`,
    {
      data: {
        title: 'Kinkaku-ji',
        lat: 35.0394,
        lng: 135.7292,
        baseCategory: 'maybe',
      },
    },
  )
  for (let index = 0; index < photos; index += 1) {
    await api(page, 'POST', `/api/spots/${spot.id}/images`, {
      multipart: {
        file: {
          name: `photo-${index}.png`,
          mimeType: 'image/png',
          buffer: Buffer.from(png, 'base64'),
        },
      },
    })
  }
  const made = { tripId: trip.id, spotId: spot.id }
  created.set(page, [...(created.get(page) ?? []), made.tripId])
  return made
}

/** Requests the low-data mode must not make (R-38-07..R-38-10). */
export const heavyRequest =
  /tiles\.openfreemap\.org|\/textures\/kind-symbols\.png|\/images\/[^/]+\/file|signature=|commons\.wikimedia|upload\.wikimedia|photo-suggestions|cdn\.discordapp\.com|\/src\/map\/TripMap|maplibre/

export function recordRequests(page: Page): string[] {
  const urls: string[] = []
  page.on('request', (request) => urls.push(request.url()))
  return urls
}

/** Gives every member in trip responses an avatar URL on Discord's host. */
export async function fakeAvatars(page: Page) {
  await page.route('https://cdn.discordapp.com/**', (route) => route.abort())
  const patch = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(patch)
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [
          key,
          key === 'avatarUrl'
            ? 'https://cdn.discordapp.com/avatars/1/a.png'
            : patch(inner),
        ]),
      )
    }
    return value
  }
  await page.route(
    /\/api\/trips(\/[^/?]+(\/members)?)?(\?.*)?$/,
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      const response = await route.fetch()
      if (!response.ok()) return route.fulfill({ response })
      await route.fulfill({ response, json: patch(await response.json()) })
    },
  )
}
