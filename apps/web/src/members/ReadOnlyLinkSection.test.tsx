/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  getShareLink: vi.fn(),
  writeShareLink: vi.fn(),
  removeShareLink: vi.fn(),
}))

import { getShareLink, removeShareLink, writeShareLink } from './client'
import { ReadOnlyLinkSection } from './ReadOnlyLinkSection'

const signedOut = vi.fn()

function open() {
  render(
    <ConfirmProvider>
      <ReadOnlyLinkSection tripId="t1" onSignedOut={signedOut} />
    </ConfirmProvider>,
  )
}

const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))

describe('ReadOnlyLinkSection', () => {
  beforeEach(async () => {
    vi.resetAllMocks()
    await i18n.changeLanguage('en')
  })
  afterEach(cleanup)

  it('T-85-03 creates at once, but asks before renewing and turning off', async () => {
    vi.mocked(getShareLink).mockResolvedValue(null)
    vi.mocked(writeShareLink)
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second')
    vi.mocked(removeShareLink).mockResolvedValue(undefined)
    open()
    expect(
      screen.getByText(/can read the schedule, including its notes/),
    ).toBeInTheDocument()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Create read-only link' }),
    )
    const url = await screen.findByTestId('share-link-url')
    expect(url).toHaveTextContent('/shared/first')

    press('Renew')
    fireEvent.click(await screen.findByTestId('confirm-cancel'))
    expect(writeShareLink).toHaveBeenCalledTimes(1)
    press('Renew')
    fireEvent.click(await screen.findByTestId('confirm-accept'))
    expect(await screen.findByText(/\/shared\/second/)).toBeInTheDocument()

    press('Turn off')
    fireEvent.click(await screen.findByTestId('confirm-cancel'))
    expect(removeShareLink).not.toHaveBeenCalled()
    press('Turn off')
    fireEvent.click(await screen.findByTestId('confirm-accept'))
    expect(
      await screen.findByRole('button', { name: 'Create read-only link' }),
    ).toBeInTheDocument()
    expect(removeShareLink).toHaveBeenCalledWith('t1')
  })

  it('T-85-03 keeps the link and says so when a change fails', async () => {
    vi.mocked(getShareLink).mockResolvedValue('first')
    vi.mocked(writeShareLink).mockRejectedValueOnce(new ApiError(500))
    open()
    await screen.findByTestId('share-link-url')
    press('Renew')
    fireEvent.click(await screen.findByTestId('confirm-accept'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not change the read-only link. Try again.',
    )
    expect(screen.getByTestId('share-link-url')).toHaveTextContent('first')
    expect(signedOut).not.toHaveBeenCalled()
  })

  it('T-85-03 offers a retry when loading fails, and reports a lost session', async () => {
    vi.mocked(getShareLink)
      .mockRejectedValueOnce(new ApiError(0))
      .mockResolvedValueOnce(null)
    vi.mocked(writeShareLink).mockRejectedValueOnce(new ApiError(401))
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Create read-only link' }),
    )
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalled())
  })
})
