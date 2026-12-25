import { describe, expect, it } from 'vitest'
import { keepUrls } from './keep-urls'

type Row = {
  id: string
  caption: string
  url: string
  zoom: { url: string; bytes: number } | null
}

const row = (id: string, minutes: number, sig: string): Row => {
  const exp = Math.floor(Date.now() / 1000) + minutes * 60
  return {
    id,
    caption: sig,
    url: `/images/${id}/file?exp=${exp}&sig=${sig}`,
    zoom: { url: `/images/${id}/zoom?exp=${exp}&sig=${sig}`, bytes: 1 },
  }
}

describe('T-71-02 photos of a repeated refetch', () => {
  it('keeps addresses that still last and takes all other new data', () => {
    const shown = [
      row('a', 9, 'old'),
      row('b', 4, 'old'),
      row('gone', 9, 'old'),
    ]
    const next = [row('a', 10, 'new'), row('b', 10, 'new'), row('c', 10, 'new')]
    const [a, b, c] = keepUrls(shown, next)
    expect(a).toEqual({ ...next[0], url: shown[0]!.url, zoom: shown[0]!.zoom })
    expect(b).toEqual(next[1])
    expect(c).toEqual(next[2])
    expect(keepUrls(shown, [{ ...next[0]!, zoom: null }])[0]!.zoom).toBeNull()
  })
})
