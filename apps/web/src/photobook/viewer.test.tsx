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
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'
import { Viewer } from './Viewer'
import { successorOf } from './viewer-successor'

function photo(id: string, change: Partial<Photo> = {}): Photo {
  return {
    id,
    tripId: 't',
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
    uploadedBy: { id: 'u', name: 'Aiko' },
    createdAt: '2026-05-01T00:00:00.000Z',
    zoom: null,
    original: null,
    ...change,
  }
}

const spies = {
  close: vi.fn(),
  remove: vi.fn(),
  save: vi.fn(),
  showOnMap: vi.fn(),
}
let setPhotos: (change: (photos: Photo[]) => Photo[]) => void
let preloaded: string[] = []

/** jsdom has no PointerEvent, so coordinates and pointer ids would be lost. */
class TestPointerEvent extends MouseEvent {
  pointerId: number
  pointerType: string
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init)
    this.pointerId = init.pointerId ?? 1
    this.pointerType = init.pointerType ?? 'mouse'
  }
}

function Parent({
  initial,
  start,
  lowData,
}: {
  initial: Photo[]
  start: string
  lowData: boolean
}) {
  const [photos, set] = useState(initial)
  const [photoId, setPhotoId] = useState<string | null>(start)
  const [loaded, setLoaded] = useState<string[]>([])
  setPhotos = set
  if (photoId === null) return null
  return (
    <Viewer
      photos={photos}
      photoId={photoId}
      locale="en"
      canEdit
      lowData={lowData}
      isShown={(id) => !lowData || loaded.includes(id)}
      placeOf={(item) => (item.lat === null ? null : 'Tokyo')}
      labelOf={(item) => `Label ${item.id}`}
      onMove={setPhotoId}
      onLoad={(item) => setLoaded((ids) => [...ids, item.id])}
      onClose={() => {
        spies.close()
        setPhotoId(null)
      }}
      onShowOnMap={spies.showOnMap}
      onSaveCaption={spies.save}
      onDelete={async (item) => {
        spies.remove(item.id)
        set((all) => all.filter((other) => other.id !== item.id))
        return true
      }}
    />
  )
}

const three = [photo('a'), photo('b', { caption: 'Crossing' }), photo('c')]

function open(start = 'b', initial = three, lowData = false) {
  render(
    <ConfirmProvider>
      <Parent initial={initial} start={start} lowData={lowData} />
    </ConfirmProvider>,
  )
}

const get = (id: string) => screen.getByTestId(id)
const src = () => get('viewer-photo').getAttribute('src')
const shows = (id: string) => expect(src()).toBe(`/api/images/${id}/file`)
const press = (key: string, more: object = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more })
const focusInside = () =>
  expect(get('photo-lightbox')).toContainElement(
    document.activeElement as HTMLElement,
  )

const touchAt = (id: number, x: number, y: number) => ({
  pointerType: 'touch',
  pointerId: id,
  clientX: x,
  clientY: y,
})

function swipe(dx: number, dy = 0, fingers = 1) {
  const area = get('viewer-photo')
  for (let id = 1; id <= fingers; id++) {
    fireEvent.pointerDown(area, touchAt(id, 200, 200))
  }
  for (let id = 1; id <= fingers; id++) {
    fireEvent.pointerMove(area, touchAt(id, 200 + dx, 200 + dy))
    fireEvent.pointerUp(area, touchAt(id, 200 + dx, 200 + dy))
  }
}

