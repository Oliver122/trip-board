/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveDataSaver } from '../lib/data-saver'
import {
  PrefetchedUrls,
  startTilePrefetch,
  type PrefetchMap,
} from './tile-prefetch-controller'

const mocked = vi.hoisted(() => ({
  tiles: Array.from({ length: 10 }, (_, x) => ({ z: 11, x, y: 7 })),
}))
vi.mock('./tile-prefetch', () => ({ zoomOutTiles: () => mocked.tiles }))

const template = 'https://tiles.example/planet/v1/{z}/{x}/{y}.pbf'
const urls = mocked.tiles.map(
  ({ z, x, y }) => `https://tiles.example/planet/v1/${z}/${x}/${y}.pbf`,
)

function stubMap() {
  const listeners = new Map<string, Set<() => void>>()
  const state = {
    zoom: 12,
    minZoom: 2,
    source: { tiles: [template] as string[] | undefined, minzoom: 0 },
  }
  const map: PrefetchMap = {
    on: (type, listener) => {
      const set = listeners.get(type) ?? new Set()
      listeners.set(type, set.add(listener))
    },
    off: (type, listener) => listeners.get(type)?.delete(listener),
    getSource: () => state.source,
    getCenter: () => ({ lng: 135.75, lat: 35 }),
    getZoom: () => state.zoom,
    getMinZoom: () => state.minZoom,
    getMaxBounds: () => null,
    getContainer: () => ({ clientWidth: 1280, clientHeight: 800 }),
  }
  const emit = (type: string) => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener()
  }
  return { map, state, emit }
}

type Call = {
  url: string
  init: RequestInit & { priority?: string }
  respond: (status?: number) => void
  reject: () => void
}

function stubFetch() {
  const calls: Call[] = []
  let running = 0
  let most = 0
  const fetch = vi.fn(
    (input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        running += 1
        most = Math.max(most, running)
        let done = false
        const settle = (finish: () => void) => {
          if (done) return
          done = true
          running -= 1
          finish()
        }
        const fail = () => settle(() => reject(new Error('failed')))
        init?.signal?.addEventListener('abort', fail)
        calls.push({
          url: String(input),
          init: init ?? {},
          respond: (status = 200) =>
            settle(() => resolve(new Response('tile', { status }))),
          reject: fail,
        })
      }),
  )
  return { fetch, calls, most: () => most }
}

function stubDocument() {
  const doc = new EventTarget() as EventTarget & { visibilityState: string }
  doc.visibilityState = 'visible'
  return doc
}

