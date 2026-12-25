/** @vitest-environment jsdom */
import type { Photo } from '@tripboard/shared'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'
import type { MapScene } from '../trips/trip-context'
import { PhotobookPage } from './PhotobookPage'

type Handlers = { onPictures?: (ids: string[]) => void }

const page = vi.hoisted(() => ({
  photos: [] as unknown[],
  revision: 0,
  scene: null as unknown,
  handlers: {} as unknown,
  // The same on every render: the page loads its list again for a new one.
  reload: () => undefined,
}))

vi.mock('../photobook/client', () => ({
  listPhotos: () =>
    Promise.resolve({ photos: page.photos, uploadsEnabled: true }),
  patchPhoto: vi.fn(),
  uploadPhoto: vi.fn(),
}))
vi.mock('../images/client', async (original) => ({
  ...(await original<typeof import('../images/client')>()),
  deleteImage: () => Promise.resolve(),
}))
vi.mock('../photobook/place-names', () => ({ usePlaceNames: () => () => null }))
vi.mock('../session', () => ({
  useSession: () => ({ reload: page.reload }),
}))
vi.mock('../photobook/use-uploads', () => ({
  useUploads: () => ({ enabled: true, open: false, running: false, items: [] }),
}))
vi.mock('../photobook/UploadDialog', () => ({ UploadDialog: () => null }))
vi.mock('../trips/trip-context', () => ({
  useTripData: () => ({
    trip: { id: 't1', name: 'Japan', role: 'owner', members: [] },
    spots: [],
    imageRevision: page.revision,
    scene: null,
  }),
  useMapScene: (scene: unknown, handlers: unknown) => {
    page.scene = scene
    page.handlers = handlers
  },
}))

function photo(id: string, change: Partial<Photo> = {}): Photo {
  return {
    id,
    tripId: 't1',
    url: `/images/${id}/file`,
    width: 300,
    height: 200,
    bytes: 40_000,
    lat: 35.66,
    lng: 139.7,
    takenAt: '2026-04-13T10:00:00',
    spotId: null,
    spotTitle: null,
    placeSource: 'exif',
    caption: null,
    uploadedBy: null,
    createdAt: '2026-05-01T00:00:00.000Z',
    zoom: null,
    original: null,
    ...change,
  }
}

function Search() {
  return <output data-testid="search">{useLocation().search}</output>
}

const element = (cards: string[]) => (
  <ConfirmProvider>
    <MemoryRouter initialEntries={['/trips/t1/photos?view=pictures']}>
      <PhotobookPage />
      <Search />
      {/* What the map draws, for the way of the focus. */}
      {cards.map((id) => (
        <button key={id} data-pictures={id} aria-label={id} />
      ))}
    </MemoryRouter>
  </ConfirmProvider>
)

async function openPage(photos: Photo[], cards: string[] = []) {
  page.photos = photos
  const view = render(element(cards))
  await waitFor(() =>
    expect((page.scene as MapScene).pictures?.status).toBe('ready'),
  )
  return {
    /** Another member's change. */
    live: async (next: Photo[]) => {
      page.photos = next
      page.revision += 1
      await act(async () => view.rerender(element(cards)))
    },
  }
}

const openPictures = (ids: string[]) =>
  act(() => (page.handlers as Handlers).onPictures?.(ids))
const counter = () => screen.getByTestId('viewer-counter')
const shows = (id: string) =>
  expect(screen.getByTestId('viewer-photo')).toHaveAttribute(
    'src',
    `/api/images/${id}/file`,
  )

async function deleteShown() {
  fireEvent.click(screen.getByRole('button', { name: 'Delete photo' }))
  const accept = await screen.findByTestId('confirm-accept')
  await act(async () => fireEvent.click(accept))
}

beforeEach(async () => {
  page.scene = null
  page.revision = 0
  await i18n.changeLanguage('en')
})

afterEach(cleanup)

// T-57-06 (R-57-12: the viewer on a stack)
describe('T-57-06 the viewer of the big pictures', () => {
  const stack = ['a', 'b', 'c'].map((id) => photo(id))
  const other = photo('z', { lat: 34.69, lng: 135.5 })

  it('goes only through the stack, and a photo added elsewhere does not change the counter', async () => {
    const { live } = await openPage([...stack, other])
    openPictures(['a', 'b', 'c'])
    shows('a')
    expect(counter()).toHaveTextContent('1 / 3')
    await live([...stack, other, photo('y', { lat: 43, lng: 141 })])
    expect(counter()).toHaveTextContent('1 / 3')
  })

  it('shows the next photo after deleting one, and closes after the last one with the focus on Big pictures', async () => {
    await openPage([...stack, other])
    openPictures(['a', 'b', 'c'])
    fireEvent.click(screen.getByTestId('viewer-next'))
    shows('b')
    expect(counter()).toHaveTextContent('2 / 3')
    await deleteShown()
    await waitFor(() => shows('c'))
    expect(counter()).toHaveTextContent('2 / 2')
    await deleteShown()
    await waitFor(() => shows('a'))
    expect(counter()).toHaveTextContent('1 / 1')
    await deleteShown()
    await waitFor(() =>
      expect(screen.queryByTestId('photo-lightbox')).toBeNull(),
    )
    await waitFor(() =>
      expect(screen.getByTestId('photobook-pictures')).toHaveFocus(),
    )
  })

  it('opens a card in the whole book and gives the focus to the last viewed one', async () => {
    await openPage([...stack, other], ['a', 'b'])
    openPictures(['a'])
    expect(counter()).toHaveTextContent('1 / 4')
    fireEvent.click(screen.getByTestId('viewer-next'))
    shows('b')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'b' })).toHaveFocus(),
    )
    expect(screen.getByTestId('search')).toHaveTextContent('?view=pictures')
  })
})

// T-57-03 (R-57-01, R-57-02, R-57-03), without a browser
it('T-57-03 publishes the placed photos in book order instead of the round markers', async () => {
  await openPage([
    photo('late', { takenAt: '2026-04-14T10:00:00' }),
    photo('early'),
    photo('nowhere', { lat: null, lng: null, placeSource: null }),
  ])
  const scene = page.scene as MapScene
  expect(scene.photos).toBeNull()
  expect(scene.pictures?.photos.map(({ id }) => id)).toEqual(['early', 'late'])
  expect(scene.pictures?.unplaced).toBe(1)
  expect(screen.queryByTestId('day-bar')).toBeNull()
  // opened by the address: a second click goes to the book
  fireEvent.click(screen.getByTestId('photobook-pictures'))
  expect(screen.getByTestId('search')).toBeEmptyDOMElement()
  expect((page.scene as MapScene).pictures).toBeNull()
  // from the map it goes back to the map
  fireEvent.click(screen.getByTestId('photobook-map'))
  fireEvent.click(screen.getByTestId('photobook-pictures'))
  expect(screen.getByTestId('search')).toHaveTextContent('?view=pictures')
  fireEvent.click(screen.getByTestId('photobook-pictures'))
  expect(screen.getByTestId('search')).toHaveTextContent('?view=map')
})
