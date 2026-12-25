/** @vitest-environment jsdom */
import type { Trip } from '@tripboard/shared'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import { DeleteTripDialog } from './DeleteTripDialog'
import * as client from './client'

vi.mock('./client', () => ({ deleteTrip: vi.fn() }))

const trip = { id: 't1', name: 'Sardinia' } as Trip

async function submit() {
  const onUnauthorized = vi.fn()
  render(
    <DeleteTripDialog
      trip={trip}
      onClose={() => undefined}
      onDeleted={() => undefined}
      onUnauthorized={onUnauthorized}
    />,
  )
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'Sardinia' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Delete trip' }))
  return onUnauthorized
}

describe('delete trip dialog failures', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it('T-55-09 B6 a failed delete says the trip could not be deleted', async () => {
    vi.mocked(client.deleteTrip).mockRejectedValue(new ApiError(500))
    await submit()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The trip could not be deleted. Try again.',
    )
  })

  it('T-55-09 B6 an expired session still calls onUnauthorized', async () => {
    vi.mocked(client.deleteTrip).mockRejectedValue(new ApiError(401))
    const onUnauthorized = await submit()
    await vi.waitFor(() => expect(onUnauthorized).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
