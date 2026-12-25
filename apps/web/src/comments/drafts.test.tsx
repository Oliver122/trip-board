/** @vitest-environment jsdom */
import type { Comment, Spot } from '@tripboard/shared'
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { ConfirmProvider } from '../components/ui/confirm'
import { useLogout } from '../components/use-logout'
import i18n from '../i18n'
import * as client from './client'
import { clearDrafts } from './drafts'
import { SpotDiscussion } from './SpotDiscussion'
import { Updates } from './Updates'

const request = vi.hoisted(() => vi.fn())
vi.mock('../api/http', async (original) => ({
  ...(await original<typeof import('../api/http')>()),
  request,
}))
vi.mock('../session', () => {
  const reload = () => undefined
  return { useSession: () => ({ user: null, reload }) }
})
vi.mock('./client', () => ({
  listComments: vi.fn(),
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComment: vi.fn(),
  markSpotRead: async () => undefined,
  listUpdates: async () => [],
  createUpdate: vi.fn(),
}))

const comment = (id: string, body: string) =>
  ({
    id,
    body,
    createdAt: '2026-04-12T10:00:00.000Z',
    editedAt: null,
    author: { id: 'u1', displayName: 'Ann', avatarUrl: null },
    canEdit: true,
    canDelete: true,
    mentions: [],
  }) as Comment

const spot = (id: string) => ({ id, tripId: 't1', unreadComments: 0 }) as Spot
const field = () => screen.getByRole('textbox', { name: 'Add a comment' })
const editField = () => screen.getByRole('textbox', { name: 'Edit comment' })
const updateField = () =>
  screen.getByRole('textbox', { name: 'Update to the trip' })
const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } })

/** Mounts one spot's thread; the panel shown before is gone, as in the app. */
async function openThread(id: string) {
  cleanup()
  render(
    <ConfirmProvider>
      <SpotDiscussion spot={spot(id)} onToast={() => undefined} />
    </ConfirmProvider>,
  )
  await screen.findAllByTestId('comment')
}

function openNews(tripId: string) {
  cleanup()
  render(<Updates tripId={tripId} canPost />)
}

beforeEach(async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  await i18n.changeLanguage('en')
  vi.mocked(client.listComments).mockResolvedValue([comment('c1', 'Nice')])
})

afterEach(() => {
  cleanup()
  clearDrafts()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('kept text', () => {
  it('T-76-01 keeps an unsent comment per spot until it is sent or emptied', async () => {
    await openThread('s1')
    type(field(), 'Half a thought')
    await openThread('s2')
    expect(field()).toHaveValue('')
    await openThread('s1')
    expect(field()).toHaveValue('Half a thought')

    type(field(), '')
    await openThread('s1')
    expect(field()).toHaveValue('')

    vi.mocked(client.createComment).mockResolvedValue(comment('c2', 'Go'))
    type(field(), 'Go')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await openThread('s1')
    expect(field()).toHaveValue('')
  })

  it('T-76-01 a send that fails after the panel closed brings the text back', async () => {
    let fail: (error: Error) => void = () => undefined
    vi.mocked(client.createComment).mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject
      }),
    )
    await openThread('s1')
    type(field(), 'Go early')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await openThread('s1')
    expect(field()).toHaveValue('')
    fail(new ApiError(500))
    await waitFor(() => expect(field()).toHaveValue('Go early'))
  })

  it('T-76-01 keeps an unsent update per trip', () => {
    openNews('t1')
    type(updateField(), 'Trains are')
    openNews('t2')
    expect(updateField()).toHaveValue('')
    openNews('t1')
    expect(updateField()).toHaveValue('Trains are')
  })

  it('T-76-02 keeps an open comment edit, also of an old comment', async () => {
    const many = Array.from({ length: 60 }, (_, n) =>
      comment(`c${n}`, `C ${n}`),
    )
    vi.mocked(client.listComments).mockResolvedValue(many)
    await openThread('s1')
    fireEvent.click(screen.getByRole('button', { name: /older/i }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]!)
    type(editField(), 'C 0, rewritten')
    await openThread('s1')
    expect(editField()).toHaveValue('C 0, rewritten')

    // Deleted elsewhere: there is nothing left to edit.
    vi.mocked(client.listComments).mockResolvedValue(many.slice(1))
    await openThread('s1')
    await waitFor(() =>
      expect(
        screen.queryByRole('textbox', { name: 'Edit comment' }),
      ).toBeNull(),
    )
  })

  it('T-76-04 logging out clears it, and it never leaves the page', async () => {
    const stored = vi.spyOn(Storage.prototype, 'setItem')
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() })
    await openThread('s1')
    type(field(), 'Half a thought')
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    type(editField(), 'Very nice')
    openNews('t1')
    type(updateField(), 'Trains are')

    // A failed logout leaves the person signed in, with their text.
    request.mockRejectedValueOnce(new ApiError(500))
    const { result } = renderHook(() => useLogout())
    await result.current.logout()
    expect(updateField()).toHaveValue('Trains are')

    expect(request).toHaveBeenCalledTimes(1)
    request.mockResolvedValue(new Response(null, { status: 204 }))
    await result.current.logout()
    await waitFor(() => expect(updateField()).toHaveValue(''))
    await openThread('s1')
    expect(field()).toHaveValue('')
    expect(screen.queryByRole('textbox', { name: 'Edit comment' })).toBeNull()

    expect(stored).not.toHaveBeenCalled()
    expect(fetched).not.toHaveBeenCalled()
    expect(client.createComment).not.toHaveBeenCalled()
    expect(client.updateComment).not.toHaveBeenCalled()
    expect(client.createUpdate).not.toHaveBeenCalled()
  })
})
