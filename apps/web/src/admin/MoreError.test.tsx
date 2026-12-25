/** @vitest-environment jsdom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { ApiError } from '../api/http'
import { ActivityPage } from './ActivityPage'
import { UsersPage } from './UsersPage'
import * as client from './client'

vi.mock('./client', () => ({
  listAdminUsers: vi.fn(),
  listActivity: vi.fn(),
  activityExportPath: () => '/x',
}))

const user = (id: string) => ({
  id,
  username: `name-${id}`,
  displayName: null,
  discordId: id,
  appRole: 'user',
  suspendedAt: null,
  tripsMember: 0,
  tripsOwned: 0,
  spotsCreated: 0,
  usedBytes: 0,
  maxBytes: 1,
  lastSeenAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
})
const event = (id: number) => ({
  id,
  action: 'trip.create',
  actorName: `actor-${id}`,
  tripName: 't',
  metadata: {},
  createdAt: '2026-01-01T00:00:00.000Z',
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('admin lists keep rows when more fails', () => {
  it('T-55-08 users: failed Load more keeps rows, retry appends once', async () => {
    const users = vi.mocked(client.listAdminUsers)
    users.mockResolvedValueOnce({
      users: [user('1')],
      nextCursor: 'c',
    } as never)
    render(
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>,
    )
    const more = await screen.findByRole('button', { name: 'Load more' })
    users.mockRejectedValueOnce(new ApiError(500))
    fireEvent.click(more)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('name-1')).toBeInTheDocument()
    users.mockResolvedValueOnce({
      users: [user('2')],
      nextCursor: null,
    } as never)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('name-2')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByText(/^name-/)).toHaveLength(2)
  })

  it('T-55-08 users: a double click sends one request', async () => {
    const users = vi.mocked(client.listAdminUsers)
    users.mockResolvedValueOnce({
      users: [user('1')],
      nextCursor: 'c',
    } as never)
    render(
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>,
    )
    const more = await screen.findByRole('button', { name: 'Load more' })
    users.mockReturnValue(new Promise(() => undefined))
    fireEvent.click(more)
    fireEvent.click(more)
    expect(users).toHaveBeenCalledTimes(2)
    expect(more).toBeDisabled()
  })

  it('T-55-08 users: a late page after a filter change is dropped', async () => {
    const users = vi.mocked(client.listAdminUsers)
    users.mockResolvedValueOnce({
      users: [user('1')],
      nextCursor: 'c',
    } as never)
    render(
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>,
    )
    const more = await screen.findByRole('button', { name: 'Load more' })
    let late: (value: unknown) => void = () => undefined
    users.mockReturnValueOnce(
      new Promise((resolve) => (late = resolve)) as never,
    )
    fireEvent.click(more)
    users.mockResolvedValueOnce({
      users: [user('9')],
      nextCursor: null,
    } as never)
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'admins' },
    })
    await screen.findByText('name-9')
    late({ users: [user('2')], nextCursor: null })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByText('name-2')).toBeNull()
    expect(screen.getByText('name-9')).toBeInTheDocument()
  })

  it('T-55-08 activity: a failed n new keeps rows and button, a retry clears it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const list = vi.mocked(client.listActivity)
    list.mockResolvedValueOnce({
      events: [event(2)],
      nextCursor: null,
    } as never)
    render(
      <MemoryRouter>
        <ActivityPage />
      </MemoryRouter>,
    )
    await screen.findByText(/actor-2/)
    list.mockResolvedValueOnce({
      events: [event(3), event(2)],
      nextCursor: null,
    } as never)
    await vi.advanceTimersByTimeAsync(15_000)
    const fresh = await screen.findByRole('button', { name: /1 new/ })
    list.mockRejectedValueOnce(new ApiError(500))
    fireEvent.click(fresh)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(/actor-2/)).toBeInTheDocument()
    list.mockResolvedValueOnce({
      events: [event(3), event(2)],
      nextCursor: null,
    } as never)
    fireEvent.click(screen.getByRole('button', { name: /1 new/ }))
    await screen.findByText(/actor-3/)
    expect(screen.queryByRole('alert')).toBeNull()
    vi.useRealTimers()
  })

  it('T-55-08 activity: failed Load more keeps rows, retry appends once', async () => {
    const list = vi.mocked(client.listActivity)
    list.mockResolvedValueOnce({ events: [event(2)], nextCursor: 'c' } as never)
    render(
      <MemoryRouter>
        <ActivityPage />
      </MemoryRouter>,
    )
    const more = await screen.findByRole('button', { name: 'Load more' })
    list.mockRejectedValueOnce(new ApiError(500))
    fireEvent.click(more)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText(/actor-2/)).toBeInTheDocument()
    list.mockResolvedValueOnce({
      events: [event(1)],
      nextCursor: null,
    } as never)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(screen.getByText(/actor-1/)).toBeInTheDocument())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByText(/actor-/)).toHaveLength(2)
  })
})
