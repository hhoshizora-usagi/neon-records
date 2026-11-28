// Neon Records service worker: app shell offline, always-fresh song list, audio straight from network.
const CACHE = 'neon-records-v1'
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  )
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (url.pathname.includes('/songs/')) return // let audio stream (range requests) go to network
  // network first, fall back to cache (keeps index.html and songs.json fresh)
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          const key = url.pathname.endsWith('songs.json') ? './songs.json' : e.request
          caches.open(CACHE).then((c) => c.put(key, copy))
        }
        return res
      })
      .catch(() => caches.match(url.pathname.endsWith('songs.json') ? './songs.json' : e.request).then((r) => r || caches.match('./index.html'))),
  )
})
