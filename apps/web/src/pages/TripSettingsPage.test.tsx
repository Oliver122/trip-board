/** @vitest-environment jsdom */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import type { SpotKind, Trip, TripRole } from '@tripboard/shared'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import * as client from '../kinds/client'
import { setKinds } from '../kinds/store'
import { listPlan } from '../plan/client'
import { listSpots } from '../spots/client'
import { shiftTrip, updateTrip } from '../trips/client'
import { TripSettingsPage } from './TripSettingsPage'

const state = vi.hoisted(() => ({
  role: 'owner' as string,
  /** Replaces the trip of the rendered page, as a live update does. */
  setTrip: (() => undefined) as (trip: Trip) => void,
  /** What `useTripData` gives; the spots and the plan are for the move dialog. */
  board: {
    spots: [],
    entries: [],
    setEntries: vi.fn(),
    replaceSpots: vi.fn(),
  } as Record<string, unknown>,
}))

vi.mock('../session', () => ({ useSession: () => ({ reload: vi.fn() }) }))
vi.mock('../kinds/client')
vi.mock('../plan/client')
vi.mock('../spots/client')
vi.mock('../trips/client')
vi.mock('../trips/trip-context', () => ({ useTripData: () => state.board }))

function tripWith(patch: Partial<Trip>): Trip {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Japan',
    role: state.role as TripRole,
    memberCount: 2,
    createdByName: 'Sven',
    startDate: null,
    endDate: null,
    timezone: 'Asia/Tokyo',
    updatedAt: '2026-10-11T10:00:00.000Z',
    region: { bbox: { minLng: 122, minLat: 24, maxLng: 146, maxLat: 46 } },
    members: [],
    unreadComments: 0,
    ...patch,
  }
}

const food: SpotKind = {
  id: 'k3',
  name: 'Food',
  preset: null,
  color: '#D9480F',
  symbol: 'food',
  sortOrder: 0,
  spotCount: 0,
}

function Board() {
  const [trip, setTrip] = useState(() => tripWith({}))
  state.setTrip = setTrip
  state.board = { ...state.board, trip, setTrip }
  return <TripSettingsPage />
}

function renderPage(role: TripRole, url = '/trips/trip-1/settings') {
  state.role = role
  setKinds(tripWith({}).id, [food], 12)
  vi.mocked(client.listKinds).mockResolvedValue({
    kinds: [food],
    limit: 12,
    count: 1,
  })
  vi.mocked(client.latestKindRequest).mockResolvedValue(null)
  render(
    <MemoryRouter initialEntries={[url]}>
      <Board />
    </MemoryRouter>,
  )
}

describe('trip settings kinds section', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    Element.prototype.scrollIntoView = vi.fn()
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it('T-32-02 shows the kinds section to admins and owners only', () => {
    for (const role of ['owner', 'admin'] as const) {
      renderPage(role)
      expect(screen.getByTestId('kinds-section')).toBeInTheDocument()
      cleanup()
    }
    for (const role of ['planner', 'visitor'] as const) {
      renderPage(role)
      expect(screen.queryByTestId('kinds-section')).toBeNull()
      expect(screen.getByRole('heading', { name: 'Japan' })).toBeInTheDocument()
      cleanup()
    }
  })

  it('T-32-03 scrolls to #kinds and focuses the heading', async () => {
    renderPage('admin', '/trips/trip-1/settings#kinds')
    const heading = screen.getByRole('heading', { name: 'Spot kinds' })
    await waitFor(() => expect(heading).toHaveFocus())
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })
})

