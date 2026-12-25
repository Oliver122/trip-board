import { parseMentions } from '@tripboard/shared'
import { describe, expect, it } from 'vitest'

// T-60-05
describe('T-60-05 parseMentions', () => {
  it.each([
    ['@tom hi', ['tom']],
    ['hi @Tom and @tom.', ['tom']],
    ['(@aiko)', ['aiko']],
    ['mail@aiko.dev', []],
    ['@@aiko', []],
    ['@a', []],
    ['@', []],
    ['@tom\n@aiko', ['tom', 'aiko']],
    ['see @sven.k, then @aiko_2!', ['sven.k', 'aiko_2']],
    ['https://x.dev/@tom', []],
  ])('%j → %j', (body, expected) => {
    expect(parseMentions(body)).toEqual(expected)
  })

  it('returns all 40 different mentions (the cap of 10 is the API’s)', () => {
    const names = Array.from({ length: 40 }, (_, i) => `user${i}`)
    expect(parseMentions(names.map((name) => `@${name}`).join(' '))).toEqual(
      names,
    )
  })

  it('ignores names longer than 32 characters', () => {
    expect(parseMentions(`@${'a'.repeat(33)}`)).toEqual([])
    expect(parseMentions(`@${'a'.repeat(32)}`)).toEqual(['a'.repeat(32)])
  })
})
