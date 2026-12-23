/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { getImage } from '../images/client'
import { ZoomStage, type ZoomItem, type ZoomStageHandle } from './ZoomStage'

vi.mock('../images/client', async (load) => ({
  ...(await load<typeof import('../images/client')>()),
  getImage: vi.fn(),
}))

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

type Decode = { src: string; done: () => void; fail: () => void }
let decodes: Decode[] = []
const view = { width: 800, height: 600 }

const item: ZoomItem = {
  id: 'a',
  url: '/images/a/file?sig=1',
  width: 2000,
  height: 1500,
  bytes: 400_000,
  zoom: {
    url: '/images/a/file?zoom=1',
    bytes: 6_200_000,
    width: 4000,
    height: 3000,
  },
}

beforeEach(async () => {
  decodes = []
  await i18n.changeLanguage('en')
  vi.stubGlobal('PointerEvent', TestPointerEvent)
  for (const side of ['width', 'height'] as const) {
    const name = side === 'width' ? 'clientWidth' : 'clientHeight'
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get: () => view[side],
    })
  }
  HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
    const src = this.getAttribute('src') ?? ''
    return new Promise<void>((done, fail) => {
      decodes.push({ src, done, fail })
    })
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.mocked(getImage).mockReset()
  view.width = 800
  view.height = 600
})

function open(change: Partial<Parameters<typeof ZoomStage>[0]> = {}) {
  const ref = createRef<ZoomStageHandle>()
  const onSwipe = vi.fn()
  const onZoomChange = vi.fn()
  const props = {
    item,
    alt: 'Crossing',
    lowData: false,
    onSwipe,
    onZoomChange,
    ...change,
  }
  const result = render(<ZoomStage ref={ref} {...props} />)
  const rerender = (next: Partial<typeof props>) =>
    result.rerender(<ZoomStage ref={ref} {...props} {...next} />)
  return { ref, onSwipe, onZoomChange, rerender }
}

const stage = () => screen.getByTestId('zoom-stage')
const photo = () => screen.getByTestId('viewer-photo')
const percent = () => Number(stage().dataset.zoomPercent)
const position = () => [
  Number(stage().dataset.zoomX),
  Number(stage().dataset.zoomY),
]
const zoomSources = () =>
  [...stage().querySelectorAll('img')]
    .map((image) => image.getAttribute('src') ?? '')
    .filter((src) => src.includes('zoom='))

type Init = { x: number; y: number; id?: number; type?: string }
function pointer(
  kind: 'pointerDown' | 'pointerMove' | 'pointerUp',
  { x, y, id = 1, type = 'touch' }: Init,
) {
  fireEvent[kind](stage(), {
    clientX: x,
    clientY: y,
    pointerId: id,
    pointerType: type,
    button: 0,
  })
}
function tap(x: number, y: number) {
  pointer('pointerDown', { x, y })
  pointer('pointerUp', { x, y })
}
function drag(dx: number, dy: number, type = 'touch') {
  pointer('pointerDown', { x: 400, y: 300, type })
  pointer('pointerMove', { x: 400 + dx, y: 300 + dy, type })
  pointer('pointerUp', { x: 400 + dx, y: 300 + dy, type })
}
function pinch(from: number, to: number) {
  pointer('pointerDown', { x: 400 - from, y: 300, id: 1 })
  pointer('pointerDown', { x: 400 + from, y: 300, id: 2 })
  pointer('pointerMove', { x: 400 - to, y: 300, id: 1 })
  pointer('pointerMove', { x: 400 + to, y: 300, id: 2 })
  pointer('pointerUp', { x: 400 - to, y: 300, id: 1 })
  pointer('pointerUp', { x: 400 + to, y: 300, id: 2 })
}
const settle = (step: () => void) =>
  act(async () => {
    step()
  })

