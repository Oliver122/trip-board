/** @vitest-environment jsdom */
import type { PlanEntry, PlanLink } from '@tripboard/shared'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dateInZone } from '../lib/format'
import { todayPlan, useToday } from './today'

// T-82-01, T-82-02

describe('T-82-01 today in the trip time zone', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('gives Tokyo and New York their own date at the same moment', () => {
    const now = new Date('2026-04-13T20:00:00Z')
    expect(dateInZone('Asia/Tokyo', now)).toBe('2026-04-14')
    expect(dateInZone('America/New_York', now)).toBe('2026-04-13')
  })

  it('reads an unknown zone as UTC', () => {
    const now = new Date('2026-04-13T20:00:00Z')
    expect(dateInZone('Nowhere/Special', now)).toBe('2026-04-13')
  })

  it('changes at midnight in the zone, not before', () => {
    vi.setSystemTime(new Date('2026-04-13T14:58:30Z'))
    const { result } = renderHook(() => useToday('Asia/Tokyo'))
    act(() => vi.advanceTimersByTime(89_000))
    expect(result.current).toBe('2026-04-13')
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current).toBe('2026-04-14')
  })

  it('changes at midnight after the clocks went forward that day', () => {
    // New York skips 02:00 to 03:00 on 8 March 2026; its midnight is 04:00 UTC.
    vi.setSystemTime(new Date('2026-03-08T05:30:00Z'))
    const { result } = renderHook(() => useToday('America/New_York'))
    act(() => vi.advanceTimersByTime(22.5 * 3_600_000 - 1_000))
    expect(result.current).toBe('2026-03-08')
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current).toBe('2026-03-09')
  })

  it('looks again when the tab becomes visible', () => {
    vi.setSystemTime(new Date('2026-04-13T10:00:00Z'))
    const { result } = renderHook(() => useToday('Asia/Tokyo'))
    expect(result.current).toBe('2026-04-13')
    // A sleeping device runs no timers.
    vi.setSystemTime(new Date('2026-04-14T10:00:00Z'))
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current).toBe('2026-04-14')
  })
})

let counter = 0
function visit(title: string, change: Partial<PlanLink> = {}): PlanLink {
  counter += 1
  return {
    id: `link-${counter}`,
    spotId: `spot-${title}`,
    title,
    visitDate: null,
    visitTime: null,
    info: null,
    sortOrder: counter,
    ...change,
  }
}

function entry(id: string, change: Partial<PlanEntry>): PlanEntry {
  return {
    id,
    tripId: 'trip',
    type: 'bucket',
    title: id,
    startDate: '2026-04-12',
    endDate: '2026-04-14',
    startTime: null,
    endTime: null,
    info: null,
    color: null,
    sortOrder: 0,
    outsideTripDates: false,
    spots: [],
    home: null,
    ...change,
  }
}

const trip = { startDate: '2026-04-12', endDate: '2026-04-20' }
const noDates = { startDate: null, endDate: null }
const tokyo = entry('tokyo', {
  home: { spotId: 'hotel', title: 'Hotel Gracery' },
  spots: [
    visit('Untimed', { visitDate: '2026-04-13' }),
    visit('Evening', { visitDate: '2026-04-13', visitTime: '18:00' }),
    visit('Morning', { visitDate: '2026-04-13', visitTime: '09:00' }),
    visit('Tomorrow', { visitDate: '2026-04-14' }),
    visit('Someday'),
  ],
})
const kyoto = entry('kyoto', {
  startDate: '2026-04-17',
  endDate: '2026-04-19',
  spots: [visit('Shrine')],
})
const entries = [tokyo, kyoto]

function plan(
  today: string,
  options: Partial<Parameters<typeof todayPlan>[0]>,
) {
  return todayPlan({ today, trip, entries, spots: [], ...options })
}

describe('T-82-02 the Today data', () => {
  it('lists the stops of today in day order, the undated visits and the home', () => {
    const result = plan('2026-04-13', {})
    expect(
      result?.stops.map((stop) => [stop.stopNumber, stop.link.title]),
    ).toEqual([
      [1, 'Morning'],
      [2, 'Evening'],
      [3, 'Untimed'],
    ])
    expect(result?.anyDay.map((link) => link.title)).toEqual(['Someday'])
    expect(result?.home?.title).toBe('Hotel Gracery')
    expect(result?.nextDate).toBe('2026-04-14')
  })

  it('has only undated visits on a day without dated ones', () => {
    const result = plan('2026-04-12', {})
    expect(result?.stops).toEqual([])
    expect(result?.anyDay.map((link) => link.title)).toEqual(['Someday'])
  })

  it('names the next planned day on an empty day, also an entry without dated visits', () => {
    expect(plan('2026-04-15', {})).toEqual({
      date: '2026-04-15',
      stops: [],
      anyDay: [],
      home: null,
      nextDate: '2026-04-17',
    })
    expect(plan('2026-04-20', {})?.nextDate).toBeNull()
    expect(plan('2026-04-15', { entries: [] })?.nextDate).toBeNull()
  })

  it('is absent before and after the trip', () => {
    expect(plan('2026-04-11', {})).toBeNull()
    expect(plan('2026-04-21', {})).toBeNull()
  })

  it('needs an entry that covers today when the trip has no dates', () => {
    expect(plan('2026-04-13', { trip: noDates })?.stops).toHaveLength(3)
    expect(plan('2026-04-15', { trip: noDates })).toBeNull()
  })

  it('needs one too with only a start date, and never starts before it', () => {
    const open = { startDate: '2026-04-13', endDate: null }
    expect(plan('2026-04-12', { trip: open })).toBeNull()
    expect(plan('2026-04-13', { trip: open })?.stops).toHaveLength(3)
    expect(plan('2026-04-15', { trip: open })).toBeNull()
  })

  it('takes the home of a single today before the home of its bucket', () => {
    const single = entry('night', {
      type: 'single',
      startDate: '2026-04-13',
      endDate: null,
      home: { spotId: 'ryokan', title: 'Ryokan' },
    })
    const stay = {
      baseCategory: 'home',
      stayFrom: '2026-04-13',
      stayTo: '2026-04-14',
    } as const
    const both = { entries: [tokyo, single] }
    expect(plan('2026-04-13', { ...both, spots: [stay] })?.home?.title).toBe(
      'Ryokan',
    )
    // Outside a stay a single shows no home, so the bucket's counts.
    expect(plan('2026-04-13', both)?.home?.title).toBe('Hotel Gracery')
  })
})
