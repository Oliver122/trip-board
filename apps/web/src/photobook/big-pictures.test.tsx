/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmProvider } from '../components/ui/confirm'
import i18n from '../i18n'
import type { MapPicture, PictureScene } from '../trips/trip-context'
import { BigPictures } from './BigPictures'
import { BigPicturesPart } from './BigPicturesPart'

vi.mock('maplibre-gl', () => ({
  LngLat: class {
    constructor(
      public lng: number,
      public lat: number,
    ) {}
  },
}))

const bbox = { minLng: 129, minLat: 31, maxLng: 146, maxLat: 46 }

/** A flat map: 100 px per degree, `centre` in the middle. */
function fakeMap(width: number, height = 700) {
  const container = document.createElement('div')
  const canvas = document.createElement('div')
  container.append(canvas)
  document.body.append(container)
  Object.defineProperty(container, 'clientWidth', { value: width })
  Object.defineProperty(container, 'clientHeight', { value: height })
  const listeners = new Map<string, Set<() => void>>()
  const handler = () => ({
    isEnabled: () => true,
    enable: vi.fn(),
    disable: vi.fn(),
    enableRotation: vi.fn(),
    disableRotation: vi.fn(),
  })
  const state = { lng: 0, lat: 0, zoom: 10 }
  const map = {
    dragRotate: handler(),
    touchPitch: handler(),
    touchZoomRotate: handler(),
    keyboard: handler(),
    getMinZoom: () => -2,
    getMaxZoom: () => 22,
    setMinZoom: vi.fn(),
    setTransformConstrain: vi.fn(),
    resize: vi.fn(),
    easeTo: vi.fn(),
    fitBounds: vi.fn(),
    getContainer: () => container,
    getCanvasContainer: () => canvas,
    getZoom: () => state.zoom,
    getCenter: () => ({ lng: state.lng, lat: state.lat }),
    project: ([lng, lat]: [number, number]) => ({
      x: width / 2 + (lng - state.lng) * 100,
      y: height / 2 - (lat - state.lat) * 100,
    }),
    on: (name: string, run: () => void) => {
      listeners.set(name, (listeners.get(name) ?? new Set()).add(run))
    },
    off: (name: string, run: () => void) => listeners.get(name)?.delete(run),
  }
  const move = (to: Partial<typeof state>) =>
    act(() => {
      Object.assign(state, to)
      listeners.get('move')?.forEach((run) => run())
    })
  return { map: map as unknown as MaplibreMap, spies: map, move }
}

function picture(id: string, change: Partial<MapPicture> = {}): MapPicture {
  return {
    id,
    lng: 0,
    lat: 0,
    src: `/api/images/${id}/file`,
    label: `Photo 10:00, ${id}`,
    place: `Place ${id}`,
    width: 1200,
    height: 800,
    bytes: 200_000,
    ...change,
  }
}

const handlers = {
  onOpen: vi.fn(),
  onLoadAll: vi.fn(),
  onRetry: vi.fn(),
  onBack: vi.fn(),
}

function open(
  photos: MapPicture[],
  { width = 1280, ...scene }: Partial<PictureScene> & { width?: number } = {},
) {
  const fake = fakeMap(width)
  const element = (next: MapPicture[]) => (
    <BigPictures
      map={fake.map}
      bbox={bbox}
      scene={{ status: 'ready', unplaced: 0, ...scene, photos: next }}
      {...handlers}
    />
  )
  const view = render(element(photos))
  return {
    ...fake,
    unmount: view.unmount,
    update: (next: MapPicture[]) => view.rerender(element(next)),
  }
}

const stackOf = (count: number) =>
  Array.from({ length: count }, (_, index) => picture(`p${index}`))
const cards = () => screen.queryAllByTestId('picture-card')
const stack = () => screen.getByTestId('picture-stack')

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

