import { describe, expect, it, vi } from 'vitest'
import { locate } from './locate'

type Ok = (p: { coords: { longitude: number; latitude: number } }) => void
type Fail = (e: { code: number }) => void

function geo(run: (ok: Ok, fail: Fail) => void) {
  return { getCurrentPosition: vi.fn(run as (...args: never[]) => void) }
}

describe('locate', () => {
  it('T-55-05 an insecure context asks nothing and names HTTPS', async () => {
    const geolocation = geo(() => undefined)
    const outcome = await locate({ isSecureContext: false, geolocation })
    expect(outcome).toEqual({ kind: 'error', key: 'board.locateInsecure' })
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled()
  })

  it('T-55-05 code 1 is denied, codes 2 and 3 and a missing API failed', async () => {
    const code = (c: number) =>
      locate({
        isSecureContext: true,
        geolocation: geo((_ok, fail) => fail({ code: c })),
      })
    expect(await code(1)).toEqual({ kind: 'error', key: 'board.locateDenied' })
    expect(await code(2)).toEqual({ kind: 'error', key: 'board.locateFailed' })
    expect(await code(3)).toEqual({ kind: 'error', key: 'board.locateFailed' })
    expect(await locate({ isSecureContext: true })).toEqual({
      kind: 'error',
      key: 'board.locateFailed',
    })
  })

  it('T-55-05 a position is returned and the 10 s timeout is requested', async () => {
    const geolocation = geo((ok) =>
      ok({ coords: { longitude: 9, latitude: 45 } }),
    )
    const outcome = await locate({ isSecureContext: true, geolocation })
    expect(outcome).toEqual({ kind: 'position', lng: 9, lat: 45 })
    expect(geolocation.getCurrentPosition.mock.calls[0]?.[2]).toEqual({
      timeout: 10000,
    })
  })
})
