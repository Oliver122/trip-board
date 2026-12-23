import type { Photo } from '@tripboard/shared'
import { LoaderCircle } from 'lucide-react'
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ForwardedRef,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../components/ui/button'
import { getImage, imageSrc } from '../images/client'
import { formatSize } from '../images/format'
import { cn } from '../lib/utils'
import {
  clampPan,
  clampScale,
  fitScale,
  isFit,
  maxScale,
  switchSource,
  zoomAround,
  zoomStep,
  type Point,
  type Size,
  type ZoomState,
} from './zoom'

export type ZoomItem = {
  id: string
  url: string
  width: number
  height: number
  bytes: number
  zoom: Photo['zoom']
}

export type ZoomInfo = {
  /** Shown level in % of the largest file's pixels. */
  percent: number
  atFit: boolean
  canZoomIn: boolean
  canZoomOut: boolean
}

export type ZoomStageHandle = {
  zoomIn(): void
  zoomOut(): void
  reset(): void
  /** Moves the photo by CSS px, like a drag; stops at the edges. */
  pan(dx: number, dy: number): void
}

type Props = {
  item: ZoomItem
  alt: string
  lowData: boolean
  /** Called on every change, and once with the fit state for each item. */
  onZoomChange?: (info: ZoomInfo) => void
  /** A horizontal swipe at fit. */
  onSwipe?: (direction: 'previous' | 'next') => void
  /** Any pointer movement, tap or wheel inside the stage. */
  onActivity?: () => void
  className?: string
}

/** The shortest horizontal way that counts as a swipe (R-56-13). */
const swipeDistance = 50
/** A pointer that moved further than this did not tap. */
const tapSlop = 10
const doubleTapTime = 300
const doubleTapDistance = 30

/**
 * The photo area of the viewer: fitted, zoomed and moved by pointer, wheel and
 * the handle (R-67-14 to R-67-17). Keys belong to the viewer.
 */
export const ZoomStage = forwardRef<ZoomStageHandle, Props>(
  function ZoomStage(props, ref) {
    // Another photo starts at fit with nothing loaded.
    return <Stage key={props.item.id} {...props} handle={ref} />
  },
)

type Detail = {
  status: 'idle' | 'loading' | 'ready' | 'failed'
  /** Null while a fresh signed URL is asked for. */
  url: string | null
  attempt: number
}

type Gesture = {
  pointers: Map<number, Point>
  start: Point
  moved: boolean
  multiple: boolean
  startedAtFit: boolean
}