// T-57-02 (R-57-04, R-57-06, R-57-07, R-57-08: cards and stacks)
describe('T-57-02 the picture layer', () => {
  it.each([
    [1024, 220],
    [640, 170],
    [639, 120],
  ])('keeps every ratio at a map width of %i px', (width, size) => {
    open(
      [
        picture('wide', { lng: -2, width: 1500, height: 1000 }),
        picture('high', { lng: 0, width: 1000, height: 1500 }),
        picture('panorama', { lng: 2, width: 3000, height: 1000 }),
      ],
      { width },
    )
    const boxes = cards().map(({ dataset, style }) => ({
      id: dataset.picture,
      width: parseFloat(style.width) - 8,
      height: parseFloat(style.height) - 8,
    }))
    expect(boxes.map(({ id }) => id)).toEqual(['wide', 'high', 'panorama'])
    for (const [index, ratio] of [3 / 2, 2 / 3, 3].entries()) {
      const box = boxes[index]!
      expect(Math.max(box.width, box.height)).toBeCloseTo(size, 3)
      expect(box.width / box.height).toBeCloseTo(ratio, 3)
    }
  })

  it('shows one photo behind a stack of two, and two and the number on a stack of seven', () => {
    const { update } = open(stackOf(2))
    expect(stack().querySelectorAll('img')).toHaveLength(2)
    expect(screen.getByTestId('picture-count')).toHaveTextContent('2')
    update(stackOf(7))
    const images = [...stack().querySelectorAll('img')]
    expect(images).toHaveLength(3)
    // the first photo in book order is on top
    expect(images[2]).toHaveAttribute('src', '/api/images/p0/file')
    expect(screen.getByTestId('picture-count')).toHaveTextContent('7')
    expect(cards()).toHaveLength(0)
  })

  it('names cards and stacks in both languages, and nothing can be dragged', async () => {
    open([picture('alone', { lng: 3 }), ...stackOf(7)])
    expect(cards()[0]).toHaveAccessibleName('Photo 10:00, alone')
    expect(stack()).toHaveAccessibleName('7 photos, Place p0')
    await act(() => i18n.changeLanguage('de'))
    expect(stack()).toHaveAccessibleName('7 Fotos, Place p0')
    const name = (count: number) =>
      i18n.t('photobook.pictures.stack', { count, place: 'X' })
    expect([name(1), name(2)]).toEqual(['1 Foto, X', '2 Fotos, X'])
    await act(() => i18n.changeLanguage('en'))
    expect([name(1), name(2)]).toEqual(['1 photo, X', '2 photos, X'])
    expect(document.querySelector('[draggable="true"]')).toBeNull()
    expect(document.querySelector('.maplibregl-marker')).toBeNull()
  })

  it('draws only what touches the map, in book order also after the map has moved', () => {
    const { move } = open([
      picture('west', { lng: -9 }),
      picture('middle'),
      picture('east', { lng: 5 }),
    ])
    const ids = () => cards().map(({ dataset }) => dataset.picture)
    // 1280 px show 6.4° to each side
    expect(ids()).toEqual(['middle', 'east'])
    move({ lng: -4 })
    expect(ids()).toEqual(['west', 'middle'])
    // the date line is no edge: 359° is next to 0°
    move({ lng: 359 })
    expect(ids()).toEqual(['middle', 'east'])
  })

  it('opens a card with its photo and a stack with all of its photos', () => {
    open([picture('alone', { lng: 3 }), ...stackOf(3)])
    fireEvent.click(cards()[0]!)
    expect(handlers.onOpen).toHaveBeenLastCalledWith(['alone'])
    fireEvent.click(stack())
    expect(handlers.onOpen).toHaveBeenLastCalledWith(['p0', 'p1', 'p2'])
  })
})