function setup(isPaused: () => boolean = () => false) {
  const stub = stubMap()
  const network = stubFetch()
  const doc = stubDocument()
  const seen = new PrefetchedUrls()
  const controller = startTilePrefetch(stub.map, {
    isPaused,
    fetch: network.fetch,
    seen,
    doc: doc as unknown as Document,
  })
  return { ...stub, ...network, doc, seen, controller }
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** Answers every request until no new one starts. */
async function answerAll(calls: Call[]) {
  for (let i = 0; i < calls.length; i += 1) {
    calls[i].respond()
    await tick(0)
  }
}

const consoleMethods = ['log', 'info', 'warn', 'error', 'debug'] as const
let consoleSpies: ReturnType<typeof vi.spyOn>[] = []

beforeEach(() => {
  vi.useFakeTimers()
  consoleSpies = consoleMethods.map((name) => vi.spyOn(console, name))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('startTilePrefetch', () => {
  it('T-61-02 fetches the tiles 800 ms after idle, at most 4 at a time', async () => {
    const t = setup()
    t.emit('idle')
    await tick(799)
    expect(t.fetch).not.toHaveBeenCalled()
    await tick(1)
    expect(t.calls.map((call) => call.url)).toEqual(urls.slice(0, 4))
    for (const call of t.calls) {
      expect(call.init).toMatchObject({
        mode: 'cors',
        credentials: 'same-origin',
        priority: 'low',
      })
    }
    // Another idle during the run does not add to the 4.
    t.emit('idle')
    await tick(800)
    expect(t.calls).toHaveLength(4)
    await answerAll(t.calls)
    expect(t.calls.map((call) => call.url)).toEqual(urls)
    expect(t.most()).toBe(4)
  })

  it('T-61-02 fetches nothing while the source has no tiles', async () => {
    const t = setup()
    t.state.source.tiles = undefined
    t.emit('idle')
    await tick(800)
    expect(t.fetch).not.toHaveBeenCalled()
  })

  it('T-61-02 fetches nothing after a movestart or zoomstart within the wait', async () => {
    const t = setup()
    for (const event of ['movestart', 'zoomstart']) {
      t.emit('idle')
      await tick(500)
      t.emit(event)
      await tick(1000)
    }
    expect(t.fetch).not.toHaveBeenCalled()
  })

  it('T-61-02 aborts the running requests on movestart and goes on at the next idle', async () => {
    const t = setup()
    t.emit('idle')
    await tick(800)
    t.emit('movestart')
    await tick(0)
    expect(t.calls).toHaveLength(4)
    expect(t.calls.every((call) => call.init.signal?.aborted)).toBe(true)
    t.emit('idle')
    await tick(800)
    expect(t.calls.slice(4).map((call) => call.url)).toEqual(urls.slice(0, 4))
  })

  it.each(['movestart', 'zoomstart', 'pause'])(
    'T-61-02 warms tiles aborted by %s at the next idle, but no failed ones',
    async (cause) => {
      const t = setup()
      t.emit('idle')
      await tick(800)
      t.calls[0].respond(404)
      t.calls[1].reject()
      await tick(0)
      // Running now: the tiles 2 to 5.
      if (cause === 'pause') {
        t.controller.setPaused(true)
        t.controller.setPaused(false)
      } else t.emit(cause)
      await tick(0)
      const before = t.calls.length
      t.emit('idle')
      await tick(800)
      await answerAll(t.calls)
      expect(t.calls.slice(before).map((call) => call.url)).toEqual(
        urls.slice(2),
      )
    },
  )

  it('T-61-02 aborts and unsubscribes when the map is removed', async () => {
    const t = setup()
    t.emit('idle')
    await tick(800)
    t.emit('remove')
    expect(t.calls.every((call) => call.init.signal?.aborted)).toBe(true)
    t.emit('idle')
    await tick(800)
    expect(t.calls).toHaveLength(4)
  })

  it('T-61-02 fetches nothing new on a second idle at the same view', async () => {
    const t = setup()
    t.emit('idle')
    await tick(800)
    await answerAll(t.calls)
    t.emit('idle')
    await tick(800)
    expect(t.calls).toHaveLength(urls.length)
  })

  it('T-61-02 logs nothing for a 404 or a rejection and goes on', async () => {
    const t = setup()
    t.emit('idle')
    await tick(800)
    t.calls[0].respond(404)
    t.calls[1].reject()
    await tick(0)
    await answerAll(t.calls)
    expect(t.calls.map((call) => call.url)).toEqual(urls)
    for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled()
  })

  it('T-61-02 schedules at the start when the map had already settled', async () => {
    const stub = stubMap()
    const network = stubFetch()
    startTilePrefetch(
      { ...stub.map, loaded: () => true, isMoving: () => false },
      {
        isPaused: () => false,
        fetch: network.fetch,
        seen: new PrefetchedUrls(),
      },
    ).setPaused(false)
    await tick(800)
    expect(network.calls).toHaveLength(4)
  })

  it('T-61-02 keeps at most 2,000 URLs, oldest dropped first', () => {
    const seen = new PrefetchedUrls()
    for (let i = 0; i <= 2000; i += 1) seen.add(`u${i}`)
    expect(seen.size).toBe(2000)
    expect(seen.has('u0')).toBe(false)
    expect(seen.has('u1')).toBe(true)
    expect(seen.has('u2000')).toBe(true)
  })

  it('T-61-03 fetches nothing with low data on or auto with saveData', async () => {
    for (const on of [
      resolveDataSaver('on', null),
      resolveDataSaver('auto', { saveData: true }),
    ]) {
      const t = setup(() => on)
      t.emit('idle')
      await tick(800)
      expect(t.fetch).not.toHaveBeenCalled()
    }
  })

  it('T-61-03 fetches nothing while the document is hidden and aborts when it gets hidden', async () => {
    const t = setup()
    t.doc.visibilityState = 'hidden'
    t.emit('idle')
    await tick(800)
    expect(t.fetch).not.toHaveBeenCalled()
    t.doc.visibilityState = 'visible'
    t.emit('idle')
    await tick(800)
    t.doc.visibilityState = 'hidden'
    t.doc.dispatchEvent(new Event('visibilitychange'))
    expect(t.calls).toHaveLength(4)
    expect(t.calls.every((call) => call.init.signal?.aborted)).toBe(true)
  })

  it('T-61-03 fetches nothing at minZoom or the source minzoom', async () => {
    const t = setup()
    t.state.zoom = 2
    t.emit('idle')
    await tick(800)
    t.state.zoom = 5
    t.state.source.minzoom = 5
    t.emit('idle')
    await tick(800)
    expect(t.fetch).not.toHaveBeenCalled()
  })

  it('T-61-03 aborts when paused and starts nothing until the next idle', async () => {
    let lowData = false
    const t = setup(() => lowData)
    t.emit('idle')
    await tick(800)
    lowData = true
    t.controller.setPaused(true)
    expect(t.calls.every((call) => call.init.signal?.aborted)).toBe(true)
    lowData = false
    t.controller.setPaused(false)
    await tick(5000)
    expect(t.calls).toHaveLength(4)
    t.emit('idle')
    await tick(800)
    expect(t.calls).toHaveLength(8)
  })
})

describe('useTilePrefetch', () => {
  async function mount(stored: string, hidden = false, saveData = false) {
    vi.resetModules()
    const items = new Map([['dataSaver', stored]])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
    })
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { saveData },
    })
    const network = stubFetch()
    vi.stubGlobal('fetch', network.fetch)
    const stub = stubMap()
    const { useTilePrefetch } = await import('./tile-prefetch-controller')
    const { useDataSaver } = await import('../lib/data-saver')
    const hook = renderHook(
      (props: { hidden: boolean }) => {
        useTilePrefetch(stub.map as unknown as MaplibreMap, props.hidden)
        return useDataSaver()
      },
      { initialProps: { hidden } },
    )
    const idle = async () => {
      stub.emit('idle')
      await tick(800)
    }
    return { ...network, hook, idle }
  }

  it.each([
    ['low data on', 'on', false, false],
    ['auto with saveData', 'auto', false, true],
    ['the map marked hidden', 'off', true, false],
  ])(
    'T-61-03 fetches nothing with %s',
    async (_name, stored, hidden, saveData) => {
      const t = await mount(stored, hidden, saveData)
      await t.idle()
      expect(t.fetch).not.toHaveBeenCalled()
    },
  )

  it('T-61-03 aborts when low data is switched on and waits for idle after it is off', async () => {
    const t = await mount('off')
    await t.idle()
    expect(t.calls).toHaveLength(4)
    act(() => t.hook.result.current.setSetting('on'))
    expect(t.calls.every((call) => call.init.signal?.aborted)).toBe(true)
    act(() => t.hook.result.current.setSetting('off'))
    await tick(5000)
    expect(t.calls).toHaveLength(4)
    await t.idle()
    expect(t.calls).toHaveLength(8)
  })

  it('T-61-03 aborts when the map gets hidden and on unmount', async () => {
    const t = await mount('off')
    await t.idle()
    t.hook.rerender({ hidden: true })
    expect(t.calls.every((call) => call.init.signal?.aborted)).toBe(true)
    t.hook.rerender({ hidden: false })
    await t.idle()
    t.hook.unmount()
    expect(t.calls.every((call) => call.init.signal?.aborted)).toBe(true)
  })
})