async function accept() {
  fireEvent.click(get('lightbox-delete'))
  await act(async () => {
    fireEvent.click(get('confirm-accept'))
  })
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.clearAllMocks()
  spies.save.mockResolvedValue(true)
  preloaded = []
  vi.stubGlobal('PointerEvent', TestPointerEvent)
  // A stage with a size, so that the fit and the zoom levels are real.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 800,
  })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 600,
  })
  HTMLImageElement.prototype.decode = () => new Promise<void>(() => undefined)
  vi.stubGlobal(
    'Image',
    class {
      set src(value: string) {
        preloaded.push(value)
      }
    },
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('photo viewer', () => {
  it('T-56-08 moves with keys, buttons and swipes without wrapping around', () => {
    open('a')
    expect(get('viewer-counter')).toHaveTextContent('1 / 3')
    expect(get('viewer-previous')).toBeDisabled()
    press('ArrowLeft')
    press('ArrowRight', { altKey: true })
    shows('a')
    press('ArrowRight')
    shows('b')
    expect(screen.getByText('2 of 3: Crossing')).toBeInTheDocument()
    swipe(-30)
    swipe(-60, 80)
    swipe(-60, 0, 2)
    shows('b')
    swipe(-60)
    shows('c')
    swipe(60)
    shows('b')
    get('viewer-next').focus()
    fireEvent.click(get('viewer-next'))
    expect(get('viewer-next')).toBeDisabled()
    focusInside()
    press('ArrowRight')
    shows('c')
  })

  it('T-56-08 keeps the photo while editing, and Escape ends editing first', () => {
    open()
    fireEvent.click(get('caption-edit'))
    expect(get('caption-input')).toHaveFocus()
    expect(get('viewer-previous')).toBeDisabled()
    expect(get('viewer-next')).toBeDisabled()
    expect(get('lightbox-delete')).toBeDisabled()
    press('ArrowRight')
    swipe(-80)
    shows('b')
    press('Escape')
    expect(screen.queryByTestId('caption-input')).not.toBeInTheDocument()
    expect(get('caption-edit')).toHaveFocus()
    expect(spies.close).not.toHaveBeenCalled()
    press('Escape')
    expect(spies.close).toHaveBeenCalledOnce()
  })

  it('T-56-08 keeps the field and the text after a failed save', async () => {
    spies.save.mockResolvedValueOnce(false)
    open()
    fireEvent.click(get('caption-edit'))
    fireEvent.change(get('caption-input'), { target: { value: ' New ' } })
    act(() =>
      setPhotos((all) => all.map((item) => ({ ...item, caption: 'Theirs' }))),
    )
    expect(get('caption-input')).toHaveValue(' New ')
    await act(async () => {
      fireEvent.click(get('caption-save'))
    })
    expect(get('caption-input')).toHaveValue(' New ')
    expect(spies.save).toHaveBeenLastCalledWith(expect.anything(), 'New')
    fireEvent.change(get('caption-input'), { target: { value: '  ' } })
    await act(async () => {
      fireEvent.click(get('caption-save'))
    })
    expect(spies.save).toHaveBeenLastCalledWith(expect.anything(), null)
    expect(screen.queryByTestId('caption-input')).not.toBeInTheDocument()
    expect(get('caption-edit')).toHaveFocus()
  })

  it('T-56-08 closes with the X button while editing', () => {
    open()
    fireEvent.click(get('caption-edit'))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(spies.close).toHaveBeenCalledOnce()
  })

  it('T-56-08 asks before deleting, and cancelling deletes nothing', async () => {
    open()
    fireEvent.click(get('lightbox-delete'))
    expect(get('confirm-dialog')).toHaveTextContent('Delete this photo?')
    press('ArrowRight')
    shows('b')
    await act(async () => {
      fireEvent.click(get('confirm-cancel'))
    })
    expect(spies.remove).not.toHaveBeenCalled()
    shows('b')
  })

  it('T-56-08 shows the next photo after a delete, then the previous, then closes', async () => {
    open()
    await accept()
    shows('c')
    focusInside()
    await accept()
    shows('a')
    await accept()
    expect(spies.remove.mock.calls).toEqual([['b'], ['c'], ['a']])
    expect(spies.close).toHaveBeenCalled()
    expect(screen.queryByTestId('photo-lightbox')).not.toBeInTheDocument()
  })

  it('T-56-08 treats a live delete the same way', () => {
    open()
    act(() => setPhotos((all) => all.filter((item) => item.id === 'a')))
    shows('a')
    expect(get('viewer-counter')).toHaveTextContent('1 / 1')
    act(() => setPhotos(() => []))
    expect(spies.close).toHaveBeenCalled()
  })

  it('T-56-08 does not delete another photo after a live delete under the dialog', async () => {
    open()
    fireEvent.click(get('lightbox-delete'))
    act(() => setPhotos((all) => all.filter((item) => item.id !== 'b')))
    await act(async () => {
      fireEvent.click(get('confirm-accept'))
    })
    expect(spies.remove).not.toHaveBeenCalled()
    shows('c')
  })

  it('T-56-08 changes only the counter for a new photo before the open one', () => {
    open()
    act(() => setPhotos((all) => [photo('new'), ...all]))
    shows('b')
    expect(get('viewer-counter')).toHaveTextContent('3 / 4')
  })

  it('T-56-08 preloads the neighbours', () => {
    open()
    expect(preloaded).toEqual(['/api/images/a/file', '/api/images/c/file'])
  })

  it('T-56-08 loads nothing with low data until asked', async () => {
    open('b', three, true)
    expect(screen.queryByTestId('viewer-photo')).not.toBeInTheDocument()
    expect(preloaded).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Load photo' }))
    await waitFor(() => shows('b'))
    expect(preloaded).toEqual([])
    focusInside()
  })

  it('T-56-08 offers the map only for a photo with a point', () => {
    open('a', [photo('a'), photo('b', { lat: null, lng: null })])
    fireEvent.click(get('viewer-show-on-map'))
    expect(spies.showOnMap).toHaveBeenCalledOnce()
    press('ArrowRight')
    expect(screen.queryByTestId('viewer-show-on-map')).not.toBeInTheDocument()
  })

  const full = () => get('viewer-full-picture').getAttribute('aria-pressed')
  const level = () => get('zoom-stage').getAttribute('data-zoom-percent')
  const doubleTap = () => {
    const area = get('viewer-photo')
    for (let tap = 0; tap < 2; tap++) {
      fireEvent.pointerDown(area, touchAt(1, 100, 100))
      fireEvent.pointerUp(area, touchAt(1, 100, 100))
    }
  }

  it('T-67-14 F and the zoom keys type text in the caption field', () => {
    open()
    const fit = level()
    fireEvent.click(get('caption-edit'))
    for (const key of ['f', 'F', '+', '-', '0']) {
      // Not prevented: the key reaches the field.
      expect(press(key)).toBe(true)
    }
    expect(full()).toBe('false')
    expect(level()).toBe(fit)
    fireEvent.click(get('caption-cancel'))
    press('+')
    expect(level()).not.toBe(fit)
    press('0')
    expect(level()).toBe(fit)
    press('f')
    expect(full()).toBe('true')
    press('Escape')
    expect(full()).toBe('false')
    expect(spies.close).not.toHaveBeenCalled()
  })

  it('T-67-14 a double tap zooms, and a swipe while zoomed keeps the photo', () => {
    open()
    const fit = level()
    doubleTap()
    expect(level()).not.toBe(fit)
    swipe(-80)
    press('ArrowRight')
    shows('b')
    fireEvent.click(get('viewer-next'))
    shows('c')
    expect(level()).toBe(fit)
    swipe(80)
    shows('b')
  })

  it('T-67-14 a photo that is not loaded cannot be zoomed', () => {
    open('b', three, true)
    expect(get('viewer-zoom-in')).toBeDisabled()
    expect(get('viewer-zoom-out')).toBeDisabled()
    press('+')
    expect(screen.queryByTestId('zoom-stage')).not.toBeInTheDocument()
  })

  it('T-67-14 offers the original only for a photo that has one', () => {
    open('a', [photo('a', { original: { bytes: 2_000_000 } }), photo('b')])
    expect(get('viewer-download-original')).toHaveAttribute(
      'href',
      '/api/images/a/original',
    )
    expect(get('viewer-download-original')).toHaveAttribute('download')
    press('ArrowRight')
    expect(
      screen.queryByTestId('viewer-download-original'),
    ).not.toBeInTheDocument()
  })

  it('T-56-08 picks the successor from the old order', () => {
    const order = ['a', 'b', 'c', 'd']
    expect(successorOf(order, 'b', new Set(['a', 'd']))).toBe('d')
    expect(successorOf(order, 'd', new Set(['a', 'b']))).toBe('b')
    expect(successorOf(order, 'a', new Set())).toBeNull()
  })
})
