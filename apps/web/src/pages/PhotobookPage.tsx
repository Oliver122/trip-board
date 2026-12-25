import { type PatchImageBody, type Photo } from '@tripboard/shared'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { isAuth } from '../api/http'
import { Toast, type ToastMessage } from '../components/Toast'
import { EmptyState, ErrorState, PanelSkeleton } from '../components/states'
import { Button } from '../components/ui/button'
import { deleteImage, imageSrc } from '../images/client'
import { activeLocale } from '../i18n'
import { keepUrls } from '../images/keep-urls'
import { useDataSaver } from '../lib/data-saver'
import { phoneQuery, useMediaQuery } from '../lib/media'
import { cn } from '../lib/utils'
import { reportRefetchFailed } from '../live/bus'
import type { MapSpot } from '../map/clusters'
import { orderBook } from '../photobook/blocks'
import { Book } from '../photobook/Book'
import { listPhotos, patchPhoto } from '../photobook/client'
import { Cover } from '../photobook/Cover'
import { DropOverlay, useFileDrop } from '../photobook/file-drop'
import { groupBook, isPlaced, sortPhotos } from '../photobook/groups'
import { NotPlaced } from '../photobook/NotPlaced'
import { usePlaceNames } from '../photobook/place-names'
import { useShownPhotos } from '../photobook/shown'
import { SpotPicker } from '../photobook/SpotPicker'
import { formatDayShort, formatPoint, formatTime } from '../photobook/time'
import { Toolbar } from '../photobook/Toolbar'
import { UploadDialog } from '../photobook/UploadDialog'
import { useBookScroll } from '../photobook/use-book-scroll'
import { usePhotoMap } from '../photobook/use-photo-map'
import { useUploads } from '../photobook/use-uploads'
import { Viewer } from '../photobook/Viewer'
import { useSession } from '../session'
import {
  useMapScene,
  useTripData,
  type MapScene,
  type PhotoMapMarker,
} from '../trips/trip-context'

/** A single photo is at most this much of the window high (R-56-03). */
const photoHeightShare = 0.7

