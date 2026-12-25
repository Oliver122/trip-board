/** @vitest-environment jsdom */
import 'fake-indexeddb/auto'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import type { PlanEntry, Spot } from '@tripboard/shared'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../components/ui/confirm'
import { BoardPage } from '../pages/BoardPage'
import { SchedulePage } from '../pages/SchedulePage'
import { TripLayout } from '../pages/TripLayout'
import { TripsPage } from '../pages/TripsPage'
import { RequireAuth } from '../RequireAuth'
import { SessionProvider } from '../session'
import { ThemeProvider } from '../theme'
import { useMapScene, useTripData, type MapScene } from '../trips/trip-context'
import { forgetAll, savedTrip, savedUser, saveTrip, saveUser } from './saved'

vi.mock('../map/MapView', () => ({ MapView: () => <div data-testid="map" /> }))
vi.mock('../live/use-trip-events', () => ({ useTripEvents: () => undefined }))

const tripId = '00000000-0000-4000-8000-000000000011'
const me = {
  id: '00000000-0000-4000-8000-000000000001',
  discordId: '100000000000000001',
  username: 'sven',
  displayName: 'Sven',
  avatarUrl: null,
  locale: 'en' as const,
  appRole: 'user' as const,
  notifyMessages: false,
  notifyMentions: false,
  discordNotificationsAvailable: false,
  compressPhotos: true,
}
const trip = {
  id: tripId,
  name: 'Saved trip',
  role: 'owner' as const,
  memberCount: 1,
  createdByName: null,
  startDate: null,
  endDate: null,
  timezone: 'Asia/Tokyo',
  region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
  members: [],
  unreadComments: 0,
}

const spotId = '20000000-0000-4000-8000-000000000001'
const spot: Spot = {
  id: spotId,
  tripId,
  title: 'Ryokan',
  address: '1 Gion, Kyoto',
  lat: 35,
  lng: 135.7,
  baseCategory: 'kind',
  displayCategory: 'planned',
  kinds: [
    {
      id: '30000000-0000-4000-8000-000000000001',
      name: 'Inn',
      preset: null,
      color: '#E5484D',
      symbol: 'exclamation',
    },
  ],
  planCount: 1,
  firstScheduledAt: null,
  stayFrom: null,
  stayTo: null,
  primary: false,
  info: 'Ring the bell twice',
  link: null,
  createdBy: null,
  commentCount: 0,
  unreadComments: 0,
  voteCount: 0,
  voted: false,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
}
const entry: PlanEntry = {
  id: '40000000-0000-4000-8000-000000000001',
  tripId,
  type: 'bucket',
  title: 'Kyoto days',
  startDate: '2026-04-12',
  endDate: '2026-04-16',
  startTime: null,
  endTime: null,
  info: null,
  sortOrder: 0,
  outsideTripDates: false,
  color: null,
  home: null,
  spots: [
    {
      id: '50000000-0000-4000-8000-000000000001',
      spotId,
      title: 'Ryokan',
      visitDate: '2026-04-13',
      visitTime: null,
      info: 'Check in at 3',
      sortOrder: 0,
    },
  ],
}

type Reply = 'network' | number | object
let replies: Record<string, Reply>

const online = {
  '/api/me': me,
  '/api/trips': { trips: [trip] },
  [`/api/trips/${tripId}`]: { ...trip, name: 'Fresh trip' },
  [`/api/trips/${tripId}/spots`]: { spots: [], total: 0 },
}

const scene: MapScene = {
  spots: [],
  selectedId: null,
  hoverId: null,
  placing: false,
  draft: null,
  highlightIds: [],
  focus: null,
  flyTo: null,
}

