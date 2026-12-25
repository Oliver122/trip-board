/* global self, caches, fetch, Response, URL */
// The service worker makes TripBoard installable, a share target and able to
// start without a connection (R-84-01). It keeps index.html and the app's own
// hashed files. API replies and other sites are never cached here.

// The build fills this in (app-files.ts): `core` is what a start without a
// connection needs, `trip` is the board and the schedule, `files` is every
// hashed file of this build.
const build = { core: [], trip: [], files: [] }
const cacheName = 'app-files'
const page = '/index.html'
// In the cache once a trip was saved on this device. Only then are the files
// of `trip` kept too: someone who just signs in does not load them (C-APP-45).
const tripMark = '/trip-pages'

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(install())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(removeOldFiles().then(() => self.clients.claim()))
})

// The page sends this after it saved a trip (offline/saved.ts).
self.addEventListener('message', (event) => {
  if (event.data === 'keep-trip-pages') event.waitUntil(keepTripPages())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') event.respondWith(openPage(request))
  else if (build.files.includes(url.pathname)) {
    event.respondWith(openFile(event, url.pathname))
  }
})

async function install() {
  const response = await fetch(page, { cache: 'no-cache' })
  const html = await response.clone().text()
  const used = html.match(/\/assets\/[^"]+/g) ?? []
  // During a deploy the page can be of another build than this worker. Then
  // the install fails, the old worker stays, and the next visit tries again.
  if (!response.ok || used.some((file) => !build.files.includes(file))) {
    throw new Error('index.html is not from this build')
  }
  const cache = await caches.open(cacheName)
  await keep(cache, build.core)
  if (await cache.match(tripMark)) await keep(cache, build.trip)
  // Last, so the kept page never names a file that is not kept.
  await cache.put(page, response)
}

async function keep(cache, files) {
  await Promise.all(
    files.map(async (file) => {
      if (!(await cache.match(file, { ignoreVary: true }))) {
        await cache.add(file)
      }
    }),
  )
}

async function keepTripPages() {
  const cache = await caches.open(cacheName)
  await cache.put(tripMark, new Response(''))
  await keep(cache, build.trip)
}

async function removeOldFiles() {
  const cache = await caches.open(cacheName)
  const kept = new Set([page, tripMark, ...build.files])
  for (const request of await cache.keys()) {
    if (!kept.has(new URL(request.url).pathname)) await cache.delete(request)
  }
}

/** Network first, so a deploy is used at once. */
async function openPage(request) {
  try {
    return await fetch(request)
  } catch {
    const cached = await caches.match(page, { ignoreVary: true })
    return cached ?? Response.error()
  }
}

/** The name of a file holds its content hash, so a kept copy is never old. */
async function openFile(event, file) {
  const cached = await caches.match(file, { ignoreVary: true })
  if (cached) return cached
  const response = await fetch(event.request)
  if (response.ok) {
    const copy = response.clone()
    event.waitUntil(
      caches
        .open(cacheName)
        .then((cache) => cache.put(file, copy))
        .catch(() => undefined),
    )
  }
  return response
}
