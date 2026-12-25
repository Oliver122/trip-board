import { defaultSpotListQuery } from '@tripboard/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Image as ImageIcon, Map as MapIcon } from 'lucide-react'
import { Outlet, useMatch, useParams } from 'react-router'
import { usePhoneView } from '../components/phone/use-phone'
import { EmptyState, ErrorState, LoadingState } from '../components/states'
import { Toast } from '../components/Toast'
import { hoverClass } from '../components/ui/hover'
import { cn } from '../lib/utils'
import { MapView } from '../map/MapView'
import { mapLandColor } from '../map/style'
import { viewportStorageKey, type ViewportScope } from '../map/viewport'
import { emitMembersRefresh } from '../live/bus'
import { OfflineBanner } from '../offline/OfflineBanner'
import { forgetTrip, savedTrip, saveTrip } from '../offline/saved'
import type { SavedTrip } from '../offline/store'
import { useReconnect } from '../offline/use-reconnect'
import { BigPicturesPart } from '../photobook/BigPicturesPart'
import { usePhotoMap } from '../photobook/use-photo-map'
import { useSession } from '../session'
import { useDark } from '../theme'
import { listSpots } from '../spots/client'
import { isAuth, isNotFound, isUnreachable } from '../api/http'
import { getTrip } from '../trips/client'
import { TripProvider, useTripData } from '../trips/trip-context'

export function TripLayout() {
  const { t } = useTranslation()
  const { id } = useParams()
  const { reload } = useSession()
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<
    'loading' | 'ready' | 'missing' | 'error'
  >('loading')
  // `entries` and `savedAt` only come with the copy saved on this device.
  const [loaded, setLoaded] = useState<
    (Omit<SavedTrip, 'entries' | 'savedAt'> & Partial<SavedTrip>) | null
  >(null)
  const saved = loaded?.savedAt != null
  const savedRef = useRef(saved)
  savedRef.current = saved

  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!id) {
        setStatus('missing')
        return
      }
      try {
        const [trip, spotList] = await Promise.all([
          getTrip(id, signal),
          listSpots(id, defaultSpotListQuery, signal),
        ])
        if (signal.aborted) return
        // The header could not load its name and members either (R-84-05).
        if (savedRef.current) emitMembersRefresh()
        setLoaded({ trip, ...spotList })
        setStatus('ready')
      } catch (error) {
        if (signal.aborted) return
        if (isAuth(error)) {
          reload()
          return
        }
        if (isNotFound(error)) {
          void forgetTrip(id)
          setLoaded(null)
          setStatus('missing')
          return
        }
        // A failed retry leaves the saved copy on screen.
        if (savedRef.current) return
        const copy = isUnreachable(error) ? await savedTrip(id) : null
        if (signal.aborted) return
        // R-84-04: read-only for everyone, so shown as a visitor sees it.
        if (copy) {
          setLoaded({ ...copy, trip: { ...copy.trip, role: 'visitor' } })
        }
        setStatus(copy ? 'ready' : 'error')
      }
    },
    [id, reload],
  )

  useEffect(() => {
    const controller = new AbortController()
    savedRef.current = false
    setStatus('loading')
    setLoaded(null)
    void load(controller.signal)
    return () => controller.abort()
  }, [attempt, load])

  useReconnect(saved, load)

  if (status === 'missing' || !id) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <ErrorState message={t('trips.notFound')} />
      </div>
    )
  }
  if (status === 'error') {
    return (
      <div className="mx-auto max-w-xl p-8">
        <ErrorState retry={() => setAttempt((value) => value + 1)} />
      </div>
    )
  }
  if (status !== 'ready' || !loaded) {
    return (
      <div className="p-8" data-testid="page-loading">
        <LoadingState />
      </div>
    )
  }

  return (
    <TripProvider
      key={`${loaded.trip.id}${loaded.savedAt ?? ''}`}
      trip={loaded.trip}
      spots={loaded.spots}
      total={loaded.total}
      entries={loaded.entries}
      savedAt={loaded.savedAt}
    >
      <TripWorkspace />
    </TripProvider>
  )
}