function useMaxPhotoHeight(): number {
  const [height, setHeight] = useState(() => window.innerHeight)
  useEffect(() => {
    const onResize = () => setHeight(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return height * photoHeightShare
}

export function PhotobookPage() {
  const { t, i18n } = useTranslation()
  const { reload } = useSession()
  const { trip, spots, imageRevision } = useTripData()
  const lang = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const phone = useMediaQuery(phoneQuery)
  const { on: lowData } = useDataSaver()
  const { isShown, show } = useShownPhotos(lowData)
  const canEdit = trip.role !== 'visitor'
  const tripId = trip.id

  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [uploadsEnabled, setUploadsEnabled] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [photoId, setPhotoId] = useState<string | null>(null)
  const [placingId, setPlacingId] = useState<string | null>(null)
  const [pickingId, setPickingId] = useState<string | null>(null)
  const [flyTo, setFlyTo] = useState<MapScene['flyTo']>(null)
  const [unplacedOpen, setUnplacedOpen] = useState(false)
  // A photo the map flies to as soon as it is open (R-56-09).
  const [flight, setFlight] = useState<Photo | null>(null)
  const photoMap = usePhotoMap()
  const mapRequested = useRef(photoMap.requested)
  mapRequested.current = photoMap.requested
  const maxPhotoHeight = useMaxPhotoHeight()
  const [toast, setToastState] = useState<ToastMessage | null>(null)
  const [overlay, setOverlay] = useState<HTMLElement | null>(null)
  const photosRef = useRef(photos)
  photosRef.current = photos
  const flyCount = useRef(0)
  const setToast = (message: string, kind: ToastMessage['kind'] = 'error') => {
    setToastState(message ? { message, kind } : null)
  }

  useLayoutEffect(() => {
    setOverlay(document.getElementById('trip-map-overlay'))
  }, [])

  // R-47-11: the first load, and a refetch on every live `image` event that
  // keeps the scroll position, the highlight and an open viewer.
  useEffect(() => {
    const controller = new AbortController()
    void listPhotos(tripId, controller.signal)
      .then((list) => {
        setPhotos((current) => keepUrls(current ?? [], list.photos))
        setUploadsEnabled(list.uploadsEnabled)
        setStatus('ready')
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (isAuth(error)) {
          reload()
          return
        }
        if (photosRef.current === null) setStatus('error')
        else reportRefetchFailed(error)
      })
    return () => controller.abort()
  }, [attempt, imageRevision, reload, tripId])

  const list = useMemo(() => photos ?? [], [photos])
  const book = useMemo(() => groupBook(list), [list])
  const placed = useMemo(() => list.filter(isPlaced), [list])
  const nameOf = usePlaceNames(
    useMemo(() => placed.filter((photo) => !photo.spotId), [placed]),
    lang,
  )
  const dayKeys = book.days.map((day) => day.key).join()
  const { scrollerRef, measureRef, width, currentDay, goToDay, reveal } =
    useBookScroll(dayKeys)
  const ordered = useMemo(() => orderBook(book.days), [book])
  const pickingPhoto = pickingId
    ? (list.find((photo) => photo.id === pickingId) ?? null)
    : null

  const placeText = useCallback(
    (photo: Photo): string | null => {
      if (photo.spotTitle) return photo.spotTitle
      if (photo.lat === null || photo.lng === null) return null
      const name = nameOf(photo.lat, photo.lng)
      return name
        ? t('photobook.near', { place: name })
        : formatPoint(photo.lat, photo.lng)
    },
    [nameOf, t],
  )
  const labelOf = useCallback(
    (photo: Photo): string =>
      t('photobook.markerLabel', {
        time: photo.takenAt
          ? formatTime(photo.takenAt, lang)
          : t('photobook.noDate'),
        place: placeText(photo) ?? t('photobook.notPlacedShort'),
      }),
    [lang, placeText, t],
  )

  const mapSpots = useMemo<MapSpot[]>(
    () =>
      spots.map((spot) => ({
        id: spot.id,
        title: spot.title,
        subtitle: spot.address ?? '',
        category: spot.displayCategory,
        kinds: spot.kinds,
        lng: spot.lng,
        lat: spot.lat,
        primary: spot.primary,
      })),
    [spots],
  )
  const markers = useMemo<PhotoMapMarker[]>(
    () =>
      placed.map((photo) => ({
        id: photo.id,
        lng: photo.lng,
        lat: photo.lat,
        // R-47-10: no file is requested before the photo is loaded.
        src: isShown(photo.id) ? imageSrc(photo.url) : null,
        label: labelOf(photo),
      })),
    [isShown, labelOf, placed],
  )
  const scene = useMemo<MapScene>(
    () => ({
      spots: mapSpots,
      selectedId: null,
      hoverId: null,
      placing: placingId !== null,
      draft: null,
      highlightIds: [],
      focus: null,
      flyTo,
      plan: null,
      photos: { markers, highlightId, draggable: canEdit },
    }),
    [canEdit, flyTo, highlightId, mapSpots, markers, placingId],
  )

  function replace(photo: Photo) {
    setPhotos((current) =>
      current
        ? current.map((item) => (item.id === photo.id ? photo : item))
        : current,
    )
  }

  useEffect(() => {
    if (!flight || !photoMap.shown) return
    setFlight(null)
    if (flight.lat === null || flight.lng === null) return
    flyCount.current += 1
    setFlyTo({
      token: `photo-${flight.id}-${flyCount.current}`,
      lng: flight.lng,
      lat: flight.lat,
    })
  }, [flight, photoMap.shown])

  /** The map never opens for this: it only flies when the reader has it open. */
  function flyIfOpen(photo: Photo) {
    if (mapRequested.current) setFlight(photo)
  }

  function fail(error: unknown, message: string) {
    if (isAuth(error)) {
      reload()
      return
    }
    setToast(message)
  }

  /** A write that answers with the photo; the book and the markers follow it. */
  async function write(id: string, body: PatchImageBody, message: string) {
    try {
      const saved = await patchPhoto(id, body)
      replace(saved)
      return saved
    } catch (error) {
      fail(error, message)
      return null
    }
  }

  async function placeAt(id: string, lng: number, lat: number) {
    setPlacingId(null)
    const saved = await write(id, { lat, lng }, t('photobook.placeError'))
    if (!saved) return
    showInBook(saved.id)
    flyIfOpen(saved)
  }

  async function linkSpot(id: string, spotId: string) {
    setPlacingId(null)
    setPickingId(null)
    const saved = await write(id, { spotId }, t('photobook.placeError'))
    if (!saved) return
    showInBook(saved.id)
    flyIfOpen(saved)
  }

  async function moveMarker(id: string, lng: number, lat: number) {
    const before = photosRef.current
    setPhotos((current) =>
      current
        ? current.map((item) => (item.id === id ? { ...item, lat, lng } : item))
        : current,
    )
    try {
      replace(await patchPhoto(id, { lat, lng }))
    } catch (error) {
      setPhotos(before)
      fail(error, t('photobook.moveError'))
    }
  }

  function showInBook(
    id: string,
    options?: { instant?: boolean; focus?: boolean },
  ) {
    setHighlightId(id)
    reveal(id, options)
  }

  // R-56-17: in low data only *Load photo* asks for a file. Otherwise a viewed
  // photo stays shown if low data turns on later.
  function viewPhoto(id: string) {
    if (!lowData) show([id])
    setPhotoId(id)
  }

  function openPhoto(photo: Photo) {
    setHighlightId(photo.id)
    viewPhoto(photo.id)
  }

  function closeViewer() {
    const last = list.find((photo) => photo.id === photoId)
    setPhotoId(null)
    if (!last) return
    showInBook(last.id, { instant: true, focus: true })
    flyIfOpen(last)
  }

  function showOnMap(photo: Photo) {
    setPhotoId(null)
    showInBook(photo.id, { instant: true })
    setFlight(photo)
    photoMap.setOpen(true)
  }

  function toggleMap() {
    if (photoMap.shown) setPlacingId(null)
    photoMap.setOpen(!photoMap.shown)
  }

  useMapScene(scene, {
    onSelect: (spotId) => {
      if (placingId !== null && canEdit) {
        void linkSpot(placingId, spotId)
        return
      }
      const first = list.find((photo) => photo.spotId === spotId)
      if (first) showInBook(first.id)
    },
    onHover: () => undefined,
    onPlace:
      placingId !== null
        ? (lng, lat) => {
            void placeAt(placingId, lng, lat)
          }
        : undefined,
    onPhoto: (id) => showInBook(id),
    onPhotoMove: canEdit
      ? (id, lng, lat) => {
          void moveMarker(id, lng, lat)
        }
      : undefined,
  })

  useEffect(() => {
    if (placingId === null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setPlacingId(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [placingId])

  async function saveCaption(photo: Photo, caption: string | null) {
    const saved = await write(photo.id, { caption }, t('photobook.saveError'))
    return saved !== null
  }

  async function remove(photo: Photo) {
    try {
      await deleteImage(photo.id)
    } catch (error) {
      fail(error, t('photobook.deleteError'))
      return false
    }
    setPhotos((current) =>
      current ? current.filter((item) => item.id !== photo.id) : current,
    )
    setHighlightId((current) => (current === photo.id ? null : current))
    return true
  }

  const uploads = useUploads({
    tripId,
    enabled: uploadsEnabled,
    onUploaded: (photo) =>
      setPhotos((current) => sortPhotos([...(current ?? []), photo])),
    onDone: (count) => setToast(t('photobook.upload.added', { count }), 'info'),
    onAuthLost: reload,
  })
  // Dialogs never stack by themselves: the review waits for the others.
  const covered =
    photoId !== null || pickingPhoto !== null || placingId !== null
  const drop = useFileDrop({
    active: canEdit && uploadsEnabled && !covered,
    onFiles: uploads.take,
  })
  const ready = status === 'ready'
  const days = ready ? book.days : []

  const hint = placingId ? (
    <div
      role="status"
      data-testid="placing-hint"
      className="pointer-events-auto absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-card bg-foreground py-1 pr-1 pl-4 text-background shadow-panel"
    >
      <span>{t('photobook.placingHint')}</span>
      <Button
        variant="outline"
        data-testid="placing-cancel"
        onClick={() => setPlacingId(null)}
      >
        {t('ui.cancel')}
      </Button>
    </div>
  ) : null

  return (
    <main
      data-testid="photobook"
      className={cn(
        'relative flex min-h-0 w-full flex-1 flex-col overflow-hidden',
        photoMap.shown && 'border-b border-border lg:border-r lg:border-b-0',
      )}
      {...drop.handlers}
    >
      <Toolbar
        days={days.map((day) => ({
          key: day.key,
          label: day.date
            ? formatDayShort(day.date, lang)
            : t('photobook.noDate'),
        }))}
        currentDay={currentDay}
        onDay={goToDay}
        uploads={canEdit ? uploads : null}
        map={phone ? null : { open: photoMap.shown, onToggle: toggleMap }}
      />
      <div
        ref={scrollerRef}
        data-testid="photobook-scroll"
        className="min-h-0 flex-1 overflow-auto overscroll-contain [container-type:size] [scrollbar-gutter:stable]"
      >
        {/* At most 960 px of content; room for the floating button on a phone. */}
        <div className="mx-auto w-full max-w-[992px] px-4 pt-4 pb-32 sm:max-w-[1008px] sm:px-6 sm:pb-8">
          <div ref={measureRef} />
          <div className="space-y-6">
            <Cover trip={trip} days={days} locale={lang} isShown={isShown} />
            {status === 'loading' ? (
              <div data-testid="photobook-loading">
                <PanelSkeleton />
              </div>
            ) : null}
            {status === 'error' ? (
              <ErrorState
                message={t('photobook.loadError')}
                retry={() => {
                  setStatus('loading')
                  setAttempt((value) => value + 1)
                }}
              />
            ) : null}
            {ready && list.length === 0 ? (
              <div data-testid="photobook-empty">
                <EmptyState title={t('photobook.empty')} />
              </div>
            ) : null}
            {ready && canEdit && book.notPlaced.length > 0 ? (
              <NotPlaced
                photos={book.notPlaced}
                open={unplacedOpen}
                onToggle={() => setUnplacedOpen((value) => !value)}
                placingId={placingId}
                isShown={isShown}
                labelOf={labelOf}
                onLoad={(photo) => show([photo.id])}
                onPlace={(photo) => setPlacingId(photo.id)}
                onPick={(photo) => setPickingId(photo.id)}
              />
            ) : null}
            {ready ? (
              <Book
                days={book.days}
                locale={lang}
                width={width}
                maxPhotoHeight={maxPhotoHeight}
                highlightId={highlightId}
                isShown={isShown}
                nameOf={nameOf}
                labelOf={labelOf}
                onOpen={openPhoto}
                onLoad={(held) => show(held.map((photo) => photo.id))}
              />
            ) : null}
          </div>
        </div>
      </div>
      {photoId !== null ? (
        <Viewer
          photos={ordered}
          photoId={photoId}
          locale={lang}
          canEdit={canEdit}
          lowData={lowData}
          isShown={isShown}
          placeOf={placeText}
          labelOf={labelOf}
          onMove={viewPhoto}
          onLoad={(photo) => show([photo.id])}
          onClose={closeViewer}
          onShowOnMap={showOnMap}
          onSaveCaption={saveCaption}
          onDelete={remove}
        />
      ) : null}
      {pickingPhoto && canEdit ? (
        <SpotPicker
          spots={spots}
          onPick={(spotId) => void linkSpot(pickingPhoto.id, spotId)}
          onClose={() => setPickingId(null)}
        />
      ) : null}
      {canEdit && !covered ? <UploadDialog uploads={uploads} /> : null}
      {drop.dragging && !(uploads.open && !covered) ? <DropOverlay /> : null}
      {hint ? (overlay ? createPortal(hint, overlay) : hint) : null}
      {toast ? <Toast toast={toast} onClose={() => setToast('')} /> : null}
    </main>
  )
}
