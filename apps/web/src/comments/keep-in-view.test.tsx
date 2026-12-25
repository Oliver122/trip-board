/** @vitest-environment jsdom */
import type { Comment, Spot } from '@tripboard/shared'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'
import { listComments, markSpotRead } from './client'
import { SpotDiscussion } from './SpotDiscussion'

vi.mock('../session', () => ({ useSession: () => ({ user: null }) }))
vi.mock('./client', () => ({
  listComments: vi.fn(),
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComment: vi.fn(),
  markSpotRead: vi.fn(async () => undefined),
}))

const spot = { id: 's1', unreadComments: 1 } as unknown as Spot
const comment = {
  id: 'c1',
  body: 'Nice',
  createdAt: '2026-04-12T10:00:00.000Z',
  editedAt: null,
  author: { id: 'u1', displayName: 'Ann', avatarUrl: null },
  canEdit: false,
  canDelete: false,
} as Comment

// jsdom has no layout. This stands in for a 600 px panel with a discussion of
// 200 px below the photos.
const panel = 600
const discussion = 200
let photos = 0
let scrollTop = 0
let resized: (() => void) | null = null
let observed: Element[] = []
let intersect: (() => void) | null = null
const maxTop = () => Math.max(0, photos + discussion - panel)

function onScreen() {
  return photos < scrollTop + panel && photos + discussion > scrollTop
}

function grow(height: number) {
  act(() => {
    photos = height
    resized?.()
    intersect?.()
  })
}

function scrollTo(top: number) {
  scrollTop = top
  fireEvent.scroll(screen.getByTestId('body'))
}

function tree(focus: boolean, extra = false) {
  return (
    <ConfirmProvider>
      <div data-modal-body data-testid="body">
        <div data-testid="photos" />
        {extra ? <div data-testid="extra" /> : null}
        <SpotDiscussion
          spot={spot}
          onToast={() => undefined}
          focusOnMount={focus}
        />
      </div>
    </ConfirmProvider>
  )
}

describe('a discussion opened from News', () => {
  let answer: (comments: Comment[]) => void

  beforeEach(async () => {
    photos = 500
    scrollTop = 0
    resized = null
    observed = []
    intersect = null
    vi.mocked(markSpotRead).mockClear()
    vi.mocked(listComments).mockReturnValue(
      new Promise((resolve) => (answer = resolve)),
    )
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback
        }
        observe(element: Element) {
          observed.push(element)
        }
        disconnect() {
          resized = null
        }
      },
    )
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: unknown[]) => void) {
          intersect = () => callback([{ isIntersecting: onScreen() }])
        }
        observe() {}
        disconnect() {}
      },
    )
    const proto = HTMLElement.prototype
    Element.prototype.scrollIntoView = () => {
      scrollTop = Math.min(photos, maxTop())
    }
    vi.spyOn(proto, 'scrollTop', 'get').mockImplementation(() => scrollTop)
    vi.spyOn(proto, 'scrollHeight', 'get').mockImplementation(
      () => photos + discussion,
    )
    vi.spyOn(proto, 'clientHeight', 'get').mockImplementation(() => panel)
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })

  it('T-24-23 stays on screen while the photos load, and is then read', async () => {
    render(tree(true))
    act(() => intersect?.())
    expect(scrollTop).toBe(100)
    grow(1500)
    expect(onScreen()).toBe(true)
    expect(markSpotRead).not.toHaveBeenCalled()
    await act(async () => answer([comment]))
    expect(markSpotRead).toHaveBeenCalledWith('s1', comment.createdAt)
  })

  it('T-24-23 watches content that is added above it later', async () => {
    const view = render(tree(true))
    await act(async () => view.rerender(tree(true, true)))
    expect(observed).toContain(screen.getByTestId('extra'))
  })

  it.each([
    ['wheel', () => fireEvent.wheel(screen.getByTestId('photos'))],
    ['touch', () => fireEvent.touchMove(screen.getByTestId('photos'))],
    ['click', () => fireEvent.pointerDown(screen.getByTestId('photos'))],
    ['key', () => fireEvent.keyDown(document.body, { key: 'PageUp' })],
    ['scrollbar', () => scrollTo(0)],
  ])(
    'T-24-23 the person is not pulled back after a %s, and an unseen comment stays unread',
    async (_name, action) => {
      render(tree(true))
      act(() => intersect?.())
      action()
      scrollTop = 0
      grow(1500)
      expect(scrollTop).toBe(0)
      await act(async () => answer([comment]))
      expect(screen.getByText('Nice')).toBeInTheDocument()
      expect(markSpotRead).not.toHaveBeenCalled()
    },
  )

  it('T-24-23 a scroll event of the growing content does not end it', () => {
    render(tree(true))
    photos = 900
    scrollTo(400)
    grow(1500)
    expect(onScreen()).toBe(true)
  })

  it('T-24-24 a spot opened from the list does not scroll by itself', async () => {
    render(tree(false))
    grow(1500)
    await act(async () => answer([comment]))
    expect(scrollTop).toBe(0)
    expect(markSpotRead).not.toHaveBeenCalled()
  })
})
