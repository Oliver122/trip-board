import { describe, expect, it } from 'vitest'
import { anchorOf, currentDayOf, scrollTopFor } from './use-book-scroll'

const sections = [
  { key: '2027-04-13', top: 400, height: 600 },
  { key: '2027-04-18', top: 1000, height: 800 },
  { key: 'none', top: 1800, height: 500 },
]

// T-56-04 (R-56-06, R-56-07: current day and kept place)
describe('current day (R-56-06)', () => {
  it('is the first day above the first page', () => {
    expect(currentDayOf(sections, 0)).toBe('2027-04-13')
  })

  it('is the last page at or above the top, with a few px tolerance', () => {
    expect(currentDayOf(sections, 995)).toBe('2027-04-13')
    expect(currentDayOf(sections, 996)).toBe('2027-04-18')
    expect(currentDayOf(sections, 5000)).toBe('none')
  })

  it('is null without pages', () => {
    expect(currentDayOf([], 100)).toBeNull()
  })
})

describe('anchor (R-56-07)', () => {
  const narrow = [
    { key: '2027-04-13', top: 200, height: 900 },
    { key: '2027-04-18', top: 1100, height: 1600 },
  ]

  it('keeps the day and the share of its height', () => {
    const anchor = anchorOf(sections, 1400)
    expect(anchor).toEqual({ key: '2027-04-18', share: 0.5 })
    expect(scrollTopFor(anchor, narrow)).toBe(1900)
  })

  it('keeps the place in the cover above the first day', () => {
    const anchor = anchorOf(sections, 100)
    expect(anchor).toEqual({ key: null, share: 0.25 })
    expect(scrollTopFor(anchor, narrow)).toBe(50)
    expect(scrollTopFor(anchorOf(sections, 0), narrow)).toBe(0)
  })

  it('gives nothing for a day that is gone', () => {
    expect(scrollTopFor(anchorOf(sections, 1900), narrow)).toBeNull()
  })
})
