/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import type { PlanEntry, Spot, Trip } from '@tripboard/shared'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import { listPlan } from '../plan/client'
import { listSpots } from '../spots/client'
import { shiftTrip } from './client'
import { MoveTripDialog } from './MoveTripDialog'

vi.mock('../plan/client')
vi.mock('../spots/client')
vi.mock('./client')

const trip: Trip = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Japan',
  role: 'planner',
  memberCount: 1,
  createdByName: null,
  startDate: '2026-04-01',
  endDate: '2026-04-14',
  timezone: 'Asia/Tokyo',
  updatedAt: '2026-03-01T00:00:00.000Z',
  region: { bbox: { minLng: 135, minLat: 34, maxLng: 140, maxLat: 36 } },
  members: [],
  unreadComments: 0,
}
const plan = [
  { spots: [{ visitDate: '2026-04-02' }, { visitDate: null }] },
  { spots: [{ visitDate: '2026-04-07' }] },
] as PlanEntry[]
const hotel = { stayFrom: '2026-04-01', stayTo: null } as Spot

const board = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('./trip-context', () => ({ useTripData: () => board.value }))

const onClose = vi.fn()
const onMoved = vi.fn()
const onUnauthorized = vi.fn()

function Harness() {
  const [current, setTrip] = useState(trip)
  const [entries, setEntries] = useState<PlanEntry[] | null>(null)
  const [spots, setSpots] = useState([hotel, {} as Spot])
  board.value = {
    trip: current,
    setTrip,
    entries,
    setEntries,
    spots,
    replaceSpots: setSpots,
  }
  return (
    <MoveTripDialog
      onClose={onClose}
      onMoved={onMoved}
      onUnauthorized={onUnauthorized}
    />
  )
}

const start = () => screen.getByLabelText('New start date')
const pick = (value: string) => fireEvent.change(start(), { target: { value } })
const submit = () => screen.getByRole('button', { name: 'Move trip' })
const preview = () => screen.findByTestId('move-trip-preview')

describe('move trip dialog', () => {
  beforeEach(async () => {
    cleanup()
    vi.resetAllMocks()
    vi.mocked(listPlan).mockResolvedValue(plan)
    vi.mocked(listSpots).mockResolvedValue({ spots: [hotel], total: 1 })
    await i18n.changeLanguage('en')
  })

  it('T-81-04 previews the range and counts, then moves by the days', async () => {
    const moved = { ...trip, startDate: '2026-04-08' }
    vi.mocked(shiftTrip).mockResolvedValue(moved)
    render(<Harness />)
    expect(start()).toHaveValue('2026-04-01')
    expect(submit()).toBeDisabled()
    pick('2026-04-08')
    const shown = await preview()
    expect(
      [...shown.querySelectorAll('li')].map((item) => item.textContent),
    ).toEqual([
      'New dates: 8 Apr 2026 – 21 Apr 2026',
      '2 entries move',
      '2 dated visits move',
      '1 stay moves',
    ])
    fireEvent.click(submit())
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(shiftTrip).toHaveBeenCalledWith(trip.id, 7, trip.updatedAt)
    expect(onMoved).toHaveBeenCalledExactlyOnceWith(trip.updatedAt, moved)
    expect(listPlan).toHaveBeenCalledTimes(2)
    expect(listSpots).toHaveBeenCalledTimes(1)
  })

  it('T-81-04 refuses no date, the same date and more than 3650 days', async () => {
    render(<Harness />)
    pick('2026-04-02')
    await preview()
    for (const date of ['', '2026-04-01', '2036-04-01']) {
      pick(date)
      expect(submit()).toBeDisabled()
      expect(screen.queryByTestId('move-trip-preview')).toBeNull()
    }
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid value.')
  })

  it('T-81-04 shows a changed trip and counts from its new dates', async () => {
    vi.mocked(shiftTrip).mockRejectedValue(
      new ApiError(409, {
        error: 'conflict',
        updatedBy: null,
        current: { ...trip, startDate: '2026-04-06', endDate: '2026-04-19' },
      }),
    )
    render(<Harness />)
    pick('2026-04-08')
    await preview()
    fireEvent.click(submit())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The trip was changed meanwhile. Check the new dates.',
    )
    expect(await preview()).toHaveTextContent('8 Apr 2026 – 21 Apr 2026')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('T-81-04 offers a retry when the plan does not load', async () => {
    vi.mocked(listPlan).mockRejectedValueOnce(new Error('offline'))
    render(<Harness />)
    pick('2026-04-08')
    expect(submit()).toBeDisabled()
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await preview()
    expect(submit()).toBeEnabled()
  })
})
