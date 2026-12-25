import type { SharedEntry, SharedPlan, SharedVisit } from '@tripboard/shared'
import { describe, expect, it } from 'vitest'
import { sharedDays } from './shared-days'

function visit(title: string, date: string | null, time: string | null = null) {
  return {
    title,
    address: null,
    lat: 35,
    lng: 139,
    visitDate: date,
    visitTime: time,
    info: null,
  } satisfies SharedVisit
}

function entry(
  title: string,
  startDate: string,
  visits: SharedVisit[],
  more: Partial<SharedEntry> = {},
): SharedEntry {
  return {
    title,
    startDate,
    endDate: null,
    startTime: null,
    endTime: null,
    info: null,
    color: null,
    visits,
    ...more,
  }
}

describe('sharedDays', () => {
  // T-85-03: the order and numbers a signed-out reader sees (R-85-05).
  it('T-85-03 puts entries and visits on their days in date and time order', () => {
    const plan: SharedPlan = {
      trip: { name: 'Japan', startDate: '2026-04-12', endDate: null },
      entries: [
        entry(
          'Tokyo',
          '2026-04-12',
          [
            visit('Late', '2026-04-14', '18:00'),
            visit('Untimed', '2026-04-14'),
            visit('Some day', null),
          ],
          { endDate: '2026-04-16', color: 3 },
        ),
        entry('Lunch', '2026-04-14', [visit('Early', '2026-04-14', '12:00')]),
        entry('Flight', '2026-04-20', []),
      ],
    }
    const days = sharedDays(plan)
    expect(days.map((day) => day.date)).toEqual([
      '2026-04-12',
      '2026-04-14',
      '2026-04-20',
    ])
    expect(days.map((day) => day.entries.map((item) => item.title))).toEqual([
      ['Tokyo'],
      ['Lunch'],
      ['Flight'],
    ])
    expect(
      days[1]?.stops.map((stop) => [
        stop.stopNumber,
        stop.visit.title,
        stop.entryTitle,
        stop.colorIndex,
      ]),
    ).toEqual([
      [1, 'Early', 'Lunch', 2],
      [2, 'Late', 'Tokyo', 2],
      [3, 'Untimed', 'Tokyo', 2],
    ])
    expect(days[0]?.stops).toEqual([])
  })

  it('T-85-03 has no days for an empty plan', () => {
    expect(
      sharedDays({
        trip: { name: 'x', startDate: null, endDate: null },
        entries: [],
      }),
    ).toEqual([])
  })
})
