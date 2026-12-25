const CACHE = 'kinda-app-shell-v17'
const PREVIEW_ASSETS = []
const SHELL = [
  '/',
  '/index.html',
  '/app.css',
  '/app.mjs',
  '/manifest.webmanifest',
  '/app-icon.svg',
  '/app-icon-192.png',
  '/app-icon-512.png',
  '/interests.mjs',
  '/photo.mjs',
  '/cards.css',
  '/editor.css',
  '/pack.mjs',
  '/art.mjs',
  '/editor.mjs',
  '/customize.mjs',
  '/private-editor.mjs',
  '/account-cards.mjs',
  '/safety.mjs',
  ...PREVIEW_ASSETS,
]
const activeCache = CACHE + '-discovery-1'
const NAVIGATION_PAGES = new Set(['/', '/index.html', '/samples.html'])

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(activeCache)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('kinda-app-shell-') && key !== activeCache)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return

  // Only return cached static resources for exact paths. A query can contain
  // sensitive identifiers and must never be persisted as a Cache API key.
  if (url.search || request.headers.has('Authorization')) return
  if (request.mode === 'navigate') {
    if (!NAVIGATION_PAGES.has(url.pathname)) return
    event.respondWith(
      fetch(request).catch(() =>
        caches.open(activeCache).then(cache => cache.match(request).then(response => response || cache.match('/index.html'))),
      ),
    )
    return
  }

  if (!SHELL.includes(url.pathname)) return
  event.respondWith(
    caches.open(activeCache).then(cache => cache.match(request)).then((cached) => {
      if (cached) return cached
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone()
          caches.open(activeCache).then((cache) => cache.put(request, copy))
        }
        return response
      })
    }),
  )
})