function Probe() {
  // The map opens once the page has given its spots (C-APP-45).
  useMapScene(scene, { onSelect: () => undefined, onHover: () => undefined })
  const data = useTripData()
  return (
    <p data-testid="trip">{`${data.trip.name} ${data.trip.role} ${data.entries?.length ?? 'no plan'}`}</p>
  )
}

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <SessionProvider>
          <Routes>
            <Route
              element={
                <RequireAuth>
                  <Outlet />
                </RequireAuth>
              }
            >
              <Route path="/trips" element={<TripsPage />} />
              <Route path="/account" element={<p data-testid="account" />} />
              <Route path="/trips/:id" element={<TripLayout />}>
                <Route index element={<Probe />} />
                <Route path="photos" element={<Probe />} />
              </Route>
            </Route>
            <Route path="/login" element={<p data-testid="login" />} />
          </Routes>
        </SessionProvider>
      </ThemeProvider>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  Element.prototype.scrollIntoView = () => undefined
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  replies = {}
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const reply = replies[input.split('?')[0]!] ?? 'network'
      if (reply === 'network') throw new TypeError('offline')
      const status = typeof reply === 'number' ? reply : 200
      return new Response(JSON.stringify(status === 200 ? reply : {}), {
        status,
      })
    }),
  )
  await forgetAll()
  await saveUser(me)
  await saveTrip(me.id, { trip, spots: [], total: 0, entries: [] })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the trip pages without a connection (R-84-04)', () => {
  function openPages(path: string) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider>
          <SessionProvider>
            <ConfirmProvider>
              <Routes>
                <Route
                  path="/trips/:id"
                  element={
                    <RequireAuth>
                      <TripLayout />
                    </RequireAuth>
                  }
                >
                  <Route index element={<BoardPage />} />
                  <Route path="schedule" element={<SchedulePage />} />
                </Route>
              </Routes>
            </ConfirmProvider>
          </SessionProvider>
        </ThemeProvider>
      </MemoryRouter>,
    )
  }

  beforeEach(() =>
    saveTrip(me.id, { trip, spots: [spot], total: 1, entries: [entry] }),
  )

  it('shows the schedule with addresses and notes and nothing to change it', async () => {
    openPages(`/trips/${tripId}/schedule`)
    expect(await screen.findByText('1 Gion, Kyoto')).toBeInTheDocument()
    expect(screen.getByText('Check in at 3')).toBeInTheDocument()
    for (const id of ['add-bucket', 'add-single', `add-spot-${entry.id}`]) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    expect(screen.queryByRole('button', { name: /^(Edit|Actions for)/ })).toBe(
      null,
    )
  })

  it('shows every spot in the list, also with filters in the address', async () => {
    openPages(`/trips/${tripId}?q=nothing`)
    fireEvent.click(await screen.findByTestId(`card-${spotId}`))
    expect(await screen.findByDisplayValue('1 Gion, Kyoto')).toHaveAttribute(
      'readonly',
    )
    expect(screen.getByDisplayValue('Ring the bell twice')).toHaveAttribute(
      'readonly',
    )
    expect(screen.getByText('Inn')).toBeInTheDocument()
    for (const id of ['add-new', 'spot-delete', 'only-visible']) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
  })
})

describe('without a connection', () => {
  it('T-84-01 a network failure shows the saved trip, read-only and with the banner', async () => {
    open(`/trips/${tripId}`)
    expect(await screen.findByTestId('trip')).toHaveTextContent(
      'Saved trip visitor 0',
    )
    expect(screen.getByTestId('offline-banner')).toHaveTextContent(
      /^Offline – saved .+/,
    )
    expect(screen.getByTestId('map-offline')).toBeInTheDocument()
    expect(screen.queryByTestId('map')).toBeNull()
  })

  it('lists the saved trips without the button for a new one', async () => {
    open('/trips')
    expect(await screen.findByText('Saved trip')).toBeInTheDocument()
    expect(screen.getByTestId('offline-banner')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New trip' })).toBeNull()
  })

  it('says that other pages need a connection', async () => {
    open('/account')
    expect(
      await screen.findByText('This page needs a connection.'),
    ).toBeInTheDocument()
    expect(screen.queryByTestId('account')).toBeNull()
    cleanup()
    open(`/trips/${tripId}/photos`)
    expect(
      await screen.findByText('This page needs a connection.'),
    ).toBeInTheDocument()
    expect(screen.queryByTestId('trip')).toBeNull()
  })

  it('T-84-01 a server error does not show saved data', async () => {
    replies = { '/api/me': me, [`/api/trips/${tripId}`]: 500 }
    replies[`/api/trips/${tripId}/spots`] = 500
    open(`/trips/${tripId}`)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByTestId('trip')).toBeNull()
  })

  it('T-84-01 a 404 shows no saved data and deletes the copy', async () => {
    replies = { ...online, [`/api/trips/${tripId}`]: 404 }
    open(`/trips/${tripId}`)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByTestId('trip')).toBeNull()
    await waitFor(async () => expect(await savedTrip(tripId)).toBeNull())
  })

  it('T-84-01 a 401 shows no saved data and deletes everything', async () => {
    replies = { '/api/me': 401 }
    open(`/trips/${tripId}`)
    expect(await screen.findByTestId('login')).toBeInTheDocument()
    await waitFor(async () => expect(await savedUser()).toBeNull())
    expect(await savedTrip(tripId)).toBeNull()
  })

  it('loads fresh data and allows changes when the connection is back (R-84-05)', async () => {
    open(`/trips/${tripId}`)
    await screen.findByTestId('offline-banner')
    // A server that answers with an error does not take the saved copy away.
    replies = { '/api/me': 502, [`/api/trips/${tripId}`]: 502 }
    fireEvent(window, new Event('online'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.getByTestId('trip')).toHaveTextContent('Saved trip')

    replies = online
    fireEvent(window, new Event('online'))
    await waitFor(() =>
      expect(screen.getByTestId('trip')).toHaveTextContent('Fresh trip owner'),
    )
    expect(screen.queryByTestId('offline-banner')).toBeNull()
    expect(screen.getByTestId('map')).toBeInTheDocument()
  })
})
