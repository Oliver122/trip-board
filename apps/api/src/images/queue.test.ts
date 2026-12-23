import { describe, expect, it } from 'vitest'
import { oneAtATime } from './queue.js'

describe('image queue', () => {
  it('T-63-05 runs one task at a time, in order, past a failing one', async () => {
    const inTurn = oneAtATime()
    const log: string[] = []
    const task =
      (name: string, fail = false) =>
      () =>
        new Promise<string>((resolve, reject) => {
          log.push(`start ${name}`)
          setTimeout(() => {
            log.push(`end ${name}`)
            if (fail) reject(new Error(name))
            else resolve(name)
          }, 5)
        })
    const results = await Promise.allSettled([
      inTurn(task('a')),
      inTurn(task('b', true)),
      inTurn(task('c')),
    ])
    expect(results.map((r) => r.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
    ])
    expect(log).toEqual([
      'start a',
      'end a',
      'start b',
      'end b',
      'start c',
      'end c',
    ])
  })
})
