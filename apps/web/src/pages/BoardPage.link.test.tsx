/** @vitest-environment jsdom */
import { cleanup, render, waitFor } from '@testing-library/react'
import { Route, Router, Routes } from 'react-router'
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
  getSpot: vi.fn(),
}))
vi.mock('../spots/SpotList', () => ({ SpotList: () => null }))
vi.mock('../spots/SpotPanel', () => ({ SpotPanel: () => null }))

const navigator = {
  createHref: () => '',
  go: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}

// The router commits a URL change in a transition, so renders with new spots
// can still see the old ?spot=. Here the location only changes when told to.
function board(key: string) {
  return (
    <Router
      location={{ pathname: '/trips/t1', search: '?spot=s1', key }}
      navigator={navigator}
    >
      <Routes>
        <Route path="/trips/:id" element={<BoardPage />} />
      </Routes>
    </Router>
  )
}

describe('a ?spot= link', () => {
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

  it('T-24-23 opens its spot once, however often the spots change before the URL does', async () => {
    const view = render(board('first'))
    await waitFor(() => expect(spotsClient.getSpot).toHaveBeenCalledTimes(1))
    for (let i = 0; i < 3; i++) {
      data.value = { ...data.value, spots: [{ ...spot }] }
      view.rerender(board('first'))
    }
    expect(navigator.replace).toHaveBeenCalledTimes(1)

    // The same link again is a new navigation and is handled again.
    view.rerender(board('second'))
    expect(navigator.replace).toHaveBeenCalledTimes(2)
  })
})
