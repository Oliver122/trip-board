import { describe, expect, it } from 'vitest'
import {
  isStepBucket,
  stepBucket,
  stepDatabase,
  // @ts-expect-error plain JavaScript without types
} from '../../../../scripts/req/env.mjs'
import { testBucket } from './test-bucket.js'

const url = (database: string) =>
  `postgres://tripboard:secret@localhost:5432/${database}`

describe('testBucket', () => {
  it('T-66-08 keeps the shared name for the database tripboard or none', () => {
    expect(testBucket('tripboard-test', url('tripboard'))).toBe(
      'tripboard-test',
    )
    expect(testBucket('tripboard-test', url(''))).toBe('tripboard-test')
    expect(testBucket('tripboard-test', '')).toBe('tripboard-test')
    expect(testBucket('tripboard-test', 'not a url')).toBe('tripboard-test')
  })

  it('T-66-08 ends in the database name of a step, without underscores', () => {
    const name = testBucket('tripboard-test', url('tripboard_s66'))
    expect(name).toBe('tripboard-test-tripboard-s66')
    expect(name).toMatch(/^[a-z0-9][a-z0-9-]*$/)
  })

  it('T-66-08 agrees with isStepBucket of scripts/req/env.mjs', () => {
    for (const step of ['07', '66', '99']) {
      for (const base of ['tripboard-test', 'tripboard-photos-test']) {
        const name = testBucket(base, url(stepDatabase(step)))
        expect(isStepBucket(name, step)).toBe(true)
        expect(isStepBucket(name, '12')).toBe(false)
      }
      expect(isStepBucket(stepBucket(step), step)).toBe(true)
    }
  })

  it('T-66-08 stays within 63 characters', () => {
    const name = testBucket('x'.repeat(60), url('tripboard_s66'))
    expect(name.length).toBeLessThanOrEqual(63)
    expect(name.endsWith('-tripboard-s66')).toBe(true)
  })
})
