/** @vitest-environment jsdom */
import type { Comment, Spot } from '@tripboard/shared'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { clearDrafts } from '../comments/drafts'
import { SpotDiscussion } from '../comments/SpotDiscussion'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'
import * as spotsClient from '../spots/client'
import { BoardPage } from './BoardPage'

const spot = (id: string) => ({
  id,
  tripId: 't1',
  title: `Spot ${id}`,
  address: null,
  info: null,
  link: null,
  lat: 40.1,
  lng: 9.7,
  kinds: [],
  baseCategory: 'other',
  commentCount: 1,
  unreadComments: 0,
})

const data = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))

vi.mock('../trips/trip-context', () => ({
  useTripData: () => data.value,
  useMapScene: () => undefined,
}))
vi.mock('../session', () => ({
  useSession: () => ({ user: null, reload: () => undefined }),
}))
vi.mock('../list-follows-map', () => ({
  useListFollowsMap: () => ({ enabled: false }),
}))
vi.mock('../kinds/store', () => ({ useTripKinds: () => ({ kinds: [] }) }))
vi.mock('../components/phone/use-phone', () => ({
  usePhoneView: () => ({ phone: false, view: 'list', setView: () => {} }),
}))
vi.mock('../comments/client', () => ({
  listComments: async () => [
    {
      id: 'c1',
      body: 'Nice',
      createdAt: '2026-04-12T10:00:00.000Z',
      editedAt: null,
      author: null,
      canEdit: true,
      canDelete: false,
      mentions: [],
    } as unknown as Comment,
  ],
  markSpotRead: async () => undefined,
}))
vi.mock('../spots/client', async (original) => ({
  ...(await original<typeof import('../spots/client')>()),
  getSpot: vi.fn(),
  updateSpot: vi.fn(),
}))
vi.mock('../trips/client', () => ({ getTrip: async () => ({}) }))
vi.mock('../spots/SpotList', () => ({
  SpotList: ({ onSelect }: { onSelect: (id: string) => void }) => (
    <input aria-label="open-s2" onClick={() => onSelect('s2')} />
  ),
}))
vi.mock('../spots/SpotPanel', () => ({
  SpotPanel: ({
    spot,
    onClose,
    onSubmit,
  }: {
    spot: Spot | null
    onClose: () => void
    onSubmit: () => void
  }) => (
    <section aria-label={`panel-${spot?.id ?? 'new'}`}>
      {spot ? (
        <SpotDiscussion key={spot.id} spot={spot} onToast={() => undefined} />
      ) : null}
      <input aria-label="close-panel" onClick={onClose} />
      <input aria-label="save-spot" onClick={onSubmit} />
    </section>
  ),
}))

const panel = (id: string) => screen.queryByLabelText(`panel-${id}`)
const editField = () => screen.queryByRole('textbox', { name: 'Edit comment' })
const question = () => screen.findByText('Discard unsaved changes?')

async function openEdit(text?: string) {
  render(
    <ConfirmProvider>
      <MemoryRouter initialEntries={['/trips/t1?spot=s1']}>
        <Routes>
          <Route path="/trips/:id" element={<BoardPage />} />
        </Routes>
      </MemoryRouter>
    </ConfirmProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
  if (text) fireEvent.change(editField()!, { target: { value: text } })
}

describe('leaving a spot with a comment edit', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    data.value = {
      trip: { id: 't1', name: 'Sardinia', role: 'owner', members: [] },
      spots: [spot('s1'), spot('s2')],
      total: 2,
      entries: [],
      setEntries: vi.fn(),
      setTrip: vi.fn(),
      updateSpots: vi.fn(),
      notices: [],
      dismissNotice: vi.fn(),
      liveError: null,
    }
    vi.mocked(spotsClient.getSpot).mockRejectedValue(new ApiError(500))
  })
  afterEach(() => {
    cleanup()
    clearDrafts()
    vi.unstubAllGlobals()
  })

  it('T-76-03 a changed edit asks before the panel closes', async () => {
    await openEdit('Very nice')
    fireEvent.click(screen.getByLabelText('close-panel'))
    await question()
    fireEvent.click(screen.getByTestId('confirm-cancel'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(editField()).toHaveValue('Very nice')

    fireEvent.click(screen.getByLabelText('close-panel'))
    await question()
    fireEvent.click(screen.getByTestId('confirm-accept'))
    await waitFor(() => expect(panel('s1')).toBeNull())
  })

  it('T-76-03 a changed edit asks before another spot opens', async () => {
    await openEdit('Very nice')
    fireEvent.click(screen.getByLabelText('open-s2'))
    await question()
    fireEvent.click(screen.getByTestId('confirm-cancel'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(panel('s2')).toBeNull()
    expect(editField()).toHaveValue('Very nice')

    fireEvent.click(screen.getByLabelText('open-s2'))
    await question()
    fireEvent.click(screen.getByTestId('confirm-accept'))
    await waitFor(() => expect(panel('s2')).not.toBeNull())
    expect(editField()).toBeNull()
  })

  it('T-76-03 a changed edit asks before *Add new* opens an empty panel', async () => {
    const overlay = document.createElement('div')
    overlay.id = 'trip-map-overlay'
    document.body.append(overlay)
    try {
      await openEdit('Very nice')
      fireEvent.click(screen.getByTestId('add-new'))
      await question()
      expect(panel('new')).toBeNull()
      fireEvent.click(screen.getByTestId('confirm-accept'))
      await waitFor(() => expect(panel('new')).not.toBeNull())
    } finally {
      cleanup()
      overlay.remove()
    }
  })

  it('T-76-03 saving the spot keeps a changed edit for the next time', async () => {
    vi.mocked(spotsClient.updateSpot).mockResolvedValue(
      spot('s1') as unknown as Spot,
    )
    await openEdit('Very nice')
    fireEvent.click(screen.getByLabelText('save-spot'))
    await waitFor(() => expect(panel('s1')).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    cleanup()
    render(
      <ConfirmProvider>
        <SpotDiscussion
          spot={spot('s1') as unknown as Spot}
          onToast={() => undefined}
        />
      </ConfirmProvider>,
    )
    await waitFor(() => expect(editField()).toHaveValue('Very nice'))
  })

  it('T-76-03 an unchanged edit closes at once', async () => {
    await openEdit()
    fireEvent.click(screen.getByLabelText('close-panel'))
    await waitFor(() => expect(panel('s1')).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
