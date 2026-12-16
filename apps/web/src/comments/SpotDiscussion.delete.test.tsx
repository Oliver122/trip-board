/** @vitest-environment jsdom */
import type { Comment, Spot } from '@tripboard/shared'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'
import * as client from './client'
import { SpotDiscussion } from './SpotDiscussion'

const comment = {
  id: 'c1',
  body: 'Nice',
  createdAt: '2026-04-12T10:00:00.000Z',
  editedAt: null,
  author: { id: 'u1', displayName: 'Ann', avatarUrl: null },
  canEdit: true,
  canDelete: true,
} as Comment

vi.mock('../session', () => ({ useSession: () => ({ user: null }) }))
vi.mock('./client', () => ({
  listComments: async () => [comment],
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComment: vi.fn(),
  markSpotRead: async () => undefined,
}))

const spot = { id: 's1', unreadComments: 0 } as unknown as Spot

describe('comment delete failure', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    await i18n.changeLanguage('en')
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  it('T-55-09 B7 a failed delete says the comment could not be deleted', async () => {
    vi.mocked(client.deleteComment).mockRejectedValue(new Error('http_500'))
    const onToast = vi.fn()
    render(
      <ConfirmProvider>
        <SpotDiscussion spot={spot} onToast={onToast} />
      </ConfirmProvider>,
    )
    fireEvent.click(await screen.findByTestId('comment-delete'))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await vi.waitFor(() =>
      expect(onToast).toHaveBeenCalledWith(
        'The comment could not be deleted. Try again.',
      ),
    )
    expect(screen.getByText('Nice')).toBeVisible()
  })
})