function TripWorkspace() {
  const { t } = useTranslation()
  const { user } = useSession()
  const {
    trip,
    spots,
    total,
    entries,
    savedAt,
    scene,
    handlersRef,
    accessLost,
    liveError,
    dismissLiveError,
  } = useTripData()
  const schedule = useMatch('/trips/:id/schedule')
  const photobook = useMatch('/trips/:id/photos')
  const settings = useMatch('/trips/:id/settings')
  const dark = useDark()
  const { phone, view, setView } = usePhoneView()
  // Below 640 px one view shows at a time; the map stays mounted behind (R-38-02).
  // The photobook opens as the book at every width, the map on demand (R-56-07).
  const photoMap = usePhotoMap()
  const photoMapShown = photobook != null && photoMap.shown
  // The big pictures: a map that fills the page below the toolbar (R-57-02).
  const pictures = photobook != null && photoMap.pictures
  const mapHidden =
    photobook != null
      ? !photoMapShown && !pictures
      : phone && (schedule != null || view === 'list')
  const routeScope: ViewportScope | null = settings
    ? null
    : schedule
      ? 'schedule'
      : 'board'
  const heldScope = useRef<ViewportScope>(routeScope ?? 'board')
  if (routeScope) heldScope.current = routeScope
  const scope = heldScope.current
  // The first view fits the spots (R-42-07), so the map opens once the board or
  // the schedule, whose file may still be loading (R-74-04), has given them.
  // From then on it stays.
  const mapOpen = useRef(false)
  if (scene || !routeScope || photobook) mapOpen.current = true
  const bookShown = photoMap.view === 'book'
  const land = mapLandColor(dark ? 'dark' : 'light')
  const frame = scene?.focus ?? null

  // R-84-02: after every load, also a live one, the device keeps the trip.
  const userId = user?.id
  useEffect(() => {
    if (savedAt != null) return
    if (accessLost) void forgetTrip(trip.id)
    else if (userId && entries) {
      void saveTrip(userId, { trip, spots, total, entries })
    }
  }, [accessLost, entries, savedAt, spots, total, trip, userId])

  if (accessLost) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <ErrorState message={t('trips.notFound')} />
      </div>
    )
  }

  if (savedAt != null && (settings || photobook)) {
    return (
      <>
        <OfflineBanner savedAt={savedAt} />
        <div className="mx-auto max-w-xl p-8">
          <EmptyState title={t('offline.page')} />
        </div>
      </>
    )
  }

  const workspace = (
    <div
      className={cn(
        'relative flex min-h-0 flex-1 flex-col overflow-hidden',
        pictures ? null : schedule || photobook ? 'lg:flex-row' : 'sm:flex-row',
      )}
    >
      <div
        className={cn(
          'relative min-h-0 min-w-0 flex-1',
          pictures
            ? 'order-2'
            : schedule || photobook
              ? 'order-2 min-h-[40vh]'
              : 'order-1',
          // The lower half, from 1024 px the right 45 %.
          photobook &&
            !pictures &&
            'sm:min-h-0 sm:flex-none sm:basis-1/2 lg:basis-[45%]',
          (settings || mapHidden) && 'invisible absolute inset-0 z-0 min-h-0',
          // Hidden, the photobook's map already has the area it opens in: it
          // fits its first view to that, and nothing resizes under a flight.
          photobook && mapHidden && 'sm:top-1/2 lg:top-0 lg:left-[55%]',
        )}
        style={{ backgroundColor: land }}
        aria-hidden={settings || mapHidden ? true : undefined}
      >
        {savedAt != null ? (
          <p
            data-testid="map-offline"
            className="grid h-full min-h-40 place-items-center bg-card p-6 text-center"
          >
            {t('offline.map')}
          </p>
        ) : mapOpen.current ? (
          <MapView
            key={trip.id}
            bbox={trip.region.bbox}
            spots={scene?.spots ?? []}
            selectedId={scene?.selectedId ?? null}
            hoverId={scene?.hoverId ?? null}
            placing={scene?.placing ?? false}
            draft={scene?.draft ?? null}
            highlightIds={scene?.highlightIds ?? []}
            focus={frame}
            onSelect={(id) => handlersRef.current.onSelect(id)}
            onHover={(id) => handlersRef.current.onHover(id)}
            onPlace={(lng, lat) => handlersRef.current.onPlace?.(lng, lat)}
            onContextPlace={(lng, lat) =>
              handlersRef.current.onContextPlace?.(lng, lat) ?? false
            }
            onDraftMove={(lng, lat) =>
              handlersRef.current.onDraftMove?.(lng, lat)
            }
            onViewport={(bounds) => handlersRef.current.onViewport?.(bounds)}
            viewportScope={scope}
            viewportStorageKey={viewportStorageKey('board', trip.id)}
            flyTo={scene?.flyTo ?? null}
            plan={scene?.plan ?? null}
            onPlanStop={(linkId, date) =>
              handlersRef.current.onPlanStop?.(linkId, date)
            }
            onFocusDay={(date) => handlersRef.current.onFocusDay?.(date)}
            onAddToPlan={(spotId) =>
              handlersRef.current.onAddToPlan?.(spotId) ??
              Promise.resolve(false)
            }
            photos={scene?.photos ?? null}
            onPhoto={(id) => handlersRef.current.onPhoto?.(id)}
            onPhotoMove={(id, lng, lat) =>
              handlersRef.current.onPhotoMove?.(id, lng, lat)
            }
            bigPictures={
              pictures
                ? (map) => (
                    <BigPicturesPart
                      map={map}
                      bbox={trip.region.bbox}
                      scene={scene?.pictures ?? null}
                      onOpen={(ids) => handlersRef.current.onPictures?.(ids)}
                      onLoadAll={() => handlersRef.current.onLoadPictures?.()}
                      onRetry={() => handlersRef.current.onRetryPictures?.()}
                      onBack={() => handlersRef.current.onLeavePictures?.()}
                    />
                  )
                : null
            }
            hidden={settings != null || mapHidden}
            onCancelLoad={() =>
              photobook
                ? photoMap.setView('book')
                : setView('list', { replace: true })
            }
          />
        ) : null}
        <div
          id="trip-map-overlay"
          className="pointer-events-none absolute inset-0 z-10"
        />
      </div>
      <div
        data-testid={settings ? 'settings-scroll' : undefined}
        className={cn(
          'flex min-h-0 min-w-0 flex-col',
          phone && photoMapShown && 'hidden',
          settings
            ? 'relative z-10 w-full flex-1 overflow-auto'
            : pictures
              ? // Only the toolbar; no z-index, like the book below.
                'relative order-1 w-full shrink-0'
              : phone
                ? mapHidden
                  ? // No z-index on the photobook: its dialogs must cover the
                    // map's controls and the floating button (R-56-13).
                    cn('relative w-full flex-1', !photobook && 'z-10')
                  : 'w-full'
                : photobook
                  ? 'relative order-1 w-full flex-1'
                  : schedule
                    ? 'order-1 max-h-[50vh] w-full lg:max-h-none lg:w-[420px] lg:shrink-0'
                    : 'order-2 w-full sm:w-[280px] sm:shrink-0 lg:w-[360px]',
        )}
      >
        {/* Before the page, so a page's own toast is on top of it. */}
        {liveError ? (
          <Toast
            toast={{ message: t('board.loadError'), kind: 'error' }}
            onClose={dismissLiveError}
          />
        ) : null}
        <Outlet />
      </div>
      {phone && photobook ? (
        <button
          type="button"
          data-testid="photobook-view-toggle"
          className={cn(
            hoverClass.secondary,
            // Centred above the map's attribution, clear of the zoom and locate buttons on the right (R-55 B10).
            'fixed left-1/2 -translate-x-1/2 bottom-[calc(7rem+env(safe-area-inset-bottom))] z-20 inline-flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold text-foreground shadow-panel',
          )}
          onClick={() => photoMap.setView(bookShown ? 'map' : 'book')}
        >
          {!bookShown ? (
            <ImageIcon aria-hidden="true" className="size-4" />
          ) : (
            <MapIcon aria-hidden="true" className="size-4" />
          )}
          {!bookShown ? t('photobook.toggleBook') : t('photobook.toggleMap')}
        </button>
      ) : null}
    </div>
  )

  if (savedAt == null) return workspace
  return (
    <>
      <OfflineBanner savedAt={savedAt} />
      {workspace}
    </>
  )
}
