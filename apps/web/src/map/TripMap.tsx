import { LocateFixed, Minus, Plus } from 'lucide-react'
import { hoverClass } from '../components/ui/hover'
import { cn } from '../lib/utils'
import {
  getGlobalDispatcher,
  setWorkerUrl,
  type Map as MaplibreMap,
} from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import Map, { Marker, type MapRef } from 'react-map-gl/maplibre'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Button } from '../components/ui/button'
import {
  kindNamesText,
  type Category,
  type KindMark,
} from '../components/category'
import { activeLocale } from '../i18n'
import { useMediaQuery } from '../lib/media'
import type { PhotoMapScene, PlanMapScene } from '../trips/trip-context'
import { useDark } from '../theme'
import {
  boundsForPoints,
  maxBoundsFor,
  toMaxBoundsTuple,
  type LngLatBounds,
} from './bounds'
import { clusterSpots, type MapSpot } from './clusters'
import {
  isTileFailure,
  isWorkerStartFailure,
  nextProblem,
  type MapProblem,
} from './mapError'
import { Pin } from './Pin'
import { PhotoLayer } from './PhotoLayer'
import { PlanLayer, PlanOverlay, useDayCardsSetting } from './PlanLayer'
import { mapLandColor, mapStyle } from './style'
import {
  initialViewport,
  readStoredViewport,
  rememberViewport,
  viewportTransitionDuration,
  writeStoredViewport,
  type ViewportScope,
} from './viewport'

setWorkerUrl(maplibreWorkerUrl)

type BoardWindow = Window & { __tripboardMap?: MaplibreMap }

const separator = ' · '

/** A fit to the spots never goes closer than this (R-42-07). */
const spotFitMaxZoom = 15

