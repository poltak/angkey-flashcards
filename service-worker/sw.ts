// The WebWorker library types `self` as a plain worker.
const worker = self as unknown as ServiceWorkerGlobalScope
const cacheName = 'angkey-v9'
const files = [
  '/',
  '/app.js',
  '/languages.js',
  '/schedule.js',
  '/style.css',
  '/hills.svg',
  '/icon.svg',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
]
worker.addEventListener('install', (event) =>
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files))),
)
worker.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('angkey-') && k !== cacheName)
            .map((k) => caches.delete(k)),
        ),
      ),
  ),
)
worker.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin === location.origin && files.includes(url.pathname)) {
    event.respondWith(
      fetch(event.request).catch(() =>
        caches.match(url.pathname).then((cached) => cached ?? Response.error()),
      ),
    )
  }
})