describe('trip settings form and changes of other members', () => {
  const first = '2026-10-11T10:00:00.000Z'
  const second = '2026-10-11T10:05:00.000Z'
  const third = '2026-10-11T10:10:00.000Z'
  const nameField = () => screen.getByLabelText('Name')
  const startField = () => screen.getByLabelText('Start date')

  beforeEach(async () => {
    await i18n.changeLanguage('en')
    renderPage('planner')
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  function type(field: HTMLElement, value: string) {
    fireEvent.change(field, { target: { value } })
  }

  function save() {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  }

  function answerConflict(current: Trip) {
    vi.mocked(updateTrip).mockRejectedValueOnce(
      new ApiError(409, {
        error: 'conflict',
        current,
        updatedBy: { id: '00000000-0000-4000-8000-000000000002', name: 'Aiko' },
      }),
    )
  }

  it('T-75-01 a save after a live rename carries the first updatedAt, and the 409 opens the conflict dialog', async () => {
    const renamed = tripWith({ name: 'Nippon', updatedAt: second })
    answerConflict(renamed)
    type(startField(), '2026-04-01')
    act(() => state.setTrip(renamed))
    save()

    const dialog = await screen.findByTestId('conflict-dialog')
    expect(updateTrip).toHaveBeenCalledExactlyOnceWith(
      renamed.id,
      { name: 'Japan', startDate: '2026-04-01', endDate: null },
      first,
    )
    expect(dialog).toHaveTextContent('Aiko')
    expect(dialog).toHaveTextContent('Japan')
    expect(dialog).toHaveTextContent('Nippon')
  })

  it('T-75-02 an unchanged form shows a live update, a changed one keeps the typed values', () => {
    act(() => state.setTrip(tripWith({ name: 'Nippon', updatedAt: second })))
    expect(nameField()).toHaveValue('Nippon')

    // an answer that was read before the update above and arrives after it
    act(() => state.setTrip(tripWith({ name: 'Japan', updatedAt: first })))
    expect(nameField()).toHaveValue('Nippon')

    type(startField(), '2026-04-01')
    act(() => state.setTrip(tripWith({ name: 'Honshu', updatedAt: third })))
    expect(startField()).toHaveValue('2026-04-01')
    expect(nameField()).toHaveValue('Nippon')
  })

  it('T-75-02 dates nobody edited follow a trip someone else moved, and the save still finds the conflict', async () => {
    const dated = { startDate: '2026-04-01', endDate: '2026-04-14' }
    act(() => state.setTrip(tripWith({ ...dated, updatedAt: second })))
    type(nameField(), 'Nippon')
    const moved = tripWith({
      startDate: '2026-04-08',
      endDate: '2026-04-21',
      updatedAt: third,
    })
    act(() => state.setTrip(moved))
    expect(nameField()).toHaveValue('Nippon')
    expect(startField()).toHaveValue('2026-04-08')
    expect(screen.getByLabelText('End date')).toHaveValue('2026-04-21')

    answerConflict(moved)
    save()
    expect(await screen.findByTestId('conflict-dialog')).toBeInTheDocument()
    expect(vi.mocked(updateTrip).mock.calls[0]?.[2]).toBe(second)
  })

  it('T-75-03 a save after moving the trip here carries the updatedAt of the moved trip', async () => {
    const dated = { startDate: '2026-04-01', endDate: '2026-04-14' }
    act(() => state.setTrip(tripWith({ ...dated, updatedAt: second })))
    type(nameField(), 'Nippon')

    const moved = { startDate: '2026-04-08', endDate: '2026-04-21' }
    vi.mocked(shiftTrip).mockResolvedValueOnce(
      tripWith({ ...moved, updatedAt: third }),
    )
    vi.mocked(listPlan).mockResolvedValue([])
    vi.mocked(listSpots).mockResolvedValue({ spots: [], total: 0 })
    fireEvent.click(screen.getByRole('button', { name: 'Move trip…' }))
    type(screen.getByLabelText('New start date'), '2026-04-08')
    fireEvent.click(screen.getByRole('button', { name: 'Move trip' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(shiftTrip).toHaveBeenCalledExactlyOnceWith(
      tripWith({}).id,
      7,
      second,
    )

    vi.mocked(updateTrip).mockResolvedValueOnce(
      tripWith({ ...moved, name: 'Nippon', updatedAt: third }),
    )
    save()
    await waitFor(() =>
      expect(updateTrip).toHaveBeenCalledExactlyOnceWith(
        tripWith({}).id,
        { name: 'Nippon', ...moved },
        third,
      ),
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
    )
  })

  it('T-75-03 a second save carries the updatedAt of the first answer', async () => {
    vi.mocked(updateTrip)
      .mockResolvedValueOnce(tripWith({ name: 'Nippon', updatedAt: second }))
      .mockResolvedValueOnce(tripWith({ name: 'Honshu', updatedAt: third }))
    type(nameField(), ' Nippon ')
    save()
    // the stored name, without the spaces: the form counts as unchanged again
    await waitFor(() => expect(nameField()).toHaveValue('Nippon'))
    type(nameField(), 'Honshu')
    save()
    await waitFor(() => expect(updateTrip).toHaveBeenCalledTimes(2))
    expect(vi.mocked(updateTrip).mock.calls.map((call) => call[2])).toEqual([
      first,
      second,
    ])
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
    )
  })

  it('T-75-03 what is typed while a save runs stays', async () => {
    let answer: (trip: Trip) => void = () => undefined
    vi.mocked(updateTrip).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve
      }),
    )
    type(nameField(), 'Nippon')
    save()
    type(startField(), '2026-04-01')
    await act(async () =>
      answer(tripWith({ name: 'Nippon', updatedAt: second })),
    )
    expect(startField()).toHaveValue('2026-04-01')
  })

  it('T-75-03 a save after "use theirs" carries the updatedAt of their trip', async () => {
    answerConflict(tripWith({ name: 'Nippon', updatedAt: second }))
    vi.mocked(updateTrip).mockResolvedValueOnce(
      tripWith({ name: 'Nippon', startDate: '2026-04-02', updatedAt: third }),
    )
    type(startField(), '2026-04-01')
    save()
    fireEvent.click(await screen.findByTestId('conflict-theirs'))
    expect(screen.queryByTestId('conflict-dialog')).toBeNull()
    expect(nameField()).toHaveValue('Nippon')
    expect(startField()).toHaveValue('')

    type(startField(), '2026-04-02')
    save()
    await waitFor(() => expect(updateTrip).toHaveBeenCalledTimes(2))
    expect(vi.mocked(updateTrip).mock.calls[1]).toEqual([
      tripWith({}).id,
      { name: 'Nippon', startDate: '2026-04-02', endDate: null },
      second,
    ])
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
    )
  })

  it('T-75-03 "use theirs" keeps a live update that is newer than the conflict', async () => {
    answerConflict(tripWith({ name: 'Nippon', updatedAt: second }))
    type(startField(), '2026-04-01')
    save()
    await screen.findByTestId('conflict-dialog')
    act(() => state.setTrip(tripWith({ name: 'Honshu', updatedAt: third })))
    fireEvent.click(screen.getByTestId('conflict-theirs'))
    expect(nameField()).toHaveValue('Honshu')
    expect(screen.getByRole('heading', { name: 'Honshu' })).toBeInTheDocument()
  })
})
