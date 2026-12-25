import type { Quota, SpotImage } from '@tripboard/shared'
import { ImageIcon, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/http'
import { ErrorNotice } from '../components/notice'
import { hoverClass } from '../components/ui/hover'
import { useDataSaver } from '../lib/data-saver'
import { phoneQuery, useMediaQuery } from '../lib/media'
import { cn } from '../lib/utils'
import { reportRefetchFailed } from '../live/bus'
import {
  addImageFromCommons,
  addImageFromUrl,
  deleteImage,
  getQuota,
  imageSrc,
  listImages,
  uploadImage,
} from './client'
import { CompressSwitch, useCompressChoice } from './compress'
import type { Dropped } from './drop'
import { DropZone, onPasteImage } from './DropZone'
import { formatSize, megabytes } from './format'
import { keepUrls } from './keep-urls'
import { photoErrorMessage, tooLargeMessage } from './reasons'
import { Suggestions } from './Suggestions'

// The gallery is on the first route, the zoom viewer is not (C-OPS-17).
const loadViewer = () => import('../photobook/PhotoViewer')
type Viewer = Awaited<ReturnType<typeof loadViewer>>['PhotoViewer']
// `lazy` drops the type parameter of the component.
const PhotoViewer = lazy(() =>
  loadViewer().then((mod) => ({ default: mod.PhotoViewer })),
) as unknown as Viewer

/**
 * Photos shown or asked for while the page is open (R-38-08): they stay shown
 * when low data turns on. `previews` are local files of uploads made in low
 * data mode, shown without downloading the file again.
 */
const shownImages = new Set<string>()
const previews = new Map<string, string>()

export function Gallery({
  spotId,
  canEdit,
  revision = 0,
  tripId,
  title = '',
  address = '',
  lat,
  lng,
}: {
  spotId: string
  canEdit: boolean
  revision?: number
  /** Step 34: for *Find images on Google* and the suggestions (R-34-01, R-34-10). */
  tripId?: string
  title?: string
  address?: string
  lat?: number
  lng?: number
}) {
  const { t, i18n } = useTranslation()
  const { on: lowData } = useDataSaver()
  const phone = useMediaQuery(phoneQuery)
  const [, setShownRevision] = useState(0)
  const [images, setImages] = useState<SpotImage[]>([])
  const [quota, setQuota] = useState<Quota | null>(null)
  const [uploadsEnabled, setUploadsEnabled] = useState(true)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  /** 0..1 while uploading, -1 while the server downloads a link. */
  const [progress, setProgress] = useState<number | null>(null)
  const [busyTitle, setBusyTitle] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [compress, setCompress] = useCompressChoice()
  const listRef = useRef<HTMLUListElement>(null)
  // The thumbnail to focus once the viewer is gone (R-67-12).
  const returnTo = useRef<string | null>(null)

  // A refetch keeps what is on screen, also when it fails (R-71-03, R-71-05).
  const loadedSpot = useRef<string | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const loaded = loadedSpot.current === spotId
    if (!loaded) setStatus('loading')
    void Promise.all([
      listImages(spotId, controller.signal),
      getQuota(controller.signal),
    ])
      .then(([list, nextQuota]) => {
        if (controller.signal.aborted) return
        loadedSpot.current = spotId
        setImages((current) => keepUrls(current, list.images))
        setUploadsEnabled(list.uploadsEnabled)
        setQuota(nextQuota)
        setStatus('ready')
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        if (loaded) reportRefetchFailed(reason)
        else setStatus('error')
      })
    return () => controller.abort()
  }, [revision, spotId])

  useEffect(() => {
    if (openId !== null || returnTo.current === null) return
    listRef.current
      ?.querySelector<HTMLButtonElement>(
        `[data-photo-id="${returnTo.current}"] button`,
      )
      ?.focus()
    returnTo.current = null
  }, [openId])

  // Fetched as soon as there is a photo to open, so a click does not wait for it.
  const hasImages = images.length > 0
  useEffect(() => {
    if (hasImages) loadViewer().catch(() => undefined)
  }, [hasImages])

  // Without low data every image is on screen, and it stays when low data turns on.
  useEffect(() => {
    if (lowData) return
    for (const image of images) shownImages.add(image.id)
  }, [lowData, images])

  const isShown = (image: SpotImage) =>
    !lowData || shownImages.has(image.id) || previews.has(image.id)
  const sourceOf = (image: SpotImage) =>
    previews.get(image.id) ?? imageSrc(image.url)
  const held = images.filter((image) => !isShown(image))

  function show(list: readonly SpotImage[]) {
    for (const image of list) shownImages.add(image.id)
    setShownRevision((value) => value + 1)
  }

  const full =
    quota !== null &&
    (quota.usedImages >= quota.maxImages || quota.usedBytes >= quota.maxBytes)
  const blocked = !uploadsEnabled || full
  const blockMessage = !uploadsEnabled
    ? t('board.uploadsPaused')
    : t('board.imageLimit')

  async function refresh() {
    const [list, nextQuota] = await Promise.all([
      listImages(spotId),
      getQuota(),
    ])
    setImages(list.images)
    setUploadsEnabled(list.uploadsEnabled)
    setQuota(nextQuota)
  }

  async function run(work: () => Promise<void>, notice: string | null = null) {
    setError(notice)
    try {
      await work()
      await refresh()
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 503) {
        setUploadsEnabled(false)
      }
      setError(photoErrorMessage(reason, t))
    } finally {
      setProgress(null)
      setBusyTitle(null)
    }
  }

  async function handleDropped(dropped: Dropped) {
    if (!canEdit || blocked || progress !== null || busyTitle !== null) return
    if (dropped.kind === 'none') {
      setError(t('images.webNotAnImage'))
      return
    }
    if (dropped.kind === 'files') {
      // A drop right after opening may come before the quota read.
      const limit =
        quota?.maxFileBytes ??
        (await getQuota().then(
          (next) => next.maxFileBytes,
          () => null,
        ))
      const files = dropped.files.filter(
        (file) => limit === null || file.size <= limit,
      )
      const notice =
        limit !== null && files.length < dropped.files.length
          ? tooLargeMessage(t, limit)
          : null
      if (files.length === 0) {
        setError(notice)
        return
      }
      setProgress(0)
      // R-67-22: the whole batch keeps the value it started with.
      const options = { compress, fromWeb: dropped.fromWeb }
      await run(async () => {
        for (const file of files) {
          const saved = await uploadImage(spotId, file, setProgress, options)
          if (lowData && /^image\/(jpeg|png|webp)$/.test(file.type)) {
            previews.set(saved.id, URL.createObjectURL(file))
          }
        }
      }, notice)
      return
    }
    const url = dropped.url
    setProgress(-1)
    await run(async () => {
      await addImageFromUrl(spotId, url)
    })
  }

  async function addSuggestion(fileTitle: string) {
    if (!canEdit || blocked || progress !== null || busyTitle !== null) return
    setBusyTitle(fileTitle)
    await run(async () => {
      await addImageFromCommons(spotId, fileTitle)
    })
  }

  async function remove(imageId: string) {
    const snapshot = images
    setImages((current) => current.filter((image) => image.id !== imageId))
    try {
      await deleteImage(imageId)
      setQuota(await getQuota())
    } catch {
      setImages(snapshot)
      setError(t('board.imageDeleteError'))
    }
  }

  /** Closes on the given photo and leaves the focus on its thumbnail. */
  function view(id: string | null) {
    if (id === null) returnTo.current = openId
    else if (!lowData) shownImages.add(id)
    setOpenId(id)
  }

  async function removeViewed(image: SpotImage) {
    try {
      await deleteImage(image.id)
    } catch {
      setError(t('board.imageDeleteError'))
      return false
    }
    setImages((current) => current.filter((item) => item.id !== image.id))
    void getQuota().then(setQuota, () => undefined)
    return true
  }

  const gallery = (
    <section
      className="space-y-3"
      aria-label={t('board.photo')}
      onPaste={
        canEdit && status === 'ready'
          ? onPasteImage((dropped) => void handleDropped(dropped))
          : undefined
      }
    >
      {status === 'loading' ? <p>{t('board.imagesLoading')}</p> : null}
      {status === 'error' ? (
        <ErrorNotice>{t('board.imagesLoadError')}</ErrorNotice>
      ) : null}
      {quota ? (
        <p data-testid="quota-counter">
          {t('board.quota', {
            used: quota.usedImages,
            max: quota.maxImages,
            usedMb: megabytes(quota.usedBytes),
            maxMb: megabytes(quota.maxBytes),
          })}
        </p>
      ) : null}
      {canEdit && status === 'ready' ? (
        blocked ? (
          <p data-testid="image-drop" aria-disabled="true">
            {blockMessage}
          </p>
        ) : (
          <>
            <DropZone onDropped={(dropped) => void handleDropped(dropped)} />
            <CompressSwitch
              checked={compress}
              onChange={setCompress}
              disabled={progress !== null}
              testId="gallery-compress"
            />
          </>
        )
      ) : null}
      {canEdit && !phone && title.trim() !== '' ? (
        <a
          href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${title} ${address}`.trim())}`}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            hoverClass.link,
            'inline-flex min-h-11 items-center text-sm underline',
          )}
        >
          {t('images.webFindOnGoogle')}
        </a>
      ) : null}
      {canEdit &&
      status === 'ready' &&
      tripId !== undefined &&
      lat !== undefined &&
      lng !== undefined ? (
        <Suggestions
          tripId={tripId}
          lat={lat}
          lng={lng}
          disabled={blocked || progress !== null}
          busyTitle={busyTitle}
          isAdded={(item) =>
            images.some((image) => image.sourceUrl === item.descriptionUrl)
          }
          onAdd={(item) => void addSuggestion(item.fileTitle)}
        />
      ) : null}
      {progress !== null ? (
        <progress
          aria-label={t('board.uploadProgress')}
          value={progress < 0 ? undefined : Math.round(progress * 100)}
          max={100}
          className="h-2 w-full"
        />
      ) : null}
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      {status === 'ready' && images.length === 0 ? (
        <p className="text-sm text-muted">{t('board.imagesEmpty')}</p>
      ) : null}
      {held.length > 1 ? (
        <button
          type="button"
          data-testid="load-all-photos"
          className={cn(
            hoverClass.secondary,
            'inline-flex min-h-11 items-center rounded-[8px] px-3 text-sm',
          )}
          onClick={() => show(held)}
        >
          {t('lowData.loadAll', {
            size: formatSize(
              held.reduce((sum, image) => sum + image.bytes, 0),
              i18n.language,
            ),
          })}
        </button>
      ) : null}
      {images.length > 0 ? (
        <ul ref={listRef} className="grid grid-cols-3 items-start gap-2">
          {images.map((image) => (
            <li key={image.id} data-photo-id={image.id} className="relative">
              {isShown(image) ? (
                <button
                  type="button"
                  className={cn(
                    hoverClass.card,
                    'block w-full overflow-hidden rounded-[8px] border border-transparent',
                  )}
                  aria-label={t('board.photo')}
                  onClick={() => view(image.id)}
                >
                  <img
                    src={sourceOf(image)}
                    alt=""
                    className="aspect-square w-full object-cover"
                  />
                </button>
              ) : (
                <PhotoPlaceholder
                  image={image}
                  language={i18n.language}
                  onLoad={() => show([image])}
                />
              )}
              {canEdit ? (
                <button
                  type="button"
                  aria-label={t('board.deleteImage')}
                  className={cn(
                    hoverClass.danger,
                    'absolute top-1 right-1 inline-flex size-8 items-center justify-center rounded-[8px] bg-card',
                  )}
                  onClick={() => {
                    void remove(image.id)
                  }}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )

  // The viewer is outside the section, so a paste in it uploads nothing, and in
  // `#root`, so no panel clips it and the confirm dialog still opens above it.
  return (
    <>
      {gallery}
      {openId !== null
        ? createPortal(
            <Suspense fallback={null}>
              <PhotoViewer
                // A preview stands in for the 2048 px file (R-38-08).
                photos={images.map((image) => ({
                  ...image,
                  url: previews.get(image.id) ?? image.url,
                }))}
                photoId={openId}
                lowData={lowData}
                isShown={(id) =>
                  images.some((image) => image.id === id && isShown(image))
                }
                labelOf={() => t('board.photo')}
                onMove={view}
                onLoad={(image) => show([image])}
                onClose={() => view(null)}
                onDelete={canEdit ? removeViewed : undefined}
                details={(image) => <ImageSource image={image} />}
              />
            </Suspense>,
            document.getElementById('root') ?? document.body,
          )
        : null}
    </>
  )
}

/** A photo held back by low data: its shape, size and a button to load it (R-38-08). */
function PhotoPlaceholder({
  image,
  language,
  onLoad,
}: {
  image: SpotImage
  language: string
  onLoad: () => void
}) {
  const { t } = useTranslation()
  return (
    <div
      data-testid="photo-placeholder"
      role="group"
      aria-label={t('lowData.photoPlaceholder', {
        size: formatSize(image.bytes, language),
      })}
      style={{ aspectRatio: `${image.width} / ${image.height}` }}
      className="flex min-h-28 w-full flex-col items-center justify-center gap-1 rounded-[8px] border border-border bg-border/40 p-1 text-center text-xs"
    >
      <ImageIcon aria-hidden="true" className="size-5 text-muted" />
      <span className="text-muted">{formatSize(image.bytes, language)}</span>
      <button
        type="button"
        className={cn(
          hoverClass.secondary,
          'inline-flex min-h-11 items-center rounded-[8px] px-2',
        )}
        onClick={onLoad}
      >
        {t('lowData.loadPhoto')}
      </button>
    </div>
  )
}

/** Where a photo came from: a Commons credit or the host of a link (R-34-11). */
function ImageSource({ image }: { image: SpotImage }) {
  const { t } = useTranslation()
  if (!image.sourceUrl) return null
  const text =
    image.credit !== null
      ? t('images.webCredit', {
          artist: image.credit,
          license: image.license ?? '',
        })
      : t('images.webSource', { host: hostOf(image.sourceUrl) })
  return (
    <p className="m-0 text-sm break-words" data-testid="viewer-source">
      <a
        href={image.sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(hoverClass.link, 'underline')}
      >
        {text}
      </a>
    </p>
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}
