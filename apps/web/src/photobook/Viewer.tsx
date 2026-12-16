import type { Photo } from '@tripboard/shared'
import { photoLimits } from '@tripboard/shared'
import { ChevronLeft, ChevronRight, ImageIcon } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type TouchEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Button, buttonVariants } from '../components/ui/button'
import { useConfirm } from '../components/ui/confirm'
import { Modal } from '../components/ui/modal'
import { imageSrc } from '../images/client'
import { formatSize } from '../images/format'
import type { AppLocale } from '../lib/locale'
import { cn } from '../lib/utils'
import { isPlaced } from './groups'
import { formatDateTime } from './time'
import { successorOf } from './viewer-successor'

/** The shortest horizontal way that counts as a swipe (R-56-13). */
const swipeDistance = 50

/** The full-screen photo viewer (R-56-13 to R-56-16). */
export function Viewer({
  photos,
  photoId,
  locale,
  canEdit,
  lowData,
  isShown,
  placeOf,
  labelOf,
  onMove,
  onLoad,
  onClose,
  onShowOnMap,
  onSaveCaption,
  onDelete,
}: {
  /** The whole book in the order of `orderBook`. Live changes replace it. */
  photos: Photo[]
  photoId: string
  locale: AppLocale
  canEdit: boolean
  lowData: boolean
  isShown: (id: string) => boolean
  /** The place line, or null for a photo that is not placed. */
  placeOf: (photo: Photo) => string | null
  labelOf: (photo: Photo) => string
  /** The viewer moved to another photo; the page answers with a new `photoId`. */
  onMove: (id: string) => void
  onLoad: (photo: Photo) => void
  onClose: () => void
  onShowOnMap: (photo: Photo) => void
  /** Both resolve to false after a failure; the page shows the message. */
  onSaveCaption: (photo: Photo, caption: string | null) => Promise<boolean>
  /** Called after the confirm dialog. On success the photo leaves `photos`. */
  onDelete: (photo: Photo) => Promise<boolean>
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

  const [edit, setEdit] = useState<{ id: string; draft: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  // A draft belongs to its photo: it ends when that photo is gone.
  const editing = edit !== null && edit.id === id

  const rootRef = useRef<HTMLDivElement>(null)
  const previousRef = useRef<HTMLButtonElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const returnToEdit = useRef(false)
  const shownId = useRef<string | null>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)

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

  useEffect(() => {
    if (editing) fieldRef.current?.focus()
  }, [editing])

  // R-56-13: a control that turns disabled or vanishes must not drop the focus
  // out of the dialog.
  useEffect(() => {
    const edited = editRef.current
    if (returnToEdit.current && !editing && edited && !edited.disabled) {
      returnToEdit.current = false
      edited.focus()
      return
    }
    const active = document.activeElement
    if (active && active !== document.body && !active.matches(':disabled')) {
      return
    }
    const other =
      active === previousRef.current
        ? nextRef.current
        : active === nextRef.current
          ? previousRef.current
          : fieldRef.current
    if (other && !other.disabled) other.focus()
    else rootRef.current?.focus()
  })

  const move = (target: Photo | undefined) => {
    if (target && !editing) onMove(target.id)
  }

  const onArrow = useRef<(event: KeyboardEvent) => void>(() => undefined)
  onArrow.current = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    // A dialog opened above this one (the confirm dialog) keeps the photo.
    const dialogs = document.querySelectorAll('[aria-modal="true"]')
    if (!dialogs[dialogs.length - 1]?.contains(rootRef.current)) return
    if (editing) return
    event.preventDefault()
    move(event.key === 'ArrowLeft' ? previous : following)
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onArrow.current(event)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // R-56-13: the neighbours are loaded ahead, except with low data.
  const previousUrl = previous?.url
  const followingUrl = following?.url
  useEffect(() => {
    if (lowData) return
    for (const url of [previousUrl, followingUrl]) {
      if (url) new Image().src = imageSrc(url)
    }
  }, [followingUrl, lowData, previousUrl])

  const label = photo ? (photo.caption ?? labelOf(photo)) : ''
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

  if (!photo) return null
  const shown = photo
  const place = placeOf(shown)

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

  function cancelEdit() {
    if (saving) return
    returnToEdit.current = true
    setEdit(null)
  }

  async function save() {
    if (!edit || saving) return
    setSaving(true)
    const caption = edit.draft.trim()
    const ok = await onSaveCaption(shown, caption === '' ? null : caption)
    setSaving(false)
    if (!ok) return
    returnToEdit.current = true
    setEdit(null)
  }

  async function remove() {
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

  const arrowLook = { variant: 'outline', size: 'icon' } as const
  const arrowPlace = 'absolute top-1/2 -translate-y-1/2 disabled:opacity-40'

  return (
    <Modal
      title={t('photobook.lightboxTitle')}
      closeLabel={t('ui.close')}
      size="full"
      layer="top"
      testId="photo-lightbox"
      onClose={onClose}
      onEscape={editing ? cancelEdit : onClose}
      headerExtra={
        <span
          data-testid="viewer-counter"
          className="ml-auto text-sm text-muted tabular-nums"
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
          className="relative min-h-0 min-w-0 flex-1 [touch-action:pan-y_pinch-zoom]"
          onTouchStart={onTouchStart}
          onTouchMove={(event) => {
            if (event.touches.length > 1) touch.current = null
          }}
          onTouchEnd={onTouchEnd}
          onTouchCancel={() => {
            touch.current = null
          }}
        >
          <div className="absolute inset-2 flex items-center justify-center">
            {isShown(shown.id) ? (
              // The size attributes keep a small photo from being enlarged.
              <img
                key={shown.id}
                data-testid="viewer-photo"
                src={imageSrc(shown.url)}
                alt={label}
                width={shown.width}
                height={shown.height}
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <div
                data-testid="photo-placeholder"
                role="group"
                aria-label={t('lowData.photoPlaceholder', {
                  size: formatSize(shown.bytes, i18n.language),
                })}
                className="flex flex-col items-center gap-2 rounded-card border border-border bg-border/40 p-6 text-sm"
              >
                <ImageIcon aria-hidden="true" className="size-6 text-muted" />
                <span className="text-muted">
                  {formatSize(shown.bytes, i18n.language)}
                </span>
                <Button variant="outline" onClick={() => onLoad(shown)}>
                  {t('lowData.loadPhoto')}
                </Button>
              </div>
            )}
          </div>
          <button
            ref={previousRef}
            type="button"
            className={cn(buttonVariants(arrowLook), arrowPlace, 'left-2')}
            data-testid="viewer-previous"
            aria-label={t('photobook.viewer.previous')}
            disabled={!previous || editing}
            onClick={() => move(previous)}
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
          <button
            ref={nextRef}
            type="button"
            className={cn(buttonVariants(arrowLook), arrowPlace, 'right-2')}
            data-testid="viewer-next"
            aria-label={t('photobook.viewer.next')}
            disabled={!following || editing}
            onClick={() => move(following)}
          >
            <ChevronRight aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div className="flex max-h-[40%] shrink-0 flex-col gap-3 overflow-y-auto border-t border-border p-4 lg:max-h-none lg:w-80 lg:border-t-0 lg:border-l">
          {editing ? (
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium" htmlFor="photo-caption">
                {t('photobook.caption')}
              </label>
              <textarea
                ref={fieldRef}
                id="photo-caption"
                data-testid="caption-input"
                value={edit.draft}
                readOnly={saving}
                maxLength={photoLimits.caption}
                rows={3}
                className="min-h-11 w-full rounded-[8px] border border-border bg-card px-3 py-2"
                onChange={(event) =>
                  setEdit({ id: shown.id, draft: event.target.value })
                }
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  data-testid="caption-save"
                  disabled={saving}
                  onClick={() => void save()}
                >
                  {t('photobook.viewer.save')}
                </Button>
                <Button
                  variant="outline"
                  data-testid="caption-cancel"
                  disabled={saving}
                  onClick={cancelEdit}
                >
                  {t('ui.cancel')}
                </Button>
              </div>
            </div>
          ) : shown.caption ? (
            <p
              className="m-0 text-base break-words whitespace-pre-line"
              data-testid="lightbox-caption"
            >
              {shown.caption}
            </p>
          ) : null}
          <dl className="m-0 grid gap-1 text-sm">
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-muted">{t('photobook.time')}</dt>
              <dd className="m-0" data-testid="lightbox-time">
                {shown.takenAt
                  ? formatDateTime(shown.takenAt, locale)
                  : t('photobook.noDate')}
              </dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-muted">{t('photobook.place')}</dt>
              <dd className="m-0" data-testid="lightbox-place">
                {place ?? t('photobook.notPlacedShort')}
              </dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-muted">{t('photobook.uploader')}</dt>
              <dd className="m-0" data-testid="lightbox-uploader">
                {shown.uploadedBy?.name ?? t('photobook.uploaderGone')}
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-2">
            {isPlaced(shown) ? (
              <Button
                variant="outline"
                data-testid="viewer-show-on-map"
                onClick={() => onShowOnMap(shown)}
              >
                {t('photobook.viewer.showOnMap')}
              </Button>
            ) : null}
            {canEdit ? (
              <>
                {editing ? null : (
                  <button
                    ref={editRef}
                    type="button"
                    className={buttonVariants({ variant: 'outline' })}
                    data-testid="caption-edit"
                    disabled={saving || deleting}
                    onClick={() =>
                      setEdit({ id: shown.id, draft: shown.caption ?? '' })
                    }
                  >
                    {shown.caption
                      ? t('photobook.viewer.editCaption')
                      : t('photobook.viewer.addCaption')}
                  </button>
                )}
                <Button
                  variant="danger"
                  data-testid="lightbox-delete"
                  className="disabled:opacity-40"
                  disabled={editing || saving || deleting}
                  onClick={() => void remove()}
                >
                  {t('photobook.delete')}
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </div>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </Modal>
  )
}
