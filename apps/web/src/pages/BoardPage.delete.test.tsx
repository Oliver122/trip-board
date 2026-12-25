/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import * as spotsClient from '../spots/client'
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
  baseCategory: 'other',
  plans: [],
  photos: [],
  commentCount: 0,
  unreadComments: 0,
}

const data = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))

vi.mock('../trips/trip-context', () => ({
  useTripData: () => data.value,
  useMapScene: () => undefined,
}))
vi.mock('../session', () => ({ useSession: () => ({ reload: vi.fn() }) }))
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
vi.mock('../spots/client', async (original) => ({
  ...(await original<typeof import('../spots/client')>()),
  deleteSpot: vi.fn(),
  getSpot: vi.fn(),
}))
vi.mock('../spots/SpotList', () => ({ SpotList: () => null }))
vi.mock('../spots/SpotPanel', () => ({
  SpotPanel: ({ onDelete }: { onDelete: () => void }) => (
    <input type="checkbox" aria-label={'stub-delete'} onChange={onDelete} />
  ),
}))

function open() {
  render(
    <MemoryRouter initialEntries={['/trips/t1?spot=s1']}>
      <Routes>
        <Route path="/trips/:id" element={<BoardPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('deleting a spot fails', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    data.value = {
      trip: { id: 't1', name: 'Sardinia', role: 'owner', members: [] },
      spots: [spot],
      total: 1,
      entries: [],
      setEntries: vi.fn(),
      setTrip: vi.fn(),
      updateSpots: vi.fn(),
      notices: [],
      dismissNotice: vi.fn(),
      liveError: null,
    }
    vi.mocked(spotsClient.getSpot).mockRejectedValue(new ApiError(500))
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it('T-55-09 B5 a failed spot delete says the spot could not be deleted', async () => {
    vi.mocked(spotsClient.deleteSpot).mockRejectedValue(new ApiError(500))
    open()
    fireEvent.click(await screen.findByLabelText('stub-delete'))
    expect(await screen.findByTestId('toast')).toHaveTextContent(
      'The spot could not be deleted. Try again.',
    )
  })
})
