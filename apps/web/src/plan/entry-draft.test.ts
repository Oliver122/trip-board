import type { PlanEntry } from '@tripboard/shared'
import { describe, expect, it } from 'vitest'
import { planConflictRows, writeBody, emptyDraft } from './entry-draft'

const names: Record<string, string> = {
  'schedule.color': 'Colour',
  'schedule.colorAuto': 'Automatic',
  'schedule.colorNames.3': 'Ochre',
}
const t = (key: string) => names[key] ?? key

const theirs = {
  title: 'A',
  startDate: '2026-04-12',
  endDate: null,
  startTime: null,
  endTime: null,
  info: null,
  color: 3,
} as unknown as PlanEntry

describe('entry draft colour', () => {
  it('T-64-08 conflict rows show the colour names when they differ', () => {
    const mine = writeBody({
      ...emptyDraft('single'),
      title: 'A',
      startDate: '2026-04-12',
    })
    expect(planConflictRows(t, mine, theirs)).toEqual([
      { label: 'Colour', mine: 'Automatic', theirs: 'Ochre' },
    ])
    expect(planConflictRows(t, { ...mine, color: 3 }, theirs)).toEqual([])
  })

  it('T-64-08 the write body always carries the colour', () => {
    const draft = {
      ...emptyDraft('single'),
      title: 'A',
      startDate: '2026-04-12',
    }
    expect(writeBody(draft).color).toBeNull()
    expect(writeBody({ ...draft, color: 5 }).color).toBe(5)
  })
})