function Stage({
  item,
  alt,
  lowData,
  onZoomChange,
  onSwipe,
  onActivity,
  className,
  handle,
}: Props & { handle: ForwardedRef<ZoomStageHandle> }) {
  const { t, i18n } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<Size | null>(null)
  /** Null is fit, which follows the size of the view. */
  const [zoomed, setZoomed] = useState<ZoomState | null>(null)
  const zoomedRef = useRef<ZoomState | null>(null)
  const viewRef = useRef<Size>({ width: 0, height: 0 })

  const small: Size = { width: item.width, height: item.height }
  const full: Size = item.zoom
    ? { width: item.zoom.width, height: item.zoom.height }
    : small

  /** Fit and maximum in pixels of the largest file. */
  function limits(size: Size) {
    const fit = (fitScale(small, size) * small.width) / full.width
    return { fit, max: maxScale(fit) }
  }

  const [detail, setDetail] = useState<Detail>({
    status: 'idle',
    url: null,
    attempt: 0,
  })
  const detailRef = useRef(detail)
  const renewed = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  function changeDetail(status: Detail['status'], url: string | null) {
    const next = { status, url, attempt: detailRef.current.attempt + 1 }
    detailRef.current = next
    setDetail(next)
  }

  function load() {
    if (item.zoom && detailRef.current.status === 'idle') {
      changeDetail('loading', item.zoom.url)
    }
  }

  /** Asks for a newly signed URL and loads that. */
  async function renew() {
    renewed.current = true
    changeDetail('loading', null)
    let url: string | null = null
    try {
      url = (await getImage(item.id)).zoom?.url ?? null
    } catch {
      // Shown as a failed load.
    }
    if (!alive.current) return
    changeDetail(url ? 'loading' : 'failed', url)
  }

  /** Stores a new zoom; null or a fitted scale is fit. */
  function commit(next: ZoomState | null) {
    const size = viewRef.current
    let settled: ZoomState | null = null
    if (next) {
      const { fit, max } = limits(size)
      const scale = clampScale(next.scale, fit, max)
      if (!isFit(scale, fit)) {
        settled = clampPan({ ...next, scale }, full, size)
      }
    }
    zoomedRef.current = settled
    setZoomed(settled)
  }

  function current(): ZoomState {
    return (
      zoomedRef.current ?? { scale: limits(viewRef.current).fit, x: 0, y: 0 }
    )
  }

  /** Zooms by a factor around a point of the view, the centre by default. */
  function zoomBy(factor: number, point?: Point, shift?: Point) {
    const size = viewRef.current
    const state = current()
    const { fit, max } = limits(size)
    const scale = clampScale(state.scale * factor, fit, max)
    const next = zoomAround(
      state,
      scale / state.scale,
      point ?? { x: size.width / 2, y: size.height / 2 },
      size,
    )
    commit({
      scale,
      x: next.x + (shift?.x ?? 0),
      y: next.y + (shift?.y ?? 0),
    })
    // R-67-16: requested at the first zoom; with low data only on demand.
    if (zoomedRef.current && !lowData) load()
  }

  function pan(dx: number, dy: number) {
    const state = zoomedRef.current
    if (state) commit({ ...state, x: state.x + dx, y: state.y + dy })
  }

  /** Double click and double tap: fit and the maximum, at that point. */
  function toggle(point: Point) {
    if (zoomedRef.current) commit(null)
    else zoomBy(limits(viewRef.current).max / current().scale, point)
  }

  useImperativeHandle(handle, () => ({
    zoomIn: () => zoomBy(zoomStep),
    zoomOut: () => zoomBy(1 / zoomStep),
    reset: () => commit(null),
    pan,
  }))

  const measure = useRef<() => void>(() => undefined)
  measure.current = () => {
    const root = rootRef.current
    if (!root) return
    const size = { width: root.clientWidth, height: root.clientHeight }
    viewRef.current = size
    setView(size)
    commit(zoomedRef.current)
  }
  useLayoutEffect(() => {
    measure.current()
    const onResize = () => measure.current()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', onResize)
      return () => window.removeEventListener('resize', onResize)
    }
    const observer = new ResizeObserver(onResize)
    if (rootRef.current) observer.observe(rootRef.current)
    return () => observer.disconnect()
  }, [])

  const local = (event: { clientX: number; clientY: number }): Point => {
    const rect = rootRef.current?.getBoundingClientRect()
    return {
      x: event.clientX - (rect?.left ?? 0),
      y: event.clientY - (rect?.top ?? 0),
    }
  }

  // React's wheel listener is passive, so it cannot stop the page scrolling.
  const onWheel = useRef<(event: WheelEvent) => void>(() => undefined)
  onWheel.current = (event) => {
    event.preventDefault()
    onActivity?.()
    const unit =
      event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? viewRef.current.height
          : 1
    const delta = Math.max(-200, Math.min(200, event.deltaY * unit))
    // A trackpad pinch arrives as small steps with Control held.
    const speed = event.ctrlKey ? 0.01 : 0.002
    if (delta !== 0) zoomBy(Math.exp(-delta * speed), local(event))
  }
  useEffect(() => {
    const root = rootRef.current
    const listener = (event: WheelEvent) => onWheel.current(event)
    root?.addEventListener('wheel', listener, { passive: false })
    return () => root?.removeEventListener('wheel', listener)
  }, [])

  const gesture = useRef<Gesture | null>(null)
  const lastTap = useRef<(Point & { time: number }) | null>(null)
  const pointerType = useRef('mouse')
  const onControl = (event: { target: EventTarget }) =>
    event.target instanceof Element && event.target.closest('button') !== null

  function onPointerDown(event: PointerEvent) {
    onActivity?.()
    pointerType.current = event.pointerType
    if (onControl(event) || event.button > 0) return
    const point = local(event)
    const active = gesture.current
    if (active) {
      if (active.pointers.size >= 2) return
      active.pointers.set(event.pointerId, point)
      active.multiple = true
      lastTap.current = null
    } else {
      gesture.current = {
        pointers: new Map([[event.pointerId, point]]),
        start: point,
        moved: false,
        multiple: false,
        startedAtFit: zoomedRef.current === null,
      }
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function onPointerMove(event: PointerEvent) {
    onActivity?.()
    const active = gesture.current
    const from = active?.pointers.get(event.pointerId)
    if (!active || !from) return
    const to = local(event)
    const other = [...active.pointers].find(([id]) => id !== event.pointerId)
    active.pointers.set(event.pointerId, to)
    if (Math.hypot(to.x - active.start.x, to.y - active.start.y) > tapSlop) {
      active.moved = true
    }
    if (!other) {
      pan(to.x - from.x, to.y - from.y)
      return
    }
    const fixed = other[1]
    const before = Math.hypot(from.x - fixed.x, from.y - fixed.y)
    const after = Math.hypot(to.x - fixed.x, to.y - fixed.y)
    const middle = { x: (from.x + fixed.x) / 2, y: (from.y + fixed.y) / 2 }
    const shift = { x: (to.x - from.x) / 2, y: (to.y - from.y) / 2 }
    zoomBy(before > 0 && after > 0 ? after / before : 1, middle, shift)
  }

  function onPointerEnd(event: PointerEvent, cancelled: boolean) {
    const active = gesture.current
    if (!active?.pointers.delete(event.pointerId)) return
    if (active.pointers.size > 0) return
    gesture.current = null
    if (cancelled || active.multiple || event.pointerType === 'mouse') return
    const end = local(event)
    const dx = end.x - active.start.x
    const dy = end.y - active.start.y
    if (!active.moved && Math.hypot(dx, dy) <= tapSlop) {
      const tap = lastTap.current
      const time = Date.now()
      if (
        tap &&
        time - tap.time < doubleTapTime &&
        Math.hypot(end.x - tap.x, end.y - tap.y) < doubleTapDistance
      ) {
        lastTap.current = null
        toggle(end)
      } else {
        lastTap.current = { ...end, time }
      }
      return
    }
    lastTap.current = null
    // A zoomed page is being panned, not swiped.
    if (!active.startedAtFit || zoomedRef.current) return
    if ((window.visualViewport?.scale ?? 1) > 1) return
    if (Math.abs(dx) < swipeDistance || Math.abs(dx) <= Math.abs(dy)) return
    onSwipe?.(dx < 0 ? 'next' : 'previous')
  }

  function onDoubleClick(event: MouseEvent) {
    // Some browsers add a dblclick to a double tap, which is handled already.
    if (pointerType.current === 'touch' || pointerType.current === 'pen') return
    if (!onControl(event)) toggle(local(event))
  }

  const size = view ?? { width: 0, height: 0 }
  const { fit, max } = limits(size)
  const state = zoomed ?? { scale: fit, x: 0, y: 0 }
  const percent = Math.round(state.scale * 100)
  const atFit = zoomed === null
  const canZoomIn = state.scale < max * 0.9999

  const report = useRef(onZoomChange)
  report.current = onZoomChange
  const measured = view !== null
  useEffect(() => {
    if (!measured) return
    report.current?.({ percent, atFit, canZoomIn, canZoomOut: !atFit })
  }, [measured, percent, atFit, canZoomIn])

  const ready = detail.status === 'ready'
  const source = ready ? full : small
  const shown = switchSource(state, full, source)
  const x = size.width / 2 + shown.x - (source.width * shown.scale) / 2
  const y = size.height / 2 + shown.y - (source.height * shown.scale) / 2

  /** The place of a file of the photo on the stage. */
  const imageStyle = (file: Size) => {
    const placed = switchSource(state, full, file)
    const left = size.width / 2 + placed.x - (file.width * placed.scale) / 2
    const top = size.height / 2 + placed.y - (file.height * placed.scale) / 2
    return {
      width: file.width,
      height: file.height,
      maxWidth: 'none',
      transformOrigin: '0 0',
      transform: `translate(${left}px, ${top}px) scale(${placed.scale})`,
    }
  }

  /** R-67-16: the zoom file takes over only once it is decoded. */
  function decode(image: HTMLImageElement | null) {
    if (!image || image.dataset.decoding) return
    image.dataset.decoding = 'true'
    const { attempt, url } = detailRef.current
    const stale = () => !alive.current || detailRef.current.attempt !== attempt
    const done = () => {
      if (!stale()) changeDetail('ready', url)
    }
    image.decode().then(done, () => {
      // A very large photo can refuse to decode ahead although it has loaded.
      if (image.complete && image.naturalWidth > 0) done()
      else if (stale()) return
      else if (renewed.current) changeDetail('failed', null)
      else void renew()
    })
  }

  // The attempt changes when the file is ready, the element must not.
  const elementKey = useRef(0)
  if (detail.status === 'loading') elementKey.current = detail.attempt

  return (
    <div
      ref={rootRef}
      data-testid="zoom-stage"
      data-zoom-percent={percent}
      data-zoom-x={x}
      data-zoom-y={y}
      className={cn(
        'relative size-full touch-none overflow-hidden select-none',
        !atFit && 'cursor-grab active:cursor-grabbing',
        className,
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => onPointerEnd(event, false)}
      onPointerCancel={(event) => onPointerEnd(event, true)}
      onDoubleClick={onDoubleClick}
    >
      {ready ? null : (
        <img
          key="small"
          data-testid="viewer-photo"
          src={imageSrc(item.url)}
          alt={alt}
          width={item.width}
          height={item.height}
          draggable={false}
          className="absolute top-0 left-0"
          style={imageStyle(small)}
        />
      )}
      {detail.url ? (
        <img
          key={`full-${elementKey.current}`}
          ref={detail.status === 'loading' ? decode : undefined}
          data-testid={ready ? 'viewer-photo' : undefined}
          data-zoom-file={ready ? 'true' : undefined}
          src={imageSrc(detail.url)}
          alt={ready ? alt : ''}
          aria-hidden={ready ? undefined : true}
          width={full.width}
          height={full.height}
          draggable={false}
          className={cn('absolute top-0 left-0', !ready && 'invisible')}
          style={imageStyle(full)}
        />
      ) : null}
      <div className="pointer-events-none absolute inset-x-2 top-2 flex justify-center">
        {detail.status === 'loading' ? (
          <p
            role="status"
            data-testid="zoom-progress"
            className="m-0 flex items-center gap-2 rounded-card border border-border bg-card px-3 py-1 text-sm"
          >
            <LoaderCircle
              aria-hidden="true"
              className="size-4 motion-safe:animate-spin"
            />
            {t('zoom.loadingDetail')}
          </p>
        ) : detail.status === 'failed' ? (
          <div
            role="status"
            data-testid="zoom-detail-failed"
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-card border border-border bg-card px-3 py-2 text-sm"
          >
            <span>{t('zoom.detailFailed')}</span>
            <Button
              variant="outline"
              data-testid="zoom-retry"
              onClick={() => void renew()}
            >
              {t('zoom.retry')}
            </Button>
          </div>
        ) : detail.status === 'idle' && lowData && item.zoom ? (
          <Button
            variant="outline"
            data-testid="zoom-load-full"
            className="pointer-events-auto bg-card"
            onClick={load}
          >
            {t('zoom.loadFullDetail', {
              size: formatSize(item.zoom.bytes, i18n.language),
            })}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
