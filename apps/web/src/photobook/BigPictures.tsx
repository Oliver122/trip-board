import { ImageIcon, Maximize } from 'lucide-react'
import { LngLat, type Map as MaplibreMap } from 'maplibre-gl'
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ErrorState, LoadingState } from '../components/states'
import { Button } from '../components/ui/button'
import { hoverClass } from '../components/ui/hover'
import { formatSize } from '../images/format'
import { phoneQuery, useMediaQuery } from '../lib/media'
import { cn } from '../lib/utils'
import type { LngLatBounds } from '../map/bounds'
import type { MapPicture, PictureScene } from '../trips/trip-context'
import {
  cellOf,
  constrainLat,
  fitPhotos,
  halfStep,
  pictureSize,
  stackPhotos,
} from './stacks'

/** The white border of a photo (R-57-04). */
const border = 4
/** Photos behind the first one of a stack, and how they are turned. */
const behindAngles = [4, -4]
const fitDuration = 500
/** Room for the zoom buttons on the right and the attribution below. */
const edges = { left: 8, right: 64, bottom: 36, gap: 8 }
/** The phone's *Book* button floats over the lower end of the map. */
const phoneBottom = 116

const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

const mapSize = (map: MaplibreMap) => {
  const { clientWidth, clientHeight } = map.getContainer()
  return { width: clientWidth, height: clientHeight }
}

/** The photo's box with its border: uncropped, the longer side is `size`. */
function boxOf(photo: MapPicture, size: number) {
  const scale = size / Math.max(photo.width, photo.height)
  return {
    width: photo.width * scale + 2 * border,
    height: photo.height * scale + 2 * border,
  }
}

/**
 * The big pictures mode of the photobook: every placed photo as a large
 * picture on the map, photos of one place as a stack (step 57).
 */
