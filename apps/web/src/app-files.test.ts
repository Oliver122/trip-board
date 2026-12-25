import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import type { Rollup } from 'vite'
import { describe, expect, it, vi } from 'vitest'
import { appFiles } from '../app-files'

// T-84-02: what the service worker keeps and answers, without a browser. The
// e2e test of the same ID runs the real worker on the production build.
const origin = 'https://trip.test'
const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')

type Handler = (event: Record<string, unknown>) => void

/** Runs `sw.js` with an in-memory cache and the given network. */
function worker(
  build: { core: string[]; trip: string[]; files: string[] },
  network: (path: string) => Response | Promise<Response>,
  stored = new Map<string, Response>(),
) {
  const handlers = new Map<string, Handler>()
  const key = (request: string | { url: string }) =>
    new URL(typeof request === 'string' ? request : request.url, origin)
      .pathname
  const fetchStub = vi.fn(async (request: string | { url: string }) =>
    network(key(request)),
  )
  const match = async (request: string | { url: string }) =>
    stored.get(key(request))?.clone()
  const cache = {
    match,
    add: async (path: string) => {
      stored.set(path, await fetchStub(path))
    },
    put: async (path: string, response: Response) => {
      stored.set(path, response)
    },
    keys: async () =>
      [...stored.keys()].map((path) => ({ url: origin + path })),
    delete: async (request: { url: string }) => stored.delete(key(request)),
  }
  runInNewContext(
    source.replace(
      'const build = { core: [], trip: [], files: [] }',
      `const build = ${JSON.stringify(build)}`,
    ),
    {
      self: {
        addEventListener: (type: string, run: Handler) =>
          handlers.set(type, run),
        skipWaiting: () => undefined,
        clients: { claim: async () => undefined },
        location: { origin },
      },
      caches: { open: async () => cache, match },
      fetch: fetchStub,
      Response,
      URL,
    },
  )
  return {
    stored,
    fetchStub,
    /** Dispatches an event and waits for its `waitUntil` promises. */
    run: async (type: string, data?: unknown) => {
      const waits: unknown[] = []
      handlers.get(type)!({ data, waitUntil: (p: unknown) => waits.push(p) })
      await Promise.all(waits)
    },
    /** The worker's answer, or null when it leaves the request alone. */
    get: async (
      path: string,
      init: { mode?: string; method?: string } = {},
    ) => {
      let answer: Promise<Response> | null = null
      const waits: unknown[] = []
      handlers.get('fetch')!({
        request: {
          url: new URL(path, origin).href,
          method: init.method ?? 'GET',
          mode: init.mode ?? 'no-cors',
        },
        respondWith: (value: Promise<Response>) => {
          answer = value
        },
        waitUntil: (p: unknown) => waits.push(p),
      })
      const response = await (answer as Promise<Response> | null)
      await Promise.all(waits)
      return response
    },
  }
}

const files = {
  core: ['/assets/a.js'],
  trip: ['/assets/board.js'],
  files: ['/assets/a.js', '/assets/b.js', '/assets/board.js'],
}
const html = '<script src="/assets/a.js"></script>'
const online = (path: string) =>
  new Response(path === '/index.html' ? html : `file ${path}`)
const offline = () => Promise.reject(new TypeError('offline'))

