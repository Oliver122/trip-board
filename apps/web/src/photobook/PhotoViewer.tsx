import type { Photo } from '@tripboard/shared'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ImageIcon,
  Maximize,
  Minimize,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  type TouchEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Button, buttonVariants } from '../components/ui/button'
import { useConfirm } from '../components/ui/confirm'
import { Modal } from '../components/ui/modal'
import { imageSrc, originalHref } from '../images/client'
import { formatSize } from '../images/format'
import { cn } from '../lib/utils'
import { successorOf } from './viewer-successor'
import { ZoomStage, type ZoomInfo, type ZoomStageHandle } from './ZoomStage'

/** The shortest horizontal way that counts as a swipe (R-56-13). */
const swipeDistance = 50
/** R-67-13: the controls over the full picture fade after this time. */
const fadeAfter = 3000
/** How far one press of an arrow key moves a zoomed photo, in CSS pixels. */
const panStep = 80
/** Shown instead of a level while there is no loaded photo. */
const noLevel = '–'

type ViewerPhoto = Pick<
  Photo,
  'id' | 'url' | 'width' | 'height' | 'bytes' | 'zoom' | 'original'
>

// The header belongs to `Modal`. In full picture only its close button stays,
// over the photo (R-67-13).
const fullHeader = [
  '[&_[role=dialog]>div:first-child]:fixed',
  '[&_[role=dialog]>div:first-child]:top-2',
  '[&_[role=dialog]>div:first-child]:right-2',
  '[&_[role=dialog]>div:first-child]:z-20',
  '[&_[role=dialog]>div:first-child]:border-0',
  '[&_[role=dialog]>div:first-child]:p-0',
  '[&_[role=dialog]>div:first-child>h2]:hidden',
  '[&_[role=dialog]>div:first-child>button]:bg-card',
  '[&_[role=dialog]>div:first-child>button]:transition-opacity',
].join(' ')
const fadedHeader = '[&_[role=dialog]>div:first-child>button]:opacity-0'