// T-57-04, T-57-08, T-57-09 (R-57-09, R-57-10, R-57-11, R-57-13), without a browser
describe('T-57-04 the map of the mode', () => {
  it('fits all photos once, again with the button, and never on a later change', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduced-motion'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }))
    const { spies, update } = open([picture('a')])
    expect(spies.easeTo).toHaveBeenCalledTimes(1)
    expect(spies.easeTo).toHaveBeenLastCalledWith(
      expect.objectContaining({ zoom: 15, bearing: 0, pitch: 0, duration: 0 }),
    )
    update([picture('a'), picture('b', { lng: 60 })])
    expect(spies.easeTo).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Show all photos' }))
    expect(spies.easeTo).toHaveBeenCalledTimes(2)
    expect(spies.easeTo.mock.lastCall![0].zoom).toBeLessThan(5)
  })

  it('fits again when the map was freed again, as in StrictMode', () => {
    const { map, spies } = fakeMap(375)
    render(
      <StrictMode>
        <ConfirmProvider>
          <BigPictures
            map={map}
            bbox={bbox}
            scene={{ status: 'ready', unplaced: 0, photos: [picture('a')] }}
            {...handlers}
          />
        </ConfirmProvider>
      </StrictMode>,
    )
    const freed = spies.setTransformConstrain.mock
    expect(freed.lastCall![0]).toBeTypeOf('function')
    expect(spies.easeTo.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
      freed.invocationCallOrder.at(-1)!,
    )
  })

  it('lets the map go out of its limits only while the mode is open', () => {
    const { spies, unmount } = open([picture('a')])
    expect(spies.setTransformConstrain).toHaveBeenCalledTimes(1)
    expect(spies.dragRotate.disable).toHaveBeenCalled()
    unmount()
    expect(spies.setTransformConstrain).toHaveBeenLastCalledWith(null)
    expect(spies.setMinZoom).toHaveBeenLastCalledWith(-2)
    expect(spies.dragRotate.enable).toHaveBeenCalled()
  })
})

describe('T-57-08 photos without a place', () => {
  it('says how many are missing, and nothing when all have a place', () => {
    open([picture('a')], { unplaced: 1 })
    expect(screen.getByTestId('pictures-unplaced')).toHaveTextContent(
      '1 photo without a place is not shown',
    )
    cleanup()
    open([picture('a')], { unplaced: 2 })
    expect(screen.getByTestId('pictures-unplaced')).toHaveTextContent(
      '2 photos without a place are not shown',
    )
    cleanup()
    open([picture('a')])
    expect(screen.queryByTestId('pictures-unplaced')).toBeNull()
  })

  it('shows the trip region and the way back when no photo has a place', () => {
    const { spies } = open([], { unplaced: 2 })
    expect(spies.fitBounds).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('pictures-show-all')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the book' }))
    expect(handlers.onBack).toHaveBeenCalled()
  })

  it('has a loading and an error state', () => {
    const { spies } = open([], { status: 'loading' })
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(spies.fitBounds).not.toHaveBeenCalled()
    cleanup()
    open([], { status: 'error' })
    expect(
      screen.getByText('The photobook could not be loaded.'),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(handlers.onRetry).toHaveBeenCalled()
  })
})

it('T-57-09 in low data shows sizes instead of photos and one button for all of them', () => {
  const held = stackOf(3).map((photo) => ({ ...photo, src: null }))
  const { update } = open([...held, picture('shown', { lng: 3 })])
  expect(stack().querySelector('img')).toBeNull()
  expect(stack()).toHaveTextContent('200 kB')
  // the size is seen, so it is said too
  expect(stack()).toHaveAccessibleName('3 photos, Place p0, 200 kB')
  const button = screen.getByTestId('pictures-load-all')
  // only what is not loaded yet
  expect(button).toHaveTextContent('Load all (600 kB)')
  fireEvent.click(button)
  expect(handlers.onLoadAll).toHaveBeenCalled()
  update(stackOf(3))
  expect(screen.queryByTestId('pictures-load-all')).toBeNull()
})

// T-57-12 (R-57-15: a failure stays on the map area)
it('T-57-12 says so when the pictures cannot be drawn, and Try again shows them', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const { map, spies } = fakeMap(1280)
  const project = spies.project
  spies.project = () => {
    throw new Error('broken')
  }
  render(
    <ConfirmProvider>
      <div data-testid="toolbar" />
      <BigPicturesPart
        map={map}
        bbox={bbox}
        scene={{ status: 'ready', unplaced: 0, photos: [picture('a')] }}
        {...handlers}
      />
    </ConfirmProvider>,
  )
  const error = await screen.findByTestId('pictures-error')
  expect(error).toHaveTextContent('The big pictures could not be loaded.')
  expect(screen.getByTestId('toolbar')).toBeInTheDocument()
  spies.project = project
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByTestId('picture-card')).toBeInTheDocument()
  expect(screen.queryByTestId('pictures-error')).toBeNull()
})
