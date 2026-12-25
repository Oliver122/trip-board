import {
  meResponseSchema,
  planListSchema,
  spotListSchema,
  tripSchema,
  type MeResponse,
  type PlanEntry,
  type Spot,
  type Trip,
} from '@tripboard/shared'

/** How many trips stay on the device, the most recently opened ones (R-84-02). */
export const keptTrips = 5

export type TripCopy = {
  trip: Trip
  spots: Spot[]
  total: number
  entries: PlanEntry[]
}
/** A saved trip and when it was loaded (milliseconds). */
export type SavedTrip = TripCopy & { savedAt: number }

type TripRow = SavedTrip & { id: string; userId: string }

const userKey = 'me'

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Runs `work` in one transaction over both stores; rejects when it fails. */
async function transact<T>(
  mode: IDBTransactionMode,
  work: (user: IDBObjectStore, trips: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const opening = indexedDB.open('tripboard', 1)
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('user')
    opening.result.createObjectStore('trips', { keyPath: 'id' })
  }
  const db = await result(opening)
  try {
    const tx = db.transaction(['user', 'trips'], mode)
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
    const [value] = await Promise.all([
      work(tx.objectStore('user'), tx.objectStore('trips')),
      done,
    ])
    return value
  } finally {
    db.close()
  }
}

/** Keeps the signed-in user; another user first loses everything saved (R-84-06). */
function saveUser(user: MeResponse): Promise<void> {
  return transact('readwrite', async (users, trips) => {
    const previous = await result<MeResponse | undefined>(users.get(userKey))
    if (previous?.id !== user.id) await result(trips.clear())
    await result(users.put(user, userKey))
  })
}

async function readUser(): Promise<MeResponse | null> {
  const raw = await transact('readonly', (users) => result(users.get(userKey)))
  const parsed = meResponseSchema.safeParse(raw)
  // Avatars come from Discord, so without a connection the initial shows.
  return parsed.success ? { ...parsed.data, avatarUrl: null } : null
}

/**
 * Saves a trip and drops the oldest beyond `keptTrips`. Does nothing for a
 * user who is not the saved one: a save still running at logout must not
 * bring the trip back.
 */
function saveTrip(userId: string, copy: TripCopy): Promise<void> {
  return transact('readwrite', async (users, trips) => {
    const user = await result<MeResponse | undefined>(users.get(userKey))
    if (user?.id !== userId) return
    const row: TripRow = {
      ...copy,
      id: copy.trip.id,
      userId,
      savedAt: Date.now(),
    }
    await result(trips.put(row))
    const rows = await result<TripRow[]>(trips.getAll())
    const dropped = rows
      .filter((other) => other.id !== row.id)
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(keptTrips - 1)
    for (const old of dropped) await result(trips.delete(old.id))
  })
}

/** The saved trips of the saved user, the most recently opened first. */
async function readTrips(): Promise<SavedTrip[]> {
  const [user, rows] = await transact('readonly', async (users, trips) => [
    await result<MeResponse | undefined>(users.get(userKey)),
    await result<TripRow[]>(trips.getAll()),
  ])
  return rows
    .filter((row) => row.userId === user?.id)
    .sort((a, b) => b.savedAt - a.savedAt)
    .flatMap((row) => parseRow(row) ?? [])
}

/** Null for a copy that an older version of the app saved in another shape. */
function parseRow(row: TripRow): SavedTrip | null {
  const trip = tripSchema.safeParse(row.trip)
  const spots = spotListSchema.safeParse(row)
  const plan = planListSchema.safeParse(row)
  if (!trip.success || !spots.success || !plan.success) return null
  return {
    trip: {
      ...trip.data,
      members: trip.data.members.map((member) => ({
        ...member,
        avatarUrl: null,
      })),
    },
    ...spots.data,
    ...plan.data,
    savedAt: row.savedAt,
  }
}

/** Drops every saved trip the user can no longer open. */
function keepTrips(ids: string[]): Promise<void> {
  return transact('readwrite', async (_users, trips) => {
    for (const key of await result(trips.getAllKeys())) {
      if (!ids.includes(String(key))) await result(trips.delete(key))
    }
  })
}

function deleteTrip(id: string): Promise<void> {
  return transact('readwrite', async (_users, trips) => {
    await result(trips.delete(id))
  })
}

function clear(): Promise<void> {
  return transact('readwrite', async (users, trips) => {
    await Promise.all([result(users.clear()), result(trips.clear())])
  })
}

/** One object, so `saved.ts` can hand the module it loads on demand around. */
export const store = {
  saveUser,
  readUser,
  saveTrip,
  readTrips,
  keepTrips,
  deleteTrip,
  clear,
}
