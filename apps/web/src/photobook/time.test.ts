import { describe, expect, it } from 'vitest'
import { formatDayShort } from './time'

// T-56-04 (R-56-06: the labels of the day bar)
describe('day bar label (R-56-06)', () => {
  it('is day and short month in the reader’s language', () => {
    expect(formatDayShort('2027-04-13', 'en')).toBe('13 Apr')
    expect(formatDayShort('2027-04-13', 'de')).toBe('13. Apr.')
  })
})
