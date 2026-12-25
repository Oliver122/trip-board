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
import type { Spot, SpotDetail, Trip } from '@tripboard/shared'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import { onRefetchFailed } from '../live/bus'
import * as spotsClient from '../spots/client'
import { TripProvider } from '../trips/trip-context'
import { BoardPage } from './BoardPage'

type Answer = { spots: Spot[]; total: number }

const live = vi.hoisted(() => ({
  replaceSpots: (() => undefined) as (spots: unknown[], total: number) => void,
}))

vi.mock('../live/use-trip-events', () => ({
  useTripEvents: (_id: string, refresh: typeof live) => {
    live.replaceSpots = refresh.replaceSpots
  },
}))
vi.mock('../session', () => {
  const session = { reload: vi.fn() }
  return { useSession: () => session }
})
vi.mock('../components/ui/confirm', () => ({
  useConfirm: () => async () => true,
}))
vi.mock('../kinds/store', () => {
  // The same array on every render, as the store returns it.
  const store = { kinds: [] }
  return { useTripKinds: () => store }
})
vi.mock('../plan/client', async (original) => ({
  ...(await original<typeof import('../plan/client')>()),
  listPlan: vi.fn(async () => []),
}))
vi.mock('../trips/client', async (original) => ({
  ...(await original<typeof import('../trips/client')>()),
  getTrip: vi.fn(async () => trip),
}))
vi.mock('../spots/client', async (original) => ({
  ...(await original<typeof import('../spots/client')>()),
  listSpots: vi.fn(),
  getSpot: vi.fn(),
  setVote: vi.fn(),
  updateSpot: vi.fn(),
}))
vi.mock('../spots/SpotToolbar', () => ({
  SpotToolbar: ({
    searchDraft,
    onSearchDraft,
  }: {
    searchDraft: string
    onSearchDraft: (value: string) => void
  }) => (
    <input
      aria-label="stub-search"
      value={searchDraft}
      onChange={(event) => onSearchDraft(event.target.value)}
    />
  ),
}))
vi.mock('../spots/SpotPanel', () => ({
  SpotPanel: ({
    onSubmit,
    vote,
  }: {
    onSubmit: () => void
    vote: ReactNode
  }) => (
    <>
      <input type="checkbox" aria-label="stub-save" onChange={onSubmit} />
      {vote}
    </>
  ),
}))

const trip = {
  id: 't1',
  name: 'Sardinia',
  timezone: 'Europe/Rome',
  role: 'owner',
  members: [],
} as unknown as Trip

function spot(id: string, title: string): Spot {
  return {
    id,
    tripId: 't1',
    title,
    address: null,
    lat: 40.1,
    lng: 9.7,
    baseCategory: 'kind',
    displayCategory: 'kind',
    kinds: [],
    planCount: 0,
    firstScheduledAt: null,
    stayFrom: null,
    stayTo: null,
    primary: false,
    info: null,
    link: null,
    createdBy: null,
    commentCount: 0,
    unreadComments: 0,
    voteCount: 0,
    voted: false,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  }
}

const beach = spot('s1', 'Beach')
const cave = spot('s2', 'Cave')
const tower = spot('s3', 'Tower')
const all = [beach, cave, tower]

/** Every list request stays open until the test answers it. */
let requests: {
  q: string
  answer: (spots: Spot[]) => Promise<void>
  fail: () => Promise<void>
}[] = []

function open(search: string, savedAt: number | null = null) {
  render(
    <MemoryRouter initialEntries={[`/trips/t1${search}`]}>
      <TripProvider
        trip={trip}
        spots={all}
        total={all.length}
        savedAt={savedAt}
      >
        <Routes>
          <Route path="/trips/:id" element={<BoardPage />} />
        </Routes>
      </TripProvider>
    </MemoryRouter>,
  )
}

function titles() {
  return Array.from(document.querySelectorAll('[id^="spot-card-"]')).map(
    (card) => all.find((s) => card.id === `spot-card-${s.id}`)?.title,
  )
}

async function search(q: string, count: number) {
  fireEvent.change(screen.getByLabelText('stub-search'), {
    target: { value: q },
  })
  await waitFor(() => expect(requests).toHaveLength(count))
}

