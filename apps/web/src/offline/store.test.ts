import 'fake-indexeddb/auto'
import type { MeResponse, Trip } from '@tripboard/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  forgetAll,
  forgetTrip,
  keepSavedTrips,
  savedTrip,
  savedTrips,
  savedUser,
  saveTrip,
  saveUser,
} from './saved'
import { keptTrips } from './store'

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const user = (n: number): MeResponse => ({
  id: id(n),
  discordId: '100000000000000001',
  username: `user${n}`,
  displayName: `User ${n}`,
  avatarUrl: 'https://cdn.discordapp.com/a.png',
  locale: 'en',
  appRole: 'user',
  notifyMessages: false,
  notifyMentions: false,
  discordNotificationsAvailable: false,
  compressPhotos: true,
})

const trip = (n: number): Trip => ({
  id: id(n),
  name: `Trip ${n}`,
  role: 'owner',
  memberCount: 1,
  createdByName: null,
  startDate: null,
  endDate: null,
  timezone: 'Asia/Tokyo',
  region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
  members: [],
  unreadComments: 0,
})

const copy = (n: number) => ({
  trip: trip(n),
  spots: [],
  total: 0,
  entries: [],
})

const names = async () => (await savedTrips()).map((saved) => saved.trip.name)

let now = 1_000

beforeEach(async () => {
  now = 1_000
  vi.spyOn(Date, 'now').mockImplementation(() => (now += 1_000))
  await forgetAll()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('saved trips (T-84-01)', () => {
  it('T-84-01 returns a saved trip with the time it was saved', async () => {
    await saveUser(user(1))
    await saveTrip(id(1), copy(11))
    expect(await savedTrip(id(11))).toEqual({
      ...copy(11),
      savedAt: expect.any(Number),
    })
    expect(await savedTrip(id(12))).toBeNull()
  })

  it('T-84-01 keeps the 5 trips opened last and drops the oldest', async () => {
    await saveUser(user(1))
    for (let n = 1; n <= keptTrips; n += 1) await saveTrip(id(1), copy(n))
    // Opened again, so trip 2 is now the oldest.
    await saveTrip(id(1), copy(1))
    await saveTrip(id(1), copy(6))
    expect(await names()).toEqual([
      'Trip 6',
      'Trip 1',
      'Trip 5',
      'Trip 4',
      'Trip 3',
    ])
  })

  it('T-84-01 forgets one trip, and those no longer in the list of trips', async () => {
    await saveUser(user(1))
    for (const n of [1, 2, 3]) await saveTrip(id(1), copy(n))
    await forgetTrip(id(1))
    expect(await names()).toEqual(['Trip 3', 'Trip 2'])
    await keepSavedTrips([id(2)])
    expect(await names()).toEqual(['Trip 2'])
  })

  it('T-84-01 logout empties the store, and a late save does not refill it', async () => {
    await saveUser(user(1))
    await saveTrip(id(1), copy(1))
    await forgetAll()
    await saveTrip(id(1), copy(1))
    expect(await savedUser()).toBeNull()
    await saveUser(user(1))
    expect(await names()).toEqual([])
  })

  it('T-84-01 another user empties the store, the same user does not', async () => {
    await saveUser(user(1))
    await saveTrip(id(1), copy(1))
    await saveUser({ ...user(1), locale: 'de' })
    expect(await names()).toEqual(['Trip 1'])
    expect(await savedUser()).toMatchObject({ id: id(1), locale: 'de' })
    await saveUser(user(2))
    expect(await names()).toEqual([])
  })

  it('T-84-01 ignores a copy in a shape this version does not know', async () => {
    await saveUser(user(1))
    await saveTrip(id(1), {
      ...copy(1),
      trip: { id: id(1) } as unknown as Trip,
    })
    expect(await names()).toEqual([])
  })

  it('T-84-01 a missing or throwing IndexedDB changes nothing', async () => {
    const broken = {
      open: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    }
    for (const value of [undefined, broken]) {
      vi.stubGlobal('indexedDB', value)
      await expect(saveUser(user(1))).resolves.toBeUndefined()
      await expect(saveTrip(id(1), copy(1))).resolves.toBeUndefined()
      await expect(forgetAll()).resolves.toBeUndefined()
      expect(await savedUser()).toBeNull()
      expect(await savedTrips()).toEqual([])
    }
  })
})
