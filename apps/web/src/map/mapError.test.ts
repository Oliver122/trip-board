import { describe, expect, it } from 'vitest'
import { nextProblem } from './mapError'

const worker = new Error(
  'Worker failed to load. Check that the worker URL is correct.',
)
const tile = Object.assign(new Error('Failed to fetch'), {
  url: 'https://tiles.openfreemap.org/x.pbf',
})

describe('nextProblem', () => {
  it('T-51-04 shows the worker text before the map has loaded', () => {
    expect(nextProblem(null, worker, false)).toBe('worker')
  })

  it('T-51-04 ignores a worker error of a map that has loaded', () => {
    expect(nextProblem(null, worker, true)).toBeNull()
  })

  it('T-51-04 keeps the worker text when a tile failure follows', () => {
    expect(nextProblem('worker', tile, false)).toBe('worker')
  })

  it('T-51-04 replaces a tile text with the worker text', () => {
    expect(nextProblem('tile', worker, false)).toBe('worker')
  })

  it('T-05-07 a tile failure alone shows the tile text', () => {
    expect(nextProblem(null, tile, true)).toBe('tile')
  })

  it('T-51-04 other errors change nothing', () => {
    expect(nextProblem('tile', new Error('style'), false)).toBe('tile')
  })
})