describe('the zoom stage', () => {
  it('T-67-14 starts at fit and requests no zoom file', () => {
    const { onZoomChange } = open()
    expect(photo()).toHaveAttribute('src', '/api/images/a/file?sig=1')
    expect(percent()).toBe(20)
    expect(position()).toEqual([0, 0])
    expect(onZoomChange.mock.calls).toEqual([
      [{ percent: 20, atFit: true, canZoomIn: true, canZoomOut: false }],
    ])
    expect(zoomSources()).toEqual([])
  })

  it('T-67-14 a pinch zooms and requests the zoom file', () => {
    open()
    pinch(50, 100)
    expect(percent()).toBeGreaterThanOrEqual(39)
    expect(percent()).toBeLessThanOrEqual(41)
    expect(zoomSources()).toEqual(['/api/images/a/file?zoom=1'])
    expect(screen.getByTestId('zoom-progress')).toBeInTheDocument()
    pinch(200, 10)
    expect(percent()).toBe(20)
  })

  it('T-67-14 a double tap switches between fit and 100 %', () => {
    const { onSwipe } = open()
    tap(400, 300)
    tap(405, 300)
    expect(percent()).toBe(100)
    tap(400, 300)
    tap(400, 300)
    expect(percent()).toBe(20)
    expect(onSwipe).not.toHaveBeenCalled()
  })

  it('T-67-14 a double click zooms at that point', () => {
    open()
    fireEvent.doubleClick(stage(), { clientX: 800, clientY: 600 })
    expect(percent()).toBe(100)
    // The bottom right corner of the photo stays in the corner of the view.
    expect(position()).toEqual([800 - 4000, 600 - 3000])
  })

  it('T-67-14 a swipe at fit is reported, while zoomed it keeps the photo', () => {
    const { ref, onSwipe } = open()
    drag(-120, 10)
    drag(120, 10)
    drag(30, 0)
    drag(60, 90)
    drag(-120, 0, 'mouse')
    expect(onSwipe.mock.calls).toEqual([['next'], ['previous']])

    act(() => ref.current!.zoomIn())
    const [x, y] = position()
    drag(-100, 0)
    expect(onSwipe).toHaveBeenCalledTimes(2)
    expect(position()).toEqual([x! - 100, y])
  })

  it('T-67-14 the handle and the wheel zoom in steps and pan to the edges', () => {
    const { ref, onZoomChange } = open()
    act(() => ref.current!.zoomIn())
    expect(percent()).toBe(30)
    act(() => ref.current!.pan(9999, 9999))
    expect(position()).toEqual([0, 0])
    act(() => ref.current!.zoomOut())
    act(() => ref.current!.zoomOut())
    expect(percent()).toBe(20)
    for (let i = 0; i < 9; i++) act(() => ref.current!.zoomIn())
    expect(onZoomChange).toHaveBeenLastCalledWith({
      percent: 100,
      atFit: false,
      canZoomIn: false,
      canZoomOut: true,
    })
    act(() => ref.current!.reset())
    expect(percent()).toBe(20)
    const event = fireEvent.wheel(stage(), {
      deltaY: -100,
      clientX: 400,
      clientY: 300,
    })
    expect(event).toBe(false)
    expect(percent()).toBeGreaterThan(20)
  })

  it('T-67-14 a smaller view corrects the position, fit follows it', () => {
    const { ref } = open()
    view.width = 400
    view.height = 300
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(percent()).toBe(10)
    act(() => ref.current!.zoomIn())
    act(() => ref.current!.pan(9999, 0))
    view.width = 800
    view.height = 600
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(percent()).toBe(20)
    expect(position()).toEqual([0, 0])
  })

  it('T-67-14 the zoom file takes over at the same place once decoded', async () => {
    const { ref } = open()
    act(() => ref.current!.zoomIn())
    const before = [percent(), ...position()]
    expect(photo()).not.toHaveAttribute('data-zoom-file')
    await settle(() => decodes[0]!.done())
    expect(photo()).toHaveAttribute('data-zoom-file', 'true')
    expect(photo()).toHaveAttribute('src', '/api/images/a/file?zoom=1')
    expect(photo()).toHaveAttribute('alt', 'Crossing')
    expect([percent(), ...position()]).toEqual(before)
    expect(stage().querySelectorAll('img')).toHaveLength(1)
    expect(screen.queryByTestId('zoom-progress')).not.toBeInTheDocument()
    act(() => ref.current!.zoomIn())
    expect(decodes).toHaveLength(1)
  })

  it('T-67-14 an expired URL is renewed once, then Retry asks again', async () => {
    let signature = 1
    vi.mocked(getImage).mockImplementation(async () => {
      signature += 1
      return {
        zoom: { ...item.zoom!, url: `/images/a/file?zoom=${signature}` },
      } as Awaited<ReturnType<typeof getImage>>
    })
    const { ref } = open()
    act(() => ref.current!.zoomIn())
    await settle(() => decodes[0]!.fail())
    expect(getImage).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('zoom-detail-failed')).not.toBeInTheDocument()
    expect(zoomSources()).toEqual(['/api/images/a/file?zoom=2'])

    await settle(() => decodes[1]!.fail())
    expect(screen.getByTestId('zoom-detail-failed')).toHaveTextContent(
      'Full detail could not be loaded',
    )
    expect(zoomSources()).toEqual([])
    act(() => ref.current!.zoomIn())
    expect(percent()).toBe(45)
    expect(photo()).not.toHaveAttribute('data-zoom-file')
    expect(getImage).toHaveBeenCalledTimes(1)

    await settle(() => fireEvent.click(screen.getByTestId('zoom-retry')))
    expect(getImage).toHaveBeenCalledTimes(2)
    await settle(() => decodes[2]!.done())
    expect(photo()).toHaveAttribute('src', '/api/images/a/file?zoom=3')
  })

  it('T-67-14 with low data zooming requests nothing until Load full detail', async () => {
    const { ref } = open({ lowData: true })
    act(() => ref.current!.zoomIn())
    pinch(50, 100)
    expect(percent()).toBeGreaterThan(30)
    expect(zoomSources()).toEqual([])
    const button = screen.getByTestId('zoom-load-full')
    expect(button).toHaveTextContent('Load full detail (6.2 MB)')
    fireEvent.click(button)
    expect(zoomSources()).toEqual(['/api/images/a/file?zoom=1'])
    await settle(() => decodes[0]!.done())
    expect(photo()).toHaveAttribute('data-zoom-file', 'true')
    expect(screen.queryByTestId('zoom-load-full')).not.toBeInTheDocument()
  })

  it('T-67-14 another photo starts at fit', () => {
    const { ref, rerender } = open()
    act(() => ref.current!.zoomIn())
    rerender({ item: { ...item, id: 'b', url: '/images/b/file', zoom: null } })
    expect(percent()).toBe(40)
    expect(position()).toEqual([0, 0])
    act(() => ref.current!.zoomIn())
    expect(percent()).toBe(60)
    expect(zoomSources()).toEqual([])
  })
})