/** The one full-screen photo viewer of the photobook and the gallery (R-67-12). */
export function PhotoViewer<T extends ViewerPhoto>({
  photos,
  photoId,
  lowData,
  isShown,
  labelOf,
  onMove,
  onLoad,
  onClose,
  onDelete,
  editingId = null,
  onCancelEdit,
  fieldRef,
  details,
  actions,
  busy = false,
}: {
  /** In viewing order. Live changes replace it. */
  photos: readonly T[]
  photoId: string
  lowData: boolean
  isShown: (id: string) => boolean
  /** The photo's name: its alternative text and the announcement. */
  labelOf: (photo: T) => string
  /** The viewer moved to another photo; the parent answers with a new `photoId`. */
  onMove: (id: string) => void
  onLoad: (photo: T) => void
  onClose: () => void
  /**
   * Shows *Delete photo*. Called after the confirm dialog; on success the photo
   * leaves `photos`.
   */
  onDelete?: (photo: T) => Promise<boolean>
  /** The photo whose text is being edited: it stays, and keys type text. */
  editingId?: string | null
  onCancelEdit?: () => void
  /** The focus goes here when the focused control vanishes while editing. */
  fieldRef?: RefObject<HTMLElement | null>
  details?: (photo: T) => ReactNode
  /** Buttons before *Delete photo*. */
  actions?: (photo: T) => ReactNode
  /** A write of the parent runs: deleting waits. */
  busy?: boolean
}) {
  const { t, i18n } = useTranslation()
  const confirm = useConfirm()

  // R-56-16: the order from the last render that still had the open photo.
  const orderRef = useRef<string[]>([])
  const found = photos.find((item) => item.id === photoId)
  let photo = found
  if (!photo) {
    // Show the successor in this render already, so nothing flashes.
    const next = successorOf(
      orderRef.current,
      photoId,
      new Set(photos.map((item) => item.id)),
    )
    photo = photos.find((item) => item.id === next)
  }
  const id = photo?.id ?? null
  const index = photos.findIndex((item) => item.id === id)
  const previous = index > 0 ? photos[index - 1] : undefined
  const following = index >= 0 ? photos[index + 1] : undefined
  const editing = editingId !== null && editingId === id
  const loaded = id !== null && isShown(id)

  const [deleting, setDeleting] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [zoom, setZoom] = useState<{ id: string; info: ZoomInfo } | null>(null)
  const [zoomSaid, setZoomSaid] = useState('')
  const info = loaded && zoom?.id === id ? zoom.info : null
  const zoomed = info !== null && !info.atFit
  const [fullWanted, setFull] = useState(false)
  const full = fullWanted && !editing
  const [faded, setFaded] = useState(false)
  const hidden = full && faded

  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<ZoomStageHandle>(null)
  const previousRef = useRef<HTMLButtonElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const zoomInRef = useRef<HTMLButtonElement>(null)
  const zoomOutRef = useRef<HTMLButtonElement>(null)
  const shownId = useRef<string | null>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const wake = useRef<() => void>(() => undefined)
  const lastLevel = useRef<{ id: string; percent: number } | null>(null)

  useLayoutEffect(() => {
    if (found) orderRef.current = photos.map((item) => item.id)
  }, [found, photos])

  useLayoutEffect(() => {
    shownId.current = id
    return () => {
      shownId.current = null
    }
  }, [id])

  useEffect(() => {
    if (found) return
    if (id) onMove(id)
    else onClose()
  }, [found === undefined, id])

  // R-56-13: a control that turns disabled or vanishes must not drop the focus
  // out of the dialog.
  useEffect(() => {
    const active = document.activeElement
    if (active && active !== document.body && !active.matches(':disabled')) {
      return
    }
    const other =
      active === previousRef.current
        ? nextRef.current
        : active === nextRef.current
          ? previousRef.current
          : active === zoomInRef.current
            ? zoomOutRef.current
            : active === zoomOutRef.current
              ? zoomInRef.current
              : (fieldRef?.current as HTMLButtonElement | null | undefined)
    if (other && !other.disabled) other.focus()
    else rootRef.current?.focus()
  })

  // R-67-13: the controls fade after 3 s without input, never while focused.
  useEffect(() => {
    setFaded(false)
    if (!full) return
    let timer = 0
    const arm = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const active = document.activeElement
        const dialog = rootRef.current?.closest('[role="dialog"]')
        const onControl =
          active instanceof HTMLElement &&
          active !== rootRef.current &&
          dialog?.contains(active)
        if (onControl) arm()
        else setFaded(true)
      }, fadeAfter)
    }
    const show = () => {
      setFaded(false)
      arm()
    }
    wake.current = show
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']
    for (const name of events) document.addEventListener(name, show, true)
    arm()
    return () => {
      wake.current = () => undefined
      window.clearTimeout(timer)
      for (const name of events) document.removeEventListener(name, show, true)
    }
  }, [full])

  const move = (target: T | undefined) => {
    if (target && !editing) onMove(target.id)
  }

  function toggleFull() {
    if (editing) return
    setFull((value) => !value)
  }

  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => undefined)
  onKeyRef.current = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    // A dialog opened above this one (the confirm dialog) keeps the photo.
    const dialogs = document.querySelectorAll('[aria-modal="true"]')
    if (!dialogs[dialogs.length - 1]?.contains(rootRef.current)) return
    if (editing) return
    // The handle moves the photo like a drag: looking left moves it right.
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [panStep, 0],
      ArrowRight: [-panStep, 0],
      ArrowUp: [0, panStep],
      ArrowDown: [0, -panStep],
    }
    const arrow = arrows[event.key]
    if (arrow) {
      if (event.shiftKey) return
      if (zoomed) {
        event.preventDefault()
        stageRef.current?.pan(...arrow)
      } else if (arrow[0] !== 0) {
        event.preventDefault()
        move(arrow[0] > 0 ? previous : following)
      }
      return
    }
    if (event.key === 'f' || event.key === 'F') {
      event.preventDefault()
      if (event.repeat) return
      // The focus leaves a control, or the controls would never fade.
      if (!full) rootRef.current?.focus()
      toggleFull()
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      stageRef.current?.zoomIn()
    } else if (event.key === '-') {
      event.preventDefault()
      stageRef.current?.zoomOut()
    } else if (event.key === '0') {
      event.preventDefault()
      stageRef.current?.reset()
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onKeyRef.current(event)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // R-56-13: the neighbours are loaded ahead, except with low data. Never the
  // zoom file (R-67-16).
  const previousUrl = previous?.url
  const followingUrl = following?.url
  useEffect(() => {
    if (lowData) return
    for (const url of [previousUrl, followingUrl]) {
      if (url) new Image().src = imageSrc(url)
    }
  }, [followingUrl, lowData, previousUrl])

  const label = photo ? labelOf(photo) : ''
  // Set after mounting: a live region is only read out when its text changes.
  useEffect(() => {
    if (index < 0) return
    setAnnouncement(
      t('photobook.viewer.announce', {
        position: index + 1,
        total: photos.length,
        label,
      }),
    )
  }, [index, label, photos.length, t])

  // R-67-14: a changed level is announced; a newly shown photo at fit is not.
  useEffect(() => {
    if (!zoom) return
    const last = lastLevel.current
    lastLevel.current = { id: zoom.id, percent: zoom.info.percent }
    if (!last || last.id !== zoom.id) setZoomSaid('')
    else if (last.percent !== zoom.info.percent) {
      setZoomSaid(t('zoom.announce', { level: zoom.info.percent }))
    }
  }, [t, zoom])

  if (!photo) return null
  const shown = photo

  function zoomChanged(next: ZoomInfo) {
    setZoom((current) =>
      current &&
      current.id === shown.id &&
      current.info.percent === next.percent &&
      current.info.atFit === next.atFit &&
      current.info.canZoomIn === next.canZoomIn &&
      current.info.canZoomOut === next.canZoomOut
        ? current
        : { id: shown.id, info: next },
    )
  }

  // The stage swipes a loaded photo; these handle the placeholder.
  function onTouchStart(event: TouchEvent) {
    const point = event.touches[0]
    touch.current =
      event.touches.length === 1 && point
        ? { x: point.clientX, y: point.clientY }
        : null
  }

  function onTouchEnd(event: TouchEvent) {
    const start = touch.current
    const end = event.changedTouches[0]
    touch.current = null
    // A zoomed page is being panned, not swiped.
    if (!start || !end || (window.visualViewport?.scale ?? 1) > 1) return
    const dx = end.clientX - start.x
    const dy = end.clientY - start.y
    if (Math.abs(dx) < swipeDistance || Math.abs(dx) <= Math.abs(dy)) return
    move(dx < 0 ? following : previous)
  }

  async function remove() {
    if (!onDelete) return
    const accepted = await confirm({
      title: t('photobook.deleteTitle'),
      message: t('photobook.deleteMessage'),
      confirmLabel: t('photobook.delete'),
      danger: true,
    })
    // The photo may have been deleted by someone else while the dialog was open.
    if (!accepted || shownId.current !== shown.id) return
    setDeleting(true)
    await onDelete(shown)
    setDeleting(false)
  }

  /** In full picture a mouse click leaves no focus behind, so fading goes on. */
  function release(event: MouseEvent, always = false) {
    if ((full || always) && event.detail > 0) rootRef.current?.focus()
  }

  const fade = cn(
    'transition-opacity',
    // A disabled control has its own opacity, which must fade too.
    hidden && 'pointer-events-none opacity-0 disabled:opacity-0',
  )
  const look = { variant: 'outline', size: 'icon' } as const
  const control = 'bg-card disabled:opacity-40'
  const arrowPlace = cn('absolute top-1/2 z-10 -translate-y-1/2', fade)
  const fullLabel = t(
    full ? 'photoViewer.exitFullPicture' : 'photoViewer.fullPicture',
  )

  return (
    <div className={cn('contents', full && fullHeader, hidden && fadedHeader)}>
      <Modal
        title={t('photoViewer.title')}
        closeLabel={t('ui.close')}
        size="full"
        layer="top"
        testId="photo-lightbox"
        onClose={onClose}
        onEscape={
          editing ? onCancelEdit : full ? () => setFull(false) : onClose
        }
        headerExtra={
          <span
            data-testid="viewer-counter"
            className={cn(
              'ml-auto text-sm text-muted tabular-nums',
              full && 'hidden',
            )}
          >
            {t('photobook.viewer.counter', {
              position: index + 1,
              total: photos.length,
            })}
          </span>
        }
      >
        <div
          ref={rootRef}
          tabIndex={-1}
          className="flex h-full min-h-0 flex-col outline-none lg:flex-row"
        >
          <div
            data-testid="viewer-photo-area"
            data-full={full}
            className={cn(
              'flex min-h-0 min-w-0 flex-col',
              full
                ? 'fixed top-0 right-0 bottom-0 left-0 z-10 bg-[#000]'
                : 'relative flex-1',
            )}
          >
            <div className="relative min-h-0 flex-1">
              <div
                className={cn(
                  'absolute flex items-center justify-center',
                  full ? 'inset-0' : 'inset-2',
                )}
              >
                {loaded ? (
                  <ZoomStage
                    key={shown.id}
                    ref={stageRef}
                    item={{
                      id: shown.id,
                      url: shown.url,
                      width: shown.width,
                      height: shown.height,
                      bytes: shown.bytes,
                      zoom: shown.zoom,
                    }}
                    alt={label}
                    lowData={lowData}
                    onZoomChange={zoomChanged}
                    onSwipe={(direction) =>
                      move(direction === 'previous' ? previous : following)
                    }
                    onActivity={() => wake.current()}
                    className="h-full w-full"
                  />
                ) : (
                  <div
                    className="flex h-full w-full items-center justify-center [touch-action:pan-y_pinch-zoom]"
                    onTouchStart={onTouchStart}
                    onTouchMove={(event) => {
                      if (event.touches.length > 1) touch.current = null
                    }}
                    onTouchEnd={onTouchEnd}
                    onTouchCancel={() => {
                      touch.current = null
                    }}
                  >
                    <div
                      data-testid="photo-placeholder"
                      role="group"
                      aria-label={t('lowData.photoPlaceholder', {
                        size: formatSize(shown.bytes, i18n.language),
                      })}
                      className="flex flex-col items-center gap-2 rounded-card border border-border bg-card p-6 text-sm"
                    >
                      <ImageIcon
                        aria-hidden="true"
                        className="size-6 text-muted"
                      />
                      <span className="text-muted">
                        {formatSize(shown.bytes, i18n.language)}
                      </span>
                      <Button variant="outline" onClick={() => onLoad(shown)}>
                        {t('lowData.loadPhoto')}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
              <button
                ref={previousRef}
                type="button"
                className={cn(
                  buttonVariants(look),
                  control,
                  arrowPlace,
                  'left-2',
                )}
                data-testid="viewer-previous"
                aria-label={t('photobook.viewer.previous')}
                disabled={!previous || editing}
                onClick={(event) => {
                  release(event)
                  move(previous)
                }}
              >
                <ChevronLeft aria-hidden="true" className="size-5" />
              </button>
              <button
                ref={nextRef}
                type="button"
                className={cn(
                  buttonVariants(look),
                  control,
                  arrowPlace,
                  'right-2',
                )}
                data-testid="viewer-next"
                aria-label={t('photobook.viewer.next')}
                disabled={!following || editing}
                onClick={(event) => {
                  release(event)
                  move(following)
                }}
              >
                <ChevronRight aria-hidden="true" className="size-5" />
              </button>
            </div>
            <div
              data-testid="viewer-toolbar"
              className={cn(
                'flex items-center justify-center gap-2 p-2',
                full && 'pointer-events-none absolute inset-x-0 bottom-0 z-10',
              )}
            >
              <div
                className={cn(
                  'flex items-center gap-2',
                  full && 'pointer-events-auto rounded-card bg-card p-1',
                  fade,
                )}
              >
                <button
                  ref={zoomOutRef}
                  type="button"
                  className={cn(buttonVariants(look), control)}
                  data-testid="viewer-zoom-out"
                  aria-label={t('zoom.zoomOut')}
                  disabled={!info?.canZoomOut}
                  onClick={(event) => {
                    release(event)
                    stageRef.current?.zoomOut()
                  }}
                >
                  <ZoomOut aria-hidden="true" className="size-5" />
                </button>
                <span
                  data-testid="viewer-zoom-level"
                  className="min-w-16 text-center text-sm tabular-nums"
                >
                  {info ? t('zoom.level', { level: info.percent }) : noLevel}
                </span>
                <button
                  ref={zoomInRef}
                  type="button"
                  className={cn(buttonVariants(look), control)}
                  data-testid="viewer-zoom-in"
                  aria-label={t('zoom.zoomIn')}
                  disabled={!info?.canZoomIn}
                  onClick={(event) => {
                    release(event)
                    stageRef.current?.zoomIn()
                  }}
                >
                  <ZoomIn aria-hidden="true" className="size-5" />
                </button>
                <button
                  type="button"
                  className={cn(buttonVariants(look), control)}
                  data-testid="viewer-full-picture"
                  aria-label={fullLabel}
                  title={fullLabel}
                  aria-pressed={full}
                  disabled={editing}
                  onClick={(event) => {
                    release(event, true)
                    toggleFull()
                  }}
                >
                  {full ? (
                    <Minimize aria-hidden="true" className="size-5" />
                  ) : (
                    <Maximize aria-hidden="true" className="size-5" />
                  )}
                </button>
              </div>
            </div>
          </div>
          {full ? null : (
            <div className="flex max-h-[40%] shrink-0 flex-col gap-3 overflow-y-auto border-t border-border p-4 lg:max-h-none lg:w-80 lg:border-t-0 lg:border-l">
              {details?.(shown)}
              <div className="flex flex-wrap gap-2">
                {shown.original ? (
                  <a
                    href={originalHref(shown.id)}
                    download
                    className={buttonVariants({ variant: 'outline' })}
                    data-testid="viewer-download-original"
                  >
                    <Download aria-hidden="true" className="size-4" />
                    {t('photoViewer.downloadOriginal', {
                      size: formatSize(shown.original.bytes, i18n.language),
                    })}
                  </a>
                ) : null}
                {actions?.(shown)}
                {onDelete ? (
                  <Button
                    variant="danger"
                    data-testid="lightbox-delete"
                    className="disabled:opacity-40"
                    disabled={editing || busy || deleting}
                    onClick={() => void remove()}
                  >
                    {t('photobook.delete')}
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        </div>
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
        <p
          aria-live="polite"
          className="sr-only"
          data-testid="viewer-zoom-said"
        >
          {zoomSaid}
        </p>
      </Modal>
    </div>
  )
}
