const cacheName = 'angkey-v3'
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
self.addEventListener('install', (event) =>
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files))),
)
self.addEventListener('activate', (event) =>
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
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin === location.origin && files.includes(url.pathname))
    event.respondWith(fetch(event.request).catch(() => caches.match(url.pathname)))
})
