import type { Photo } from '@tripboard/shared'
import { photoLimits } from '@tripboard/shared'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, buttonVariants } from '../components/ui/button'
import type { AppLocale } from '../lib/locale'
import { isPlaced } from './groups'
import { PhotoViewer } from './PhotoViewer'
import { formatDateTime } from './time'

/** The photobook's viewer: the shared one with details and caption editing. */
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
  /** The whole book, or one stack, in the order of `orderBook`. Live changes replace it. */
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
  const { t } = useTranslation()
  const [edit, setEdit] = useState<{ id: string; draft: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const editRef = useRef<HTMLButtonElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const returnToEdit = useRef(false)
  // A draft belongs to its photo: it ends when that photo is gone.
  const editingId =
    edit && photos.some((item) => item.id === edit.id) ? edit.id : null

  useEffect(() => {
    if (editingId) fieldRef.current?.focus()
  }, [editingId])

  useEffect(() => {
    const button = editRef.current
    if (returnToEdit.current && !editingId && button && !button.disabled) {
      returnToEdit.current = false
      button.focus()
    }
  })

  function cancelEdit() {
    if (saving) return
    returnToEdit.current = true
    setEdit(null)
  }

  async function save(photo: Photo) {
    if (!edit || saving) return
    setSaving(true)
    const caption = edit.draft.trim()
    const ok = await onSaveCaption(photo, caption === '' ? null : caption)
    setSaving(false)
    if (!ok) return
    returnToEdit.current = true
    setEdit(null)
  }

  function details(photo: Photo) {
    return (
      <>
        {edit && edit.id === photo.id ? (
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
                setEdit({ id: photo.id, draft: event.target.value })
              }
            />
            <div className="flex flex-wrap gap-2">
              <Button
                data-testid="caption-save"
                disabled={saving}
                onClick={() => void save(photo)}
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
        ) : photo.caption ? (
          <p
            className="m-0 text-base break-words whitespace-pre-line"
            data-testid="lightbox-caption"
          >
            {photo.caption}
          </p>
        ) : null}
        <dl className="m-0 grid gap-1 text-sm">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted">{t('photobook.time')}</dt>
            <dd className="m-0" data-testid="lightbox-time">
              {photo.takenAt
                ? formatDateTime(photo.takenAt, locale)
                : t('photobook.noDate')}
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted">{t('photobook.place')}</dt>
            <dd className="m-0" data-testid="lightbox-place">
              {placeOf(photo) ?? t('photobook.notPlacedShort')}
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted">{t('photobook.uploader')}</dt>
            <dd className="m-0" data-testid="lightbox-uploader">
              {photo.uploadedBy?.name ?? t('photobook.uploaderGone')}
            </dd>
          </div>
        </dl>
      </>
    )
  }

  function actions(photo: Photo) {
    return (
      <>
        {isPlaced(photo) ? (
          <Button
            variant="outline"
            data-testid="viewer-show-on-map"
            onClick={() => onShowOnMap(photo)}
          >
            {t('photobook.viewer.showOnMap')}
          </Button>
        ) : null}
        {canEdit && editingId !== photo.id ? (
          <button
            ref={editRef}
            type="button"
            className={buttonVariants({ variant: 'outline' })}
            data-testid="caption-edit"
            disabled={saving}
            onClick={() =>
              setEdit({ id: photo.id, draft: photo.caption ?? '' })
            }
          >
            {photo.caption
              ? t('photobook.viewer.editCaption')
              : t('photobook.viewer.addCaption')}
          </button>
        ) : null}
      </>
    )
  }

  return (
    <PhotoViewer
      photos={photos}
      photoId={photoId}
      lowData={lowData}
      isShown={isShown}
      labelOf={(photo) => photo.caption ?? labelOf(photo)}
      onMove={onMove}
      onLoad={onLoad}
      onClose={onClose}
      onDelete={canEdit ? onDelete : undefined}
      editingId={editingId}
      onCancelEdit={cancelEdit}
      fieldRef={fieldRef}
      busy={saving}
      details={details}
      actions={actions}
    />
  )
}