export function TripMap({
  bbox,
  spots,
  selectedId,
  hoverId,
  onSelect,
  onHover,
  placing = false,
  draft = null,
  onPlace,
  onContextPlace,
  onDraftMove,
  onViewport,
  highlightIds = [],
  focus = null,
  viewportScope = 'board',
  viewportStorageKey,
  flyTo = null,
  plan = null,
  onPlanStop,
  onFocusDay,
  photos = null,
  onPhoto,
  onPhotoMove,
}: {
  bbox: LngLatBounds
  spots: MapSpot[]
  selectedId: string | null
  hoverId: string | null
  onSelect: (id: string) => void
  onHover: (id: string | null) => void
  placing?: boolean
  draft?: {
    lng: number
    lat: number
    category: Category
    kinds?: KindMark[]
    filled?: boolean
  } | null
  onPlace?: (lng: number, lat: number) => void
  /** Right-click on empty map; returns true when it was used. */
  onContextPlace?: (lng: number, lat: number) => boolean
  onDraftMove?: (lng: number, lat: number) => void
  onViewport?: (bounds: LngLatBounds) => void
  highlightIds?: string[]
  focus?: { key: string; bounds: LngLatBounds } | null
  viewportScope?: ViewportScope
  viewportStorageKey?: string
  flyTo?: { token: string; lng: number; lat: number } | null
  /** The schedule's plan layer; null everywhere else (R-46-05). */
  plan?: PlanMapScene | null
  onPlanStop?: (linkId: string, date: string) => void
  onFocusDay?: (date: string | null) => void
  /** The photobook's photo markers; null everywhere else (R-47-07). */
  photos?: PhotoMapScene | null
  onPhoto?: (id: string) => void
  onPhotoMove?: (id: string, lng: number, lat: number) => void
}) {
  const { t, i18n } = useTranslation()
  const dark = useDark()
  const locale = activeLocale(i18n.resolvedLanguage ?? i18n.language)
  const mapRef = useRef<MapRef>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [problem, setProblem] = useState<MapProblem>(null)
  // The instance that fired a `load` that proves its worker runs; `loaded`
  // below survives a remount.
  const loadedMap = useRef<MaplibreMap | null>(null)
  // The instance with a tile failure before its `load`: it loads without the
  // worker, so that `load` proves nothing.
  const tileFailedMap = useRef<MaplibreMap | null>(null)
  // The instance whose worker did not start: its `load` keeps the banner.
  const workerFailedMap = useRef<MaplibreMap | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [camera, setCamera] = useState({ bounds: bbox, zoom: 4 })
  const style = useMemo(
    () => mapStyle(locale, dark ? 'dark' : 'light'),
    [locale, dark],
  )
  const maxBounds = toMaxBoundsTuple(maxBoundsFor(bbox))
  // R-46-05: with a plan only spots without a dated visit keep a normal pin.
  const undatedIds = useMemo(
    () => (plan ? new Set(plan.undatedSpotIds) : null),
    [plan],
  )
  const clustered = useMemo(
    () =>
      clusterSpots(
        undatedIds ? spots.filter((spot) => undatedIds.has(spot.id)) : spots,
        camera.bounds,
        camera.zoom,
      ),
    [spots, camera, undatedIds],
  )
  const wide = useMediaQuery('(min-width: 1024px)')
  const [dayCards, setDayCards] = useDayCardsSetting()
  const onPlanStopRef = useRef(onPlanStop)
  onPlanStopRef.current = onPlanStop
  const onFocusDayRef = useRef(onFocusDay)
  onFocusDayRef.current = onFocusDay
  const planStop = useCallback(
    (linkId: string, date: string) => onPlanStopRef.current?.(linkId, date),
    [],
  )
  const onPhotoRef = useRef(onPhoto)
  onPhotoRef.current = onPhoto
  const onPhotoMoveRef = useRef(onPhotoMove)
  onPhotoMoveRef.current = onPhotoMove
  const photoClick = useCallback((id: string) => onPhotoRef.current?.(id), [])
  const photoMove = useCallback(
    (id: string, lng: number, lat: number) =>
      onPhotoMoveRef.current?.(id, lng, lat),
    [],
  )
  const zoomTo = useCallback((lng: number, lat: number) => {
    const map = mapRef.current?.getMap()
    map?.easeTo({ center: [lng, lat], zoom: Math.min(map.getZoom() + 2, 16) })
  }, [])
  const focusDay = useCallback(
    (date: string | null) => onFocusDayRef.current?.(date),
    [],
  )
  const [initialView] = useState(() =>
    initialViewport(
      window.location.hash,
      viewportScope,
      viewportStorageKey ? readStoredViewport(viewportStorageKey) : null,
    ),
  )
  const focusRef = useRef(focus)
  focusRef.current = focus
  const spotsRef = useRef(spots)
  spotsRef.current = spots
  // R-42-07: the first view shows the spots; the region stays the pan limit.
  // A view from the URL hash or the stored board view is never replaced.
  const fitted = useRef(
    initialView != null ||
      spots.length > 0 ||
      (viewportScope === 'schedule' && focus != null),
  )
  const [openingBox] = useState<LngLatBounds>(
    () =>
      (viewportScope === 'schedule' ? focus?.bounds : null) ??
      boundsForPoints(spots) ??
      bbox,
  )
  const flyRef = useRef(flyTo)
  flyRef.current = flyTo
  const bboxRef = useRef(bbox)
  bboxRef.current = bbox
  const scopeRef = useRef(viewportScope)
  scopeRef.current = viewportScope
  const storageKeyRef = useRef(viewportStorageKey)
  storageKeyRef.current = viewportStorageKey
  const contextPlaceRef = useRef(onContextPlace)
  contextPlaceRef.current = onContextPlace
  const onViewportRef = useRef(onViewport)
  onViewportRef.current = onViewport
  const flown = useRef<string | null>(null)
  const alive = useRef(true)
  const openingScope = useRef(viewportScope)
  const heldScope = useRef(viewportScope)
  const appliedFocus = useRef<string | null>(null)
  const gestureScope = useRef<ViewportScope | null>(null)
  const transitionToken = useRef(0)
  const suppressMove = useRef(false)
  const land = mapLandColor(dark ? 'dark' : 'light')

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      const boardWindow = window as BoardWindow
      if (boardWindow.__tripboardMap) delete boardWindow.__tripboardMap
    }
  }, [])

  useEffect(() => {
    const element = containerRef.current
    const map = mapRef.current?.getMap()
    if (!loaded || !element || !map) return
    const observer = new ResizeObserver(() => {
      map.resize()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [loaded])

  useEffect(() => {
    const map = mapRef.current?.getMap()
    if (map) flyToSpot(map)
  }, [flyTo])

  useLayoutEffect(() => {
    if (!loaded) return
    const map = mapRef.current?.getMap()
    if (!map) return
    const nextScope = viewportScope
    const previous = heldScope.current
    heldScope.current = nextScope
    if (previous !== nextScope) {
      animateTo(map, nextScope)
      return
    }
    if (nextScope === 'schedule') {
      const frame = focusRef.current
      if (frame && appliedFocus.current !== frame.key) {
        appliedFocus.current = frame.key
        fitBox(map, frame.bounds, 0, 80, 13)
      }
    }
  }, [loaded, viewportScope, focus])

  function flyToSpot(map: MaplibreMap) {
    const target = flyRef.current
    if (!target || flown.current === target.token) return
    flown.current = target.token
    map.easeTo({
      center: [target.lng, target.lat],
      zoom: Math.max(map.getZoom(), 12),
    })
  }

  function spotsBox() {
    return boundsForPoints(spotsRef.current)
  }

  function animateTo(map: MaplibreMap, scope: ViewportScope) {
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    const duration = viewportTransitionDuration(reduced)
    const token = ++transitionToken.current
    gestureScope.current = null
    suppressMove.current = true
    map.stop()
    suppressMove.current = false
    const finish = () => {
      if (transitionToken.current !== token) return
      transitionToken.current = 0
      if (scopeRef.current !== scope) return
      commitViewport(map, scope)
    }
    map.once('moveend', finish)
    if (scope === 'board') {
      const stored = storageKeyRef.current
        ? readStoredViewport(storageKeyRef.current)
        : null
      if (stored) {
        map.easeTo({
          center: [stored.lng, stored.lat],
          zoom: stored.zoom,
          duration,
        })
      } else {
        fitBox(map, spotsBox() ?? bboxRef.current, duration, 48, spotFitMaxZoom)
      }
    } else {
      const frame = focusRef.current
      if (frame) {
        appliedFocus.current = frame.key
        fitBox(map, frame.bounds, duration, 80, 13)
      } else {
        appliedFocus.current = null
        fitBox(map, spotsBox() ?? bboxRef.current, duration, 48, spotFitMaxZoom)
      }
    }
    if (duration === 0) finish()
  }

  function commitViewport(map: MaplibreMap, eventScope: ViewportScope) {
    if (!alive.current) return
    const center = map.getCenter()
    const zoom = map.getZoom()
    const next = map.getBounds()
    const bounds = {
      minLng: next.getWest(),
      minLat: next.getSouth(),
      maxLng: next.getEast(),
      maxLat: next.getNorth(),
    }
    setCamera({ zoom, bounds })
    const decision = rememberViewport({
      eventScope,
      activeScope: scopeRef.current,
      view: { lng: center.lng, lat: center.lat, zoom },
      pathname: window.location.pathname,
      search: window.location.search,
    })
    if (!decision) return
    onViewportRef.current?.(bounds)
    if (decision.persistBoard && storageKeyRef.current) {
      writeStoredViewport(storageKeyRef.current, decision.view)
    }
    if (window.location.hash !== decision.hash) {
      const url = decision.url
      window.history.replaceState(window.history.state, '', url)
    }
  }

  // Handled in the capture phase and kept from MapLibre: react-map-gl always
  // listens for `contextmenu`, which makes MapLibre cancel the browser menu
  // everywhere, and its touch long-press would fire this too. A touch event
  // is left to MapLibre as before; a mouse right-click opens the browser menu
  // unless it started a spot.
  function handleContextMenu(event: React.MouseEvent<HTMLDivElement>) {
    if ((event.nativeEvent as PointerEvent).pointerType === 'touch') return
    const target = event.target
    if (!(target instanceof Element)) return
    if (!target.closest('.maplibregl-canvas-container')) return
    event.stopPropagation()
    if (target.closest('button, .maplibregl-marker')) {
      event.preventDefault()
      return
    }
    const map = mapRef.current?.getMap()
    if (!map || !contextPlaceRef.current) return
    const box = map.getCanvas().getBoundingClientRect()
    const point = map.unproject([
      event.clientX - box.left,
      event.clientY - box.top,
    ])
    if (contextPlaceRef.current(point.lng, point.lat)) event.preventDefault()
  }

  function withMap(run: (map: MaplibreMap) => void) {
    const map = mapRef.current?.getMap()
    if (map) run(map)
  }

  return (
    <div
      ref={containerRef}
      className="absolute inset-0"
      style={{ backgroundColor: land }}
      role="region"
      aria-label={t('board.map')}
      onContextMenuCapture={handleContextMenu}
    >
      <Map
        key={`${attempt}-${locale}-${dark ? 'dark' : 'light'}`}
        ref={mapRef}
        mapStyle={style}
        attributionControl={false}
        maxBounds={maxBounds}
        initialViewState={
          initialView
            ? {
                longitude: initialView.lng,
                latitude: initialView.lat,
                zoom: initialView.zoom,
              }
            : {
                bounds: [
                  [openingBox.minLng, openingBox.minLat],
                  [openingBox.maxLng, openingBox.maxLat],
                ],
                fitBoundsOptions: {
                  padding: 48,
                  ...(openingBox !== bbox ? { maxZoom: spotFitMaxZoom } : {}),
                },
              }
        }
        style={{ width: '100%', height: '100%', background: land }}
        cursor={placing ? 'crosshair' : undefined}
        onLoad={(event) => {
          const map = event.target
          // Fit before the map is published, so nothing moves it first.
          const box = fitted.current ? null : boundsForPoints(spotsRef.current)
          if (box) fitBox(map, box, 0, 48, spotFitMaxZoom)
          // The fit is for the first view only; spots that arrive later never move the map.
          fitted.current = true
          ;(window as BoardWindow).__tripboardMap = map
          if (tileFailedMap.current !== map) loadedMap.current = map
          // A worker error of an older instance must not stay over this map.
          if (workerFailedMap.current !== map) {
            setProblem((current) => (current === 'worker' ? null : current))
          }
          setLoaded(true)
          if (scopeRef.current === openingScope.current) {
            commitViewport(map, scopeRef.current)
          }
          flyToSpot(map)
        }}
        onMoveStart={(event) => {
          if (event.originalEvent) gestureScope.current = scopeRef.current
        }}
        onMoveEnd={(event) => {
          if (suppressMove.current) return
          if (transitionToken.current !== 0) return
          const eventScope = gestureScope.current ?? scopeRef.current
          gestureScope.current = null
          commitViewport(event.target, eventScope)
        }}
        onClick={(event) => {
          if (!placing || !onPlace) return
          const target = event.originalEvent.target
          if (target instanceof Element && target.closest('button')) return
          onPlace(event.lngLat.lng, event.lngLat.lat)
        }}
        onError={(event) => {
          // Not mapRef: on WebKit the first errors come before it is set.
          const map = event.target
          const instanceLoaded = loadedMap.current === map
          if (!instanceLoaded && isTileFailure(event.error)) {
            tileFailedMap.current = map
          }
          if (isWorkerStartFailure(event.error, instanceLoaded)) {
            workerFailedMap.current = map
            // Every map makes an RTL plugin object, which takes the shared
            // worker pool under the global dispatcher and never lets go, so
            // the dead worker would serve every later map. This app uses no
            // RTL plugin or custom protocol, the only users of that dispatcher.
            getGlobalDispatcher().remove()
          }
          setProblem((current) =>
            nextProblem(current, event.error, instanceLoaded),
          )
        }}
      >
        {clustered.map((item) =>
          item.kind === 'cluster' ? (
            <Marker
              key={`cluster-${item.id}`}
              longitude={item.lng}
              latitude={item.lat}
              anchor="center"
            >
              <button
                type="button"
                className={cn(
                  hoverClass.cluster,
                  'inline-flex size-10 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground shadow-panel',
                )}
                data-testid="cluster"
                aria-label={t('board.cluster', { count: item.count })}
                onClick={() => {
                  withMap((map) => {
                    map.easeTo({
                      center: [item.lng, item.lat],
                      zoom: Math.min(map.getZoom() + 2, 16),
                    })
                  })
                }}
              >
                {item.count}
              </button>
            </Marker>
          ) : (
            <Marker
              key={item.spot.id}
              longitude={item.spot.lng}
              latitude={item.spot.lat}
              anchor="center"
              ref={(marker) => {
                // R-46-05: pins of spots without a dated visit are faded (styles.css;
                // MapLibre rewrites the marker's inline opacity on every update).
                const element = marker?.getElement()
                if (!element) return
                if (plan) element.setAttribute('data-undated', 'true')
                else element.removeAttribute('data-undated')
              }}
              style={{
                zIndex:
                  item.spot.id === selectedId ||
                  highlightIds.includes(item.spot.id)
                    ? 3
                    : item.spot.id === hoverId
                      ? 2
                      : 1,
              }}
            >
              <Pin
                category={item.spot.category}
                kinds={item.spot.kinds}
                filled={item.spot.category === 'home' && item.spot.primary}
                unread={item.spot.unread}
                label={
                  item.spot.kinds.length > 0
                    ? t('kinds.pinLabel', {
                        title: item.spot.title,
                        kinds: kindNamesText(t, item.spot.kinds),
                      })
                    : item.spot.title
                }
                selected={
                  item.spot.id === selectedId ||
                  highlightIds.includes(item.spot.id)
                }
                hover={item.spot.id === hoverId}
                testId={`pin-${item.spot.id}`}
                onClick={() => onSelect(item.spot.id)}
                onMouseEnter={() => onHover(item.spot.id)}
                onMouseLeave={() => onHover(null)}
              />
            </Marker>
          ),
        )}
        {plan ? (
          <PlanLayer
            plan={plan}
            dark={dark}
            cards={wide && dayCards}
            onPlanStop={planStop}
            onFocusDay={focusDay}
          />
        ) : null}
        {photos ? (
          <PhotoLayer
            photos={photos}
            bounds={camera.bounds}
            zoom={camera.zoom}
            onPhoto={photoClick}
            onPhotoMove={photoMove}
            onZoomTo={zoomTo}
          />
        ) : null}
        {draft ? (
          <Marker
            longitude={draft.lng}
            latitude={draft.lat}
            anchor="center"
            draggable
            onDragEnd={(event) =>
              onDraftMove?.(event.lngLat.lng, event.lngLat.lat)
            }
          >
            <Pin
              category={draft.category}
              kinds={draft.kinds}
              filled={draft.filled}
              label={t('board.draftPin')}
              selected
              testId="draft-pin"
            />
          </Marker>
        ) : null}
      </Map>
      {plan ? (
        <PlanOverlay
          plan={plan}
          wide={wide}
          cards={dayCards}
          onCards={setDayCards}
        />
      ) : null}
      {problem ? (
        <div
          role="status"
          data-testid="tile-error"
          className="absolute inset-x-4 top-4 z-10 flex items-center justify-between gap-3 rounded-card border border-border bg-card px-4 py-3 shadow-panel"
        >
          <p>
            {t(problem === 'worker' ? 'board.workerError' : 'board.tileError')}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setProblem(null)
              setAttempt((value) => value + 1)
            }}
          >
            {t('state.retry')}
          </Button>
        </div>
      ) : null}
      <div className="absolute right-3 bottom-3 z-10 flex flex-col gap-1">
        <Button
          variant="outline"
          className="size-11 px-0"
          aria-label={t('board.zoomIn')}
          onClick={() => withMap((map) => map.zoomIn())}
        >
          <Plus aria-hidden="true" className="size-4" />
        </Button>
        <Button
          variant="outline"
          className="size-11 px-0"
          aria-label={t('board.zoomOut')}
          onClick={() => withMap((map) => map.zoomOut())}
        >
          <Minus aria-hidden="true" className="size-4" />
        </Button>
        <Button
          variant="outline"
          className="size-11 px-0"
          aria-label={t('board.locate')}
          onClick={() => {
            if (!navigator.geolocation) return
            navigator.geolocation.getCurrentPosition((position) => {
              withMap((map) => {
                map.easeTo({
                  center: [position.coords.longitude, position.coords.latitude],
                  zoom: Math.max(map.getZoom(), 12),
                })
              })
            })
          }}
        >
          <LocateFixed aria-hidden="true" className="size-4" />
        </Button>
      </div>
      <p className="absolute bottom-2 left-3 z-10 m-0 rounded bg-card/90 px-1.5 py-0.5 text-[11px] text-muted">
        <a
          href="https://openfreemap.org/"
          target="_blank"
          rel="noopener noreferrer"
          className={cn(hoverClass.link, 'text-foreground underline')}
        >
          {t('board.attributionOfm')}
        </a>
        {separator}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          className={cn(hoverClass.link, 'text-foreground underline')}
        >
          {t('board.attributionOsm')}
        </a>
      </p>
    </div>
  )
}

function fitBox(
  map: MaplibreMap,
  bounds: LngLatBounds,
  duration: number,
  padding: number,
  maxZoom?: number,
) {
  map.fitBounds(
    [
      [bounds.minLng, bounds.minLat],
      [bounds.maxLng, bounds.maxLat],
    ],
    { padding, ...(maxZoom != null ? { maxZoom } : {}), duration },
  )
}
