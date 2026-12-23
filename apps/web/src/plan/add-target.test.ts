import type { PlanEntry, PlanLink } from '@tripboard/shared'
import { describe, expect, it } from 'vitest'
import { addTarget } from './add-target'

const spotId = '20000000-0000-4000-8000-000000000001'

function link(visitDate: string | null): PlanLink {
  return {
    id: '40000000-0000-4000-8000-000000000001',
    spotId,
    title: 'Spot',
    visitDate,
    visitTime: null,
    info: null,
    sortOrder: 0,
  }
}

function entry(
  type: 'bucket' | 'single',
  endDate: string | null,
  spots: PlanLink[] = [],
): PlanEntry {
  return {
    id: '30000000-0000-4000-8000-000000000001',
    tripId: '10000000-0000-4000-8000-000000000001',
    type,
    title: 'Tokyo',
    startDate: '2026-04-13',
    endDate,
    startTime: null,
    endTime: null,
    info: null,
    color: null,
    sortOrder: 0,
    outsideTripDates: false,
    spots,
    home: null,
  }
}

function target(
  entries: PlanEntry[],
  openEntryId: string | null,
  focusedDate: string | null,
) {
  return addTarget({ spotId, entries, openEntryId, focusedDate })
}

describe('addTarget', () => {
  const bucket = entry('bucket', '2026-04-16')
  const open = bucket.id

  it('T-64-01 adds on the focused day inside the range', () => {
    expect(target([bucket], open, '2026-04-14')).toMatchObject({
      kind: 'add',
      visitDate: '2026-04-14',
    })
  })

  it('T-64-01 adds without a date when the day is outside or none is focused', () => {
    expect(target([bucket], open, '2026-04-20')).toMatchObject({
      kind: 'add',
      visitDate: null,
    })
    expect(target([bucket], open, null)).toMatchObject({
      kind: 'add',
      visitDate: null,
    })
  })

  it('T-64-01 adds with the date of a single', () => {
    const single = entry('single', null)
    expect(target([single], single.id, null)).toMatchObject({
      kind: 'add',
      visitDate: '2026-04-13',
    })
  })

  it('T-64-01 moves an undated visit when a date applies', () => {
    const withVisit = entry('bucket', '2026-04-16', [link(null)])
    expect(target([withVisit], withVisit.id, '2026-04-15')).toMatchObject({
      kind: 'move',
      linkId: '40000000-0000-4000-8000-000000000001',
      visitDate: '2026-04-15',
    })
  })

  it('T-64-01 says already in without a date, and adds next to a dated visit', () => {
    const undated = entry('bucket', '2026-04-16', [link(null)])
    expect(target([undated], undated.id, null)).toMatchObject({
      kind: 'already',
    })
    const dated = entry('bucket', '2026-04-16', [link('2026-04-14')])
    expect(target([dated], dated.id, null)).toMatchObject({ kind: 'add' })
  })

  it('T-64-01 hints when no entry is open or the plan is empty', () => {
    expect(target([bucket], null, null)).toEqual({ kind: 'noOpenEntry' })
    expect(target([], null, null)).toEqual({ kind: 'noEntries' })
  })
})
