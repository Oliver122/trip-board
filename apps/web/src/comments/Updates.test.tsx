/** @vitest-environment jsdom */
import type { TripUpdate } from '@tripboard/shared'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import { emitUpdatesChanged } from './bus'
import * as client from './client'
import { Updates } from './Updates'

const user = { id: 'u1', displayName: 'Ann', username: 'ann', avatarUrl: null }
vi.mock('../session', () => {
  const reload = () => undefined
  return { useSession: () => ({ user, reload }) }
})
vi.mock('./client', () => ({ listUpdates: vi.fn(), createUpdate: vi.fn() }))

const update = (n: number): TripUpdate => ({
  id: `u-${n}`,
  tripId: 't1',
  body: `Update ${n}`,
  createdAt: '2026-04-12T10:00:00.000Z',
  author: { id: 'u2', displayName: 'Ben', avatarUrl: null },
  mentions: [],
})

const field = () => screen.getByRole('textbox', { name: 'Update to the trip' })
const send = () => screen.getByRole('button', { name: 'Send' })
const type = (text: string) =>
  fireEvent.change(field(), { target: { value: text } })

describe('News updates', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    vi.mocked(client.listUpdates).mockResolvedValue([])
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it('T-60-13 shows loading, then the empty state', async () => {
    render(<Updates tripId="t1" canPost={false} />)
    expect(screen.getByRole('status')).toBeVisible()
    expect(await screen.findByText('No updates yet')).toBeVisible()
    expect(screen.queryByText('Send update')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('T-60-13 shows the error state and retries', async () => {
    vi.mocked(client.listUpdates).mockRejectedValueOnce(new ApiError(500))
    render(<Updates tripId="t1" canPost={false} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The updates could not be loaded.',
    )
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }))
    expect(await screen.findByText('No updates yet')).toBeVisible()
  })

  it('T-60-13 shows the sent update at once and removes it on failure', async () => {
    let fail: (error: Error) => void = () => undefined
    vi.mocked(client.createUpdate).mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject
      }),
    )
    render(<Updates tripId="t1" canPost />)
    await screen.findByText('No updates yet')
    expect(send()).toBeDisabled()
    type('Trains are booked')
    fireEvent.click(send())
    expect(screen.getByTestId('update')).toHaveTextContent('Trains are booked')
    expect(field()).toHaveValue('')
    await act(async () => fail(new ApiError(500)))
    expect(screen.queryByTestId('update')).toBeNull()
    expect(field()).toHaveValue('Trains are booked')
    expect(screen.getByTestId('toast')).toHaveTextContent(
      'Your update could not be sent. Please try again.',
    )
  })

  it('T-60-13 counts from 900 characters and blocks over 1000', async () => {
    render(<Updates tripId="t1" canPost />)
    await screen.findByText('No updates yet')
    type('a'.repeat(899))
    expect(screen.queryByText('899 / 1000')).toBeNull()
    type('a'.repeat(1000))
    expect(screen.getByText('1000 / 1000')).toBeVisible()
    expect(send()).toBeEnabled()
    type('a'.repeat(1001))
    expect(send()).toBeDisabled()
  })

  it('T-60-13 shows 5, then all, and refetches on a live update', async () => {
    vi.mocked(client.listUpdates).mockResolvedValue(
      [1, 2, 3, 4, 5, 6, 7].map(update),
    )
    render(<Updates tripId="t1" canPost={false} />)
    expect(await screen.findAllByTestId('update')).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
    expect(screen.getAllByTestId('update')).toHaveLength(7)
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(screen.getAllByTestId('update')).toHaveLength(5)
    vi.mocked(client.listUpdates).mockResolvedValue([update(8)])
    act(() => emitUpdatesChanged())
    expect(await screen.findByText('Update 8')).toBeVisible()
  })
})
