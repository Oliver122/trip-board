/** @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import i18n from '../i18n'

type Refresh = { onPollError: () => void; onRecovered: () => void }
let refresh: Refresh
vi.mock('../live/use-trip-events', () => ({
  useTripEvents: (_tripId: string, next: Refresh) => {
    refresh = next
  },
}))
vi.mock('../map/MapView', () => ({ MapView: () => null }))
vi.mock('../theme', () => ({ useDark: () => false }))
const session = vi.hoisted(() => ({ reload: () => undefined }))
vi.mock('../session', () => ({ useSession: () => session }))
vi.mock('../kinds/store', () => ({ useTripKinds: () => ({ kinds: [] }) }))
vi.mock('../spots/client', () => ({
  listSpots: () => Promise.resolve({ spots: [], total: 0 }),
}))
vi.mock('../trips/client', () => ({
  getTrip: () =>
    Promise.resolve({ id: 't1', members: [], region: { bbox: null } }),
}))

import { TripLayout } from './TripLayout'

beforeEach(async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  await i18n.changeLanguage('en')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('T-71-04 the outage message goes away when a refetch succeeds', async () => {
  render(
    <MemoryRouter initialEntries={['/trips/t1']}>
      <Routes>
        <Route path="/trips/:id" element={<TripLayout />}>
          <Route index element={<main />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  expect(await screen.findByRole('main')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
  act(() => refresh.onPollError())
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load spots.')
  act(() => refresh.onRecovered())
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('main')).toBeInTheDocument()
})