describe('service worker (R-84-01)', () => {
  it('keeps the page and the core files, and starts from them without a connection', async () => {
    const first = worker(files, online)
    await first.run('install')
    expect([...first.stored.keys()].sort()).toEqual([
      '/assets/a.js',
      '/index.html',
    ])

    const later = worker(files, offline, first.stored)
    const page = await later.get('/trips/1/schedule', { mode: 'navigate' })
    expect(await page?.text()).toBe(html)
    expect(await (await later.get('/assets/a.js'))?.text()).toBe(
      'file /assets/a.js',
    )
  })

  it('takes the page from the network first when there is a connection', async () => {
    const stored = new Map([['/index.html', new Response('old')]])
    const sw = worker(files, () => new Response('new'), stored)
    const page = await sw.get('/trips', { mode: 'navigate' })
    expect(await page?.text()).toBe('new')
  })

  it('keeps another file of the build once it was used', async () => {
    const sw = worker(files, online)
    await sw.get('/assets/b.js')
    await sw.get('/assets/b.js')
    expect(sw.fetchStub).toHaveBeenCalledTimes(1)
  })

  it('keeps the trip pages only once a trip was saved, then for every build', async () => {
    const sw = worker(files, online)
    await sw.run('install')
    expect(sw.stored.has('/assets/board.js')).toBe(false)
    await sw.run('message', 'keep-trip-pages')
    expect(sw.stored.has('/assets/board.js')).toBe(true)

    const next = {
      ...files,
      trip: ['/assets/b.js'],
      files: ['/assets/a.js', '/assets/b.js'],
    }
    const deployed = worker(next, online, sw.stored)
    await deployed.run('install')
    await deployed.run('activate')
    expect([...sw.stored.keys()].sort()).toEqual([
      '/assets/a.js',
      '/assets/b.js',
      '/index.html',
      '/trip-pages',
    ])
  })

  it('leaves the API, other sites and writes alone', async () => {
    const sw = worker(files, online)
    expect(await sw.get('/api/trips')).toBeNull()
    expect(await sw.get('/api/auth/discord', { mode: 'navigate' })).toBeNull()
    expect(await sw.get('https://tiles.test/1.png')).toBeNull()
    expect(await sw.get('/trips', { method: 'POST' })).toBeNull()
    expect(sw.stored.size).toBe(0)
  })

  it('does not keep a page of another build', async () => {
    const sw = worker({ core: [], trip: [], files: ['/assets/new.js'] }, online)
    await expect(sw.run('install')).rejects.toThrow('not from this build')
    expect(sw.stored.size).toBe(0)
  })

  it('drops the files of older builds when it takes over', async () => {
    const stored = new Map([
      ['/index.html', new Response(html)],
      ['/assets/a.js', new Response('a')],
      ['/assets/old.js', new Response('old')],
    ])
    const sw = worker(files, online, stored)
    await sw.run('activate')
    expect([...stored.keys()]).toEqual(['/index.html', '/assets/a.js'])
  })
})

describe('files of a build (R-84-01)', () => {
  it('tells what every start needs from what a saved trip needs', () => {
    const chunk = (more: object) => ({ type: 'chunk', imports: [], ...more })
    const bundle = {
      'assets/index.js': chunk({
        isEntry: true,
        imports: ['assets/shared.js'],
        viteMetadata: { importedCss: new Set(['assets/index.css']) },
      }),
      'assets/shared.js': chunk({}),
      'assets/index.css': { type: 'asset' },
      'assets/inter.woff2': { type: 'asset' },
      'assets/inter.woff': { type: 'asset' },
      'assets/store.js': chunk({
        facadeModuleId: '/repo/apps/web/src/offline/store.ts',
      }),
      'assets/BoardPage.js': chunk({
        facadeModuleId: '/repo/apps/web/src/pages/BoardPage.tsx',
        imports: ['assets/panel.js', 'assets/shared.js'],
      }),
      'assets/SchedulePage.js': chunk({
        facadeModuleId: '/repo/apps/web/src/pages/SchedulePage.tsx',
      }),
      'assets/panel.js': chunk({}),
      'assets/TripSettingsPage.js': chunk({
        facadeModuleId: '/repo/apps/web/src/pages/TripSettingsPage.tsx',
      }),
      'assets/TripMap.js': chunk({
        facadeModuleId: '/repo/apps/web/src/map/TripMap.tsx',
      }),
      'index.html': { type: 'asset' },
    } as unknown as Rollup.OutputBundle
    const { core, trip, files } = appFiles(bundle)
    expect(core).toEqual([
      '/assets/index.css',
      '/assets/index.js',
      '/assets/inter.woff2',
      '/assets/shared.js',
      '/assets/store.js',
    ])
    expect(trip).toEqual([
      '/assets/BoardPage.js',
      '/assets/SchedulePage.js',
      '/assets/panel.js',
    ])
    expect(files).toContain('/assets/TripMap.js')
    expect(files).not.toContain('/index.html')
  })
})
