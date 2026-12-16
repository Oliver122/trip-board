/** @vitest-environment jsdom */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'

vi.mock('./client', () => ({ importSpots: vi.fn() }))
vi.mock('../spots/client', () => ({
  searchAddress: vi
    .fn()
    .mockResolvedValue([{ lat: 35, lng: 135, label: 'Kinkaku-ji, Kyoto' }]),
}))
vi.mock('../kinds/store', () => ({
  useTripKinds: () => ({
    kinds: [{ id: 'k1', name: 'Sight', color: 'red', icon: 'x' }],
  }),
}))

import { ApiError } from '../api/http'
import { importSpots } from './client'
import { ImportDialog } from './ImportDialog'

async function toPreview(onAuthError = vi.fn()) {
  render(
    <ImportDialog
      tripId="t1"
      lang="en"
      existingSpots={[]}
      onClose={() => undefined}
      onImported={() => undefined}
      onAuthError={onAuthError}
    />,
  )
  const file = new File(['Title\nKinkaku-ji\n'], 'places.csv', {
    type: 'text/csv',
  })
  await act(async () => {
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    })
  })
  return screen.findByRole('button', { name: /Import 1 spot/ })
}

describe('ImportDialog errors', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('T-55-09 B8 a failed import says the spots could not be imported', async () => {
    vi.mocked(importSpots).mockRejectedValue(new Error('offline'))
    const submit = await toPreview()
    await act(async () => {
      fireEvent.click(submit)
    })
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The spots could not be imported. Try again.',
      ),
    )
    expect(screen.queryByText('Could not save the spot.')).toBeNull()
  })

  it('T-55-09 B8 the message is German in German, and a 500 reads the same', async () => {
    await i18n.changeLanguage('de')
    vi.mocked(importSpots).mockRejectedValue(new ApiError(500, null))
    render(
      <ImportDialog
        tripId="t1"
        lang="de"
        existingSpots={[]}
        onClose={() => undefined}
        onImported={() => undefined}
        onAuthError={() => undefined}
      />,
    )
    await act(async () => {
      fireEvent.change(document.querySelector('input[type="file"]')!, {
        target: {
          files: [
            new File(['Title\nKinkaku-ji\n'], 'p.csv', { type: 'text/csv' }),
          ],
        },
      })
    })
    const submit = await screen.findByRole('button', { name: /importieren/i })
    await act(async () => {
      fireEvent.click(submit)
    })
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Die Orte konnten nicht importiert werden. Versuche es erneut.',
      ),
    )
  })

  it('T-55-09 B8 a sign-in failure still goes to onAuthError, with no message', async () => {
    vi.mocked(importSpots).mockRejectedValue(new ApiError(401, null))
    const onAuthError = vi.fn()
    const submit = await toPreview(onAuthError)
    await act(async () => {
      fireEvent.click(submit)
    })
    expect(onAuthError).toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
