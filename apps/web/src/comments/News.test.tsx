/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import * as client from './client'
import { NewsPanel } from './News'

vi.mock('../session', () => ({ useSession: () => ({ reload: vi.fn() }) }))
vi.mock('./client', () => ({
  getNews: vi.fn(),
  markTripRead: vi.fn(),
  listUpdates: async () => [],
}))
vi.mock('../trips/client', () => ({
  getTrip: async () => ({ role: 'visitor' }),
}))

const entry = {
  id: '20000000-0000-4000-8000-000000000001',
  title: 'Cala Goloritzé',
  displayCategory: 'other',
  kinds: [],
  unreadComments: 2,
  author: { id: 'u1', displayName: 'Ann', avatarUrl: null },
  createdAt: '2026-04-12T10:00:00.000Z',
  excerpt: 'Lovely',
}

function open() {
  render(
    <MemoryRouter>
      <NewsPanel tripId="t1" onClose={() => undefined} />
    </MemoryRouter>,
  )
}

describe('Mark all as read fails', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    vi.mocked(client.getNews).mockResolvedValue({
      entries: [entry],
      total: 2,
    } as never)
  })
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
  })

  it.each([
    ['500', new ApiError(500)],
    ['offline', new ApiError(0)],
  ])(
    'T-55-09 B9 a failed mark-all (%s) shows the notice and keeps the list',
    async (_name, error) => {
      vi.mocked(client.markTripRead).mockRejectedValue(error)
      open()
      fireEvent.click(
        await screen.findByRole('button', { name: 'Mark all as read' }),
      )
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not mark everything as read. Try again.',
      )
      expect(screen.getByText('Cala Goloritzé')).toBeVisible()
      expect(
        screen.getByRole('button', { name: 'Mark all as read' }),
      ).toBeEnabled()
    },
  )

  it('T-55-09 B9 the next success clears the notice', async () => {
    vi.mocked(client.markTripRead).mockRejectedValueOnce(new ApiError(500))
    open()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Mark all as read' }),
    )
    await screen.findByRole('alert')
    vi.mocked(client.markTripRead).mockResolvedValue(undefined)
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }))
    await vi.waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})
