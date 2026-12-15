import { describe, expect, it } from 'vitest'
import { keepNewer } from './keep-newer'

const row = (id: string, title: string, updatedAt: string) => ({
  id,
  title,
  updatedAt,
})

describe('keepNewer', () => {
  const saved = row('a', 'Mine', '2026-04-10T10:00:02.000Z')

  it('T-26-10 keeps a saved row when an older answer arrives after it', () => {
    const late = [
      row('a', 'Theirs', '2026-04-10T10:00:01.000Z'),
      row('b', 'New', '2026-04-10T10:00:01.000Z'),
    ]
    expect(keepNewer([saved], late)).toEqual([saved, late[1]])
  })

  it('takes a newer or equal row and drops rows missing from the answer', () => {
    const newer = row('a', 'Theirs', '2026-04-10T10:00:03.000Z')
    const gone = row('c', 'Gone', '2026-04-10T10:00:09.000Z')
    expect(keepNewer([saved, gone], [newer])).toEqual([newer])
    const same = { ...saved, title: 'Same version' }
    expect(keepNewer([saved], [same])).toEqual([same])
  })
})
