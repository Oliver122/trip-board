/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { LocateButton } from './LocateButton'
import { locateZoom } from './locate'

function setup(opts: {
  secure?: boolean
  geolocation?: unknown
}): ReturnType<typeof vi.fn> {
  vi.stubGlobal('isSecureContext', opts.secure ?? true)
  Object.defineProperty(navigator, 'geolocation', {
    value: opts.geolocation,
    configurable: true,
  })
  const onPosition = vi.fn()
  render(<LocateButton onPosition={onPosition} />)
  fireEvent.click(screen.getByRole('button', { name: 'Show my location' }))
  return onPosition
}

const failing = (code: number) => ({
  getCurrentPosition: (_ok: unknown, fail: (e: { code: number }) => void) =>
    fail({ code }),
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Locate me', () => {
  it('T-55-05 an insecure context shows the HTTPS toast and moves nothing', async () => {
    const onPosition = setup({ secure: false, geolocation: failing(1) })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your location only works over a secure connection (HTTPS).',
    )
    expect(onPosition).not.toHaveBeenCalled()
  })

  it.each([
    [1, 'Allow location access in your browser.'],
    [2, 'Your location could not be found.'],
    [3, 'Your location could not be found.'],
  ])(
    'T-55-05 code %i shows its toast and moves nothing',
    async (code, text) => {
      const onPosition = setup({ geolocation: failing(code) })
      expect(await screen.findByRole('alert')).toHaveTextContent(text)
      expect(onPosition).not.toHaveBeenCalled()
    },
  )

  it('T-55-05 a missing geolocation API shows the not-found toast', async () => {
    const onPosition = setup({ geolocation: undefined })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your location could not be found.',
    )
    expect(onPosition).not.toHaveBeenCalled()
  })

  it('T-55-05 a position calls onPosition once and shows no toast', async () => {
    const onPosition = setup({
      geolocation: {
        getCurrentPosition: (ok: (p: unknown) => void) =>
          ok({ coords: { longitude: 9, latitude: 45 } }),
      },
    })
    await vi.waitFor(() => expect(onPosition).toHaveBeenCalledTimes(1))
    expect(onPosition).toHaveBeenCalledWith({ lng: 9, lat: 45 })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('T-55-05 the map zooms to at least 12 and never zooms out', () => {
    expect(locateZoom(3)).toBe(12)
    expect(locateZoom(15)).toBe(15)
  })
})