describe('the filtered board list', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    Element.prototype.scrollIntoView = vi.fn()
    requests = []
    vi.mocked(spotsClient.listSpots).mockImplementation(
      (_id, query) =>
        new Promise<Answer>((resolve, reject) => {
          requests.push({
            q: query.q,
            answer: (spots) => act(async () => resolve({ spots, total: 3 })),
            fail: () => act(async () => reject(new ApiError(500))),
          })
        }),
    )
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('T-72-03 ignores a late answer to an older query', async () => {
    open('')
    await search('b', 1)
    await search('cave', 2)
    await requests[1]!.answer([cave])
    expect(titles()).toEqual(['Cave'])
    await requests[0]!.answer([beach])
    expect(titles()).toEqual(['Cave'])
    expect(requests.map((request) => request.q)).toEqual(['b', 'cave'])
  })

  it('T-72-03 keeps the trip total when a spot of the result is opened and saved', async () => {
    vi.mocked(spotsClient.getSpot).mockResolvedValue({
      ...beach,
      plans: [],
    } as unknown as SpotDetail)
    vi.mocked(spotsClient.updateSpot).mockResolvedValue(beach)
    open('?q=beach')
    await requests[0]!.answer([beach])
    const count = screen.getByTestId('spot-count')
    expect(count).toHaveTextContent('1 of 3 spots')

    fireEvent.click(document.getElementById('spot-card-s1')!)
    fireEvent.click(await screen.findByLabelText('stub-save'))
    await waitFor(() => expect(spotsClient.updateSpot).toHaveBeenCalled())
    expect(spotsClient.getSpot).toHaveBeenCalled()
    expect(count).toHaveTextContent('1 of 3 spots')

    // The saved spot may no longer match: the result is asked for again.
    await waitFor(() => expect(requests).toHaveLength(2))
    await requests[1]!.answer([])
    expect(titles()).toEqual([])
    expect(count).toHaveTextContent('0 of 3 spots')
    expect(screen.getByText('No spots match your filters')).toBeVisible()
  })

  it('asks for the result again after an own vote, which sends no live event', async () => {
    const voted = { ...cave, voteCount: 1, voted: true }
    vi.mocked(spotsClient.getSpot).mockResolvedValue({
      ...cave,
      plans: [],
      voterIds: [],
    } as unknown as SpotDetail)
    vi.mocked(spotsClient.setVote).mockResolvedValue(undefined)
    open('?sort=votes')
    await requests[0]!.answer(all)
    fireEvent.click(document.getElementById('spot-card-s2')!)
    fireEvent.click(await screen.findByRole('button', { name: 'I want to go' }))
    await waitFor(() => expect(requests).toHaveLength(2))
    expect(spotsClient.setVote).toHaveBeenCalledWith('s2', true)
    expect(titles()).toEqual(['Beach', 'Cave', 'Tower'])
    await requests[1]!.answer([voted, beach, tower])
    expect(titles()).toEqual(['Cave', 'Beach', 'Tower'])
  })

  it('asks for the result again when a live change replaced the trip list', async () => {
    open('?q=e')
    await requests[0]!.answer([beach, cave])
    act(() => live.replaceSpots(all, 3))
    await waitFor(() => expect(requests).toHaveLength(2))
    const list = screen.getByTestId('spot-list-items')
    expect(list).toHaveAttribute('aria-busy', 'true')
    expect(titles()).toEqual(['Beach', 'Cave'])
    await requests[1]!.answer(all)
    expect(list).toHaveAttribute('aria-busy', 'false')
    expect(titles()).toEqual(['Beach', 'Cave', 'Tower'])
  })

  it('T-71-02 asks for another try only when a result fails after a live change', async () => {
    const failed = vi.fn()
    const stop = onRefetchFailed(failed)
    open('?q=e')
    await requests[0]!.fail()
    expect(failed).not.toHaveBeenCalled()
    act(() => live.replaceSpots(all, 3))
    await waitFor(() => expect(requests).toHaveLength(2))
    await requests[1]!.fail()
    expect(failed).toHaveBeenCalledTimes(1)
    stop()
  })

  it('keeps the list and offers Try again when a result fails', async () => {
    open('')
    await search('cave', 1)
    expect(titles()).toEqual(['Beach', 'Cave', 'Tower'])
    await requests[0]!.fail()
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load spots.')
    expect(titles()).toEqual(['Beach', 'Cave', 'Tower'])
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await requests[1]!.answer([cave])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(titles()).toEqual(['Cave'])
  })

  it('T-84-01 a filtered link lists every spot of a trip saved on the device', () => {
    open('?q=cave&sort=title', Date.now())
    expect(titles()).toEqual(['Beach', 'Cave', 'Tower'])
    expect(screen.getByTestId('spot-count')).toHaveTextContent('3 spots')
    expect(screen.queryByLabelText('stub-search')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(requests).toHaveLength(0)
  })

  it('sends the request again when a filtered link failed on first load', async () => {
    open('?q=cave')
    expect(screen.getByTestId('panel-skeleton')).toBeVisible()
    await requests[0]!.fail()
    expect(screen.queryByText(/No spots/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(requests).toHaveLength(2)
    await requests[1]!.answer([cave])
    expect(titles()).toEqual(['Cave'])
    expect(screen.getByTestId('spot-count')).toHaveTextContent('1 of 3 spots')
  })
})
