/**
 * Step 61 (R-61-02..05): once the map has settled, fetches the tiles of
 * `zoomOutTiles` into the browser's HTTP cache. It only listens to the map and
 * reads from it; the camera, style, sources and layers are never touched.
 */

import type { Map as MaplibreMap } from 'maplibre-gl'
import { useEffect, useRef } from 'react'
import { fetchTile } from '../api/tile'
import { useDataSaver } from '../lib/data-saver'
import { zoomOutTiles } from './tile-prefetch'

const defaultSourceId = 'openmaptiles'
const defaultDelay = 800
const defaultConcurrency = 4
const seenLimit = 2000

type PrefetchEvent = 'idle' | 'movestart' | 'zoomstart' | 'remove'

/** The MapLibre map methods the prefetch uses. */
export type PrefetchMap = {
  on(type: PrefetchEvent, listener: () => void): unknown
  off(type: PrefetchEvent, listener: () => void): unknown
  getSource(id: string): unknown
  getCenter(): { lng: number; lat: number }
  getZoom(): number
  getMinZoom(): number
  getMaxBounds(): {
    getWest(): number
    getSouth(): number
    getEast(): number
    getNorth(): number
  } | null
  getContainer(): { clientWidth: number; clientHeight: number }
  /** Both optional: tell whether the map had settled before the start. */
  loaded?(): boolean
  isMoving?(): boolean
}

type VectorSourceLike = {
  tiles?: string[]
  tileSize?: number
  minzoom?: number
  maxzoom?: number
}

type LowPriorityInit = RequestInit & { priority?: 'low' }

/** The URLs already asked for, oldest dropped first (R-61-03). */
export class PrefetchedUrls {
  private readonly urls = new Set<string>()

  has(url: string): boolean {
    return this.urls.has(url)
  }

  add(url: string): void {
    this.urls.add(url)
    if (this.urls.size <= seenLimit) return
    const oldest = this.urls.values().next()
    if (!oldest.done) this.urls.delete(oldest.value)
  }

  delete(url: string): void {
    this.urls.delete(url)
  }

  get size(): number {
    return this.urls.size
  }
}

/** Shared for the page's life, so a remounted map does not fetch again. */
const pageSeen = new PrefetchedUrls()

/** One run: its own queue and abort signal, so an aborted run holds no slot. */
type Run = { controller: AbortController; queue: string[]; active: number }

export function startTilePrefetch(
  map: PrefetchMap,
  options: {
    isPaused: () => boolean
    sourceId?: string
    fetch?: typeof fetch
    delay?: number
    concurrency?: number
    seen?: PrefetchedUrls
    doc?: Document
  },
): { setPaused(paused: boolean): void; destroy(): void } {
  const {
    isPaused,
    sourceId = defaultSourceId,
    delay = defaultDelay,
    concurrency = defaultConcurrency,
    seen = pageSeen,
    doc = document,
  } = options
  const request = options.fetch ?? fetchTile
  let timer: ReturnType<typeof setTimeout> | null = null
  let run: Run | null = null
  let paused = false
  let destroyed = false

  function source(): VectorSourceLike | undefined {
    return map.getSource(sourceId) as VectorSourceLike | undefined
  }

  function blocked(): boolean {
    if (paused || isPaused() || doc.visibilityState === 'hidden') return true
    const zoom = map.getZoom()
    if (zoom <= map.getMinZoom()) return true
    const minzoom = source()?.minzoom
    return minzoom != null && zoom <= minzoom
  }

  function cancel() {
    if (timer != null) clearTimeout(timer)
    timer = null
    run?.controller.abort()
    run = null
  }

  async function load(url: string, signal: AbortSignal) {
    const init: LowPriorityInit = {
      mode: 'cors',
      credentials: 'same-origin',
      priority: 'low',
      signal,
    }
    let failed = false
    try {
      const response = await request(url, init)
      failed = !response.ok
      // The body has to arrive for the HTTP cache to keep the tile.
      await response.blob()
    } catch {
      // An aborted tile is wanted again at the next `idle`; a failed one is
      // not retried (R-61-03).
      if (signal.aborted && !failed) seen.delete(url)
      // MapLibre loads the tile itself when the camera gets there (R-61-05).
    }
  }

  function pump(current: Run) {
    while (current === run && current.active < concurrency) {
      const url = current.queue.shift()
      if (url == null) return
      if (seen.has(url)) continue
      seen.add(url)
      current.active += 1
      void load(url, current.controller.signal).then(() => {
        current.active -= 1
        pump(current)
      })
    }
  }

  function tileUrls(): string[] {
    const vector = source()
    const template = vector?.tiles?.[0]
    if (!vector || !template) return []
    const { clientWidth, clientHeight } = map.getContainer()
    const bounds = map.getMaxBounds()
    return zoomOutTiles({
      center: map.getCenter(),
      zoom: map.getZoom(),
      width: clientWidth,
      height: clientHeight,
      tileSize: vector.tileSize ?? 512,
      maxBounds: bounds
        ? [
            bounds.getWest(),
            bounds.getSouth(),
            bounds.getEast(),
            bounds.getNorth(),
          ]
        : null,
      minzoom: vector.minzoom ?? 0,
      maxzoom: vector.maxzoom ?? 22,
    }).map(({ z, x, y }) =>
      template
        .replace('{z}', String(z))
        .replace('{x}', String(x))
        .replace('{y}', String(y)),
    )
  }

  function start() {
    timer = null
    if (blocked()) return
    const queue = tileUrls()
    if (queue.length === 0) return
    // A run still going takes the new list, so the limit holds across idles.
    run ??= { controller: new AbortController(), queue: [], active: 0 }
    run.queue = queue
    pump(run)
  }

  function schedule() {
    if (timer != null) clearTimeout(timer)
    timer = null
    if (blocked()) return
    timer = setTimeout(start, delay)
  }

  function onVisibility() {
    if (doc.visibilityState === 'hidden') cancel()
  }

  function destroy() {
    if (destroyed) return
    destroyed = true
    cancel()
    map.off('idle', schedule)
    map.off('movestart', cancel)
    map.off('zoomstart', cancel)
    map.off('remove', destroy)
    doc.removeEventListener('visibilitychange', onVisibility)
  }

  map.on('idle', schedule)
  map.on('movestart', cancel)
  map.on('zoomstart', cancel)
  map.on('remove', destroy)
  doc.addEventListener('visibilitychange', onVisibility)
  // The first `idle` can fire right after `load`, before this subscription.
  if (map.loaded?.() && !map.isMoving?.()) schedule()

  return {
    setPaused(next) {
      paused = next
      if (next) cancel()
    },
    destroy,
  }
}

/** Runs the prefetch for `map`; low data and a hidden map stop it (R-61-04). */
export function useTilePrefetch(
  map: MaplibreMap | null,
  hidden: boolean,
): void {
  const lowData = useDataSaver().on
  const paused = lowData || hidden
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const controller = useRef<ReturnType<typeof startTilePrefetch> | null>(null)

  useEffect(() => {
    if (!map) return
    const started = startTilePrefetch(map, {
      isPaused: () => pausedRef.current,
    })
    controller.current = started
    return () => {
      started.destroy()
      controller.current = null
    }
  }, [map])

  useEffect(() => {
    controller.current?.setPaused(paused)
  }, [map, paused])
}
