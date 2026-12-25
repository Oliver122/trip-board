/** @vitest-environment jsdom */
import type { ReactNode } from 'react'
import type { Spot, Trip } from '@tripboard/shared'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import * as spotsClient from '../spots/client'
import type { Draft } from '../spots/model'
import { BoardPage } from './BoardPage'

const spot = {
  id: 's1',
  title: 'Cala Goloritzé',
  address: null,
  info: null,
  link: null,
  lat: 40.1,
  lng: 9.7,
  kinds: [],
  baseCategory: 'kind',
  plans: [],
  commentCount: 0,
  unreadComments: 0,
  voteCount: 1,
  voted: false,
  voterIds: ['ann'],
}
const members = [
  { id: 'ann', name: 'Ann', avatarUrl: 'https://cdn.example/ann.png' },
  { id: 'me', name: 'Mia', avatarUrl: null },
] satisfies Trip['members']

const data = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))

vi.mock('../trips/trip-context', () => ({
  useTripData: () => data.value,
  useMapScene: () => undefined,
}))
vi.mock('../session', () => ({
  useSession: () => ({ reload: vi.fn(), user: { id: 'me' } }),
}))
vi.mock('../components/ui/confirm', () => ({
  useConfirm: () => async () => true,
}))
vi.mock('../list-follows-map', () => ({
  useListFollowsMap: () => ({ enabled: false }),
}))
vi.mock('../kinds/store', () => ({ useTripKinds: () => ({ kinds: [] }) }))
vi.mock('../components/phone/use-phone', () => ({
  usePhoneView: () => ({ phone: false, view: 'list', setView: () => {} }),
}))
vi.mock('../plan/client', () => ({
  listPlan: async () => [],
  addPlanSpot: vi.fn(),
  removePlanSpot: vi.fn(),
}))
vi.mock('../spots/client', async (original) => ({
  ...(await original<typeof import('../spots/client')>()),
  getSpot: vi.fn(),
  setVote: vi.fn(),
}))
vi.mock('../spots/SpotList', () => ({ SpotList: () => null }))
vi.mock('../spots/SpotPanel', () => ({
  SpotPanel: ({
    vote,
    draft,
    onDraft,
  }: {
    vote: ReactNode
    draft: Draft
    onDraft: (draft: Draft) => void
  }) => (
    <>
      <input
        aria-label="Title"
        value={draft.title}
        onChange={(event) => onDraft({ ...draft, title: event.target.value })}
      />
      {vote}
    </>
  ),
}))

function board() {
  return (
    <MemoryRouter initialEntries={['/trips/t1?spot=s1']}>
      <Routes>
        <Route path="/trips/:id" element={<BoardPage />} />
      </Routes>
    </MemoryRouter>
  )
}

const button = () => screen.getByRole('button', { name: 'I want to go' })

async function openPanel() {
  const view = render(board())
  await waitFor(() =>
    expect(screen.getByTestId('voters')).toHaveTextContent('Ann'),
  )
  return view
}

describe('voting in the spot panel', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    data.value = {
      trip: { id: 't1', name: 'Sardinia', role: 'visitor', members },
      spots: [spot],
      total: 1,
      entries: [],
      setEntries: vi.fn(),
      setTrip: vi.fn(),
      updateSpots: vi.fn(),
      notices: [],
      dismissNotice: vi.fn(),
      liveError: 0,
    }
    vi.mocked(spotsClient.getSpot).mockResolvedValue(
      spot as unknown as Awaited<ReturnType<typeof spotsClient.getSpot>>,
    )
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it('T-84-01 a trip saved on the device shows no vote button', async () => {
    data.value.savedAt = Date.now()
    render(board())
    expect(await screen.findByLabelText('Title')).toHaveValue(spot.title)
    expect(screen.queryByRole('button', { name: 'I want to go' })).toBeNull()
  })

  it('T-83-05 a vote shows at once and goes back with a toast when saving fails', async () => {
    await openPanel()
    expect(button()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('voters').querySelector('img')).toHaveAttribute(
      'src',
      'https://cdn.example/ann.png',
    )
    let fail: (error: Error) => void = () => undefined
    vi.mocked(spotsClient.setVote).mockReturnValue(
      new Promise((_, reject) => {
        fail = reject
      }),
    )

    fireEvent.click(button())
    expect(spotsClient.setVote).toHaveBeenCalledWith('s1', true)
    expect(button()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('vote-count')).toHaveTextContent('2')
    expect(
      screen.getByRole('list', { name: '2 want to go' }),
    ).toHaveTextContent('Mia')

    await act(async () => fail(new ApiError(500)))
    expect(button()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('vote-count')).toHaveTextContent('1')
    expect(screen.getByTestId('voters')).not.toHaveTextContent('Mia')
    expect(screen.getByTestId('toast')).toHaveTextContent(
      'Your vote could not be saved. Please try again.',
    )
  })

  it('T-83-04 a live vote updates the names, keeps an unsaved draft and shows no banner', async () => {
    const view = await openPanel()
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'My title' },
    })
    vi.mocked(spotsClient.getSpot).mockResolvedValue({
      ...spot,
      voteCount: 2,
      voterIds: ['ann', 'me'],
      voted: true,
    } as unknown as Awaited<ReturnType<typeof spotsClient.getSpot>>)
    data.value = {
      ...data.value,
      notices: [
        {
          resource: 'vote',
          id: 's1',
          action: 'vote.add',
          actorName: '',
          token: 1,
        },
      ],
    }
    view.rerender(board())
    await waitFor(() =>
      expect(screen.getByTestId('voters')).toHaveTextContent('Mia'),
    )
    expect(button()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Title')).toHaveValue('My title')
    expect(screen.queryByTestId('live-banner')).toBeNull()
    expect(data.value.dismissNotice).toHaveBeenCalledWith(1)

    // The list behind the panel gets the same numbers.
    const calls = vi.mocked(
      data.value.updateSpots as (fn: (spots: Spot[]) => Spot[]) => void,
    ).mock.calls
    const patched = calls.at(-1)![0]([spot as unknown as Spot])
    expect(patched[0]).toMatchObject({ voteCount: 2, voted: true })
  })
})