export function BigPictures({
  map,
  bbox,
  scene,
  onOpen,
  onLoadAll,
  onRetry,
  onBack,
}: {
  map: MaplibreMap
  /** The trip region, shown when no photo has a place. */
  bbox: LngLatBounds
  /** Null until the page has published it. */
  scene: PictureScene | null
  /** A card opens with its id, a stack with those of all its photos. */
  onOpen: (ids: string[]) => void
  onLoadAll: () => void
  onRetry: () => void
  onBack: () => void
}) {
  const { t, i18n } = useTranslation()
  const phone = useMediaQuery(phoneQuery)
  const bar = useRef<HTMLDivElement>(null)
  const photos = useMemo(() => scene?.photos ?? [], [scene?.photos])
  const status = scene?.status ?? 'loading'
  const ready = status === 'ready'
  const unplaced = scene?.unplaced ?? 0
  const held = photos.filter((photo) => photo.src === null)

  useFreeMap(map)

  const showAll = useCallback(() => {
    const { width, height } = mapSize(map)
    const duration = reducedMotion() ? 0 : fitDuration
    const view = fitPhotos(photos, { width, height }, pictureSize(width), {
      top: (bar.current?.offsetHeight ?? 0) + 2 * edges.gap,
      right: edges.right,
      bottom: phone ? phoneBottom : edges.bottom,
      left: edges.left,
    })
    // Pictures only keep clear of each other with north up.
    const camera = { bearing: 0, pitch: 0, duration }
    if (view) {
      map.setMinZoom(Math.min(0, view.zoom))
      map.easeTo({ center: [view.lng, view.lat], zoom: view.zoom, ...camera })
    } else {
      map.fitBounds(
        [
          [bbox.minLng, bbox.minLat],
          [bbox.maxLng, bbox.maxLat],
        ],
        { padding: 48, ...camera },
      )
    }
  }, [bbox, map, phone, photos])

  // Once per opening, and again for a map that was made anew (theme, retry).
  const fitted = useRef<MaplibreMap | null>(null)
  useLayoutEffect(() => {
    if (!ready || fitted.current === map) return
    fitted.current = map
    // The map has only now got its place on the page.
    map.resize()
    showAll()
  }, [map, ready, showAll])
  // Without the mode the map keeps its own limits, which may have moved this
  // view: freed again (React's StrictMode does that), it is fitted again.
  useLayoutEffect(
    () => () => {
      fitted.current = null
    },
    [map],
  )

  return (
    <>
      {createPortal(
        <Pictures map={map} photos={photos} onOpen={onOpen} />,
        map.getCanvasContainer(),
      )}
      <div className="pointer-events-none absolute inset-0 z-[5] flex flex-col">
        <div
          ref={bar}
          className="flex shrink-0 items-start justify-end gap-2 px-2 pt-2 *:pointer-events-auto"
        >
          {ready && unplaced > 0 ? (
            <p
              data-testid="pictures-unplaced"
              className="m-0 mr-auto flex min-h-11 min-w-0 items-center rounded-[8px] border border-border bg-card px-3 py-1 text-sm"
            >
              {t('photobook.pictures.unplaced', { count: unplaced })}
            </p>
          ) : null}
          {held.length > 0 ? (
            <Button
              variant="outline"
              data-testid="pictures-load-all"
              onClick={onLoadAll}
            >
              {t('lowData.loadAll', {
                size: formatSize(
                  held.reduce((sum, photo) => sum + photo.bytes, 0),
                  i18n.language,
                ),
              })}
            </Button>
          ) : null}
          {photos.length > 0 ? (
            <Button
              variant="outline"
              size={phone ? 'icon' : 'default'}
              data-testid="pictures-show-all"
              aria-label={phone ? t('photobook.pictures.showAll') : undefined}
              onClick={showAll}
            >
              <Maximize aria-hidden="true" className="size-4" />
              {phone ? null : t('photobook.pictures.showAll')}
            </Button>
          ) : null}
        </div>
        {status !== 'ready' || photos.length === 0 ? (
          <div className="grid min-h-0 flex-1 place-items-center p-4">
            <div className="pointer-events-auto max-w-sm rounded-card border border-border bg-card p-4 text-center shadow-panel">
              {status === 'loading' ? <LoadingState /> : null}
              {status === 'error' ? (
                <ErrorState
                  message={t('photobook.loadError')}
                  retry={onRetry}
                />
              ) : null}
              {status === 'ready' ? (
                <div data-testid="pictures-empty" className="space-y-3">
                  <p className="m-0 font-semibold">
                    {t('photobook.pictures.empty')}
                  </p>
                  <Button data-testid="pictures-back" onClick={onBack}>
                    {t('photobook.pictures.back')}
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </>
  )
}

/** While the mode is open the world may be smaller than the map, north up. */
function useFreeMap(map: MaplibreMap) {
  useLayoutEffect(() => {
    const rotated = map.dragRotate.isEnabled()
    const tilted = map.touchPitch.isEnabled()
    const minZoom = map.getMinZoom()
    map.setMinZoom(0)
    map.dragRotate.disable()
    map.touchPitch.disable()
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    map.setTransformConstrain((center, wanted) => {
      const zoom = Math.max(
        map.getMinZoom(),
        Math.min(map.getMaxZoom(), wanted),
      )
      const lat = constrainLat(center.lat, zoom, mapSize(map).height)
      return { center: new LngLat(center.lng, lat), zoom }
    })
    return () => {
      map.setTransformConstrain(null)
      map.setMinZoom(minZoom)
      if (rotated) map.dragRotate.enable()
      if (tilted) map.touchPitch.enable()
      map.touchZoomRotate.enableRotation()
      map.keyboard.enableRotation()
    }
  }, [map])
}

/**
 * The cards and stacks. No MapLibre markers: those come into the page in the
 * order they are made, and these are reached with Tab in book order (R-57-07).
 */
function Pictures({
  map,
  photos,
  onOpen,
}: {
  map: MaplibreMap
  photos: MapPicture[]
  onOpen: (ids: string[]) => void
}) {
  const [zoom, setZoom] = useState(() => halfStep(map.getZoom()))
  const [size, setSize] = useState(() => pictureSize(mapSize(map).width))
  const [drawn, setDrawn] = useState<ReadonlySet<string>>(new Set())
  const root = useRef<HTMLDivElement>(null)
  const items = useMemo(
    () =>
      stackPhotos(photos, zoom, size).map((stack) => {
        const [first] = stack.photos
        const cell = cellOf(size)
        const box = boxOf(first, size)
        return {
          ...stack,
          first,
          box,
          // What it covers, for leaving out what is off the map (R-57-08).
          reach: stack.photos.length > 1 ? { width: cell, height: cell } : box,
        }
      }),
    [photos, size, zoom],
  )

  const sync = useCallback(() => {
    const { width, height } = mapSize(map)
    setZoom(halfStep(map.getZoom()))
    setSize(pictureSize(width))
    const middle = map.getCenter().lng
    const visible = new Set<string>()
    for (const { first, reach } of items) {
      // The copy of the world next to the middle of the map.
      const lng = first.lng + 360 * Math.round((middle - first.lng) / 360)
      const { x, y } = map.project([lng, first.lat])
      if (
        x + reach.width / 2 > 0 &&
        x - reach.width / 2 < width &&
        y + reach.height / 2 > 0 &&
        y - reach.height / 2 < height
      ) {
        visible.add(first.id)
      }
      const element = root.current?.querySelector<HTMLElement>(
        `[data-picture="${first.id}"]`,
      )
      if (element) {
        element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`
      }
    }
    setDrawn((current) =>
      current.size === visible.size &&
      [...visible].every((id) => current.has(id))
        ? current
        : visible,
    )
  }, [items, map])

  // Before the paint, also for what the last render has added.
  useLayoutEffect(sync, [sync, drawn])
  useLayoutEffect(() => {
    map.on('move', sync)
    map.on('resize', sync)
    return () => {
      map.off('move', sync)
      map.off('resize', sync)
    }
  }, [map, sync])

  return (
    <div
      ref={root}
      data-testid="pictures"
      className="pointer-events-none absolute top-0 left-0 z-[1]"
    >
      {items
        .filter((item) => drawn.has(item.first.id))
        .map(({ photos: members, first, box }) => (
          <Picture
            key={first.id}
            photos={members}
            style={box}
            onOpen={onOpen}
          />
        ))}
    </div>
  )
}

function Picture({
  photos,
  style,
  onOpen,
}: {
  photos: [MapPicture, ...MapPicture[]]
  style: CSSProperties
  onOpen: (ids: string[]) => void
}) {
  const { t, i18n } = useTranslation()
  const [first, ...others] = photos
  const stacked = others.length > 0
  const ids = photos.map((photo) => photo.id)
  const label = stacked
    ? t('photobook.pictures.stack', {
        count: photos.length,
        place: first.place,
      })
    : first.label
  const name = first.src
    ? label
    : `${label}, ${formatSize(first.bytes, i18n.language)}`
  return (
    <button
      type="button"
      data-testid={stacked ? 'picture-stack' : 'picture-card'}
      data-picture={first.id}
      // The page finds the picture of the last viewed photo by this.
      data-pictures={ids.join(' ')}
      className={cn(
        hoverClass.pin,
        // A thin panorama is still 44 px to tap.
        'pointer-events-auto absolute top-0 left-0 grid place-items-center border-0 bg-transparent p-0 before:absolute before:top-1/2 before:left-1/2 before:size-full before:min-h-11 before:min-w-11 before:-translate-1/2 focus-visible:z-[1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground motion-safe:transition-opacity motion-safe:duration-200 motion-safe:starting:opacity-0',
      )}
      style={style}
      onClick={() => onOpen(ids)}
    >
      {/* No aria-label: the size that a placeholder shows is part of the name. */}
      <span className="sr-only">{name}</span>
      {others
        .slice(0, behindAngles.length)
        .map((photo, index) => (
          <Print key={photo.id} photo={photo} angle={behindAngles[index]} />
        ))
        .reverse()}
      <Print photo={first} />
      {stacked ? (
        <span
          data-testid="picture-count"
          aria-hidden="true"
          className="absolute -top-2 -right-2 inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-accent px-2 text-sm font-semibold text-accent-foreground shadow-panel"
        >
          {photos.length}
        </span>
      ) : null}
    </button>
  )
}

/** One photo with its white border. Behind the first one only edges show. */
function Print({ photo, angle }: { photo: MapPicture; angle?: number }) {
  const { i18n } = useTranslation()
  const behind = angle !== undefined
  return (
    <span
      data-testid={photo.src ? 'picture-print' : 'photo-placeholder'}
      className="absolute inset-0 overflow-hidden border-4 border-white bg-card shadow-panel"
      style={behind ? { rotate: `${angle}deg` } : undefined}
    >
      {photo.src ? (
        <img
          src={photo.src}
          alt=""
          draggable={false}
          decoding="async"
          className={cn(
            'block size-full',
            behind ? 'object-cover' : 'object-contain',
          )}
        />
      ) : behind ? null : (
        <span className="flex size-full flex-col items-center justify-center gap-0.5 text-xs text-muted">
          <ImageIcon aria-hidden="true" className="size-5 shrink-0" />
          <span aria-hidden="true">
            {formatSize(photo.bytes, i18n.language)}
          </span>
        </span>
      )}
    </span>
  )
}
