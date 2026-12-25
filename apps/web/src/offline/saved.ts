import type { MeResponse } from '@tripboard/shared'
import type { SavedTrip, TripCopy } from './store'

type Store = (typeof import('./store'))['store']

/**
 * What this device keeps for a start without a connection (step 84). The store
 * loads on demand, and when the browser's storage is missing, blocked or full
 * the app works as if nothing was saved (R-84-02).
 */
async function attempt<T>(
  run: (store: Store) => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    const { store } = await import('./store')
    return await run(store)
  } catch {
    return fallback
  }
}

export const saveUser = (user: MeResponse) =>
  attempt((store) => store.saveUser(user), undefined)

export const savedUser = () => attempt((store) => store.readUser(), null)

export async function saveTrip(userId: string, copy: TripCopy): Promise<void> {
  await attempt((store) => store.saveTrip(userId, copy), undefined)
  keepTripPages()
}

let asked = false

/** Has the service worker keep the files of the board and the schedule too. */
function keepTripPages() {
  if (asked || !('serviceWorker' in navigator)) return
  asked = true
  void navigator.serviceWorker.ready.then((registration) =>
    registration.active?.postMessage('keep-trip-pages'),
  )
}

export const savedTrips = () =>
  attempt<SavedTrip[]>((store) => store.readTrips(), [])

export const savedTrip = async (id: string): Promise<SavedTrip | null> =>
  (await savedTrips()).find((saved) => saved.trip.id === id) ?? null

/** Forgets the saved trips that are not in the user's list of trips. */
export const keepSavedTrips = (ids: string[]) =>
  attempt((store) => store.keepTrips(ids), undefined)

export const forgetTrip = (id: string) =>
  attempt((store) => store.deleteTrip(id), undefined)

/** Logout, a 401 and another user leave nothing on the device (R-84-06). */
export const forgetAll = () => attempt((store) => store.clear(), undefined)
