// Neon Records service worker
// - app shell & songs.json: network first, cache fallback (works offline)
// - songs/*.mp3: once played, saved for offline listening (with Range support)
// - ?ping= requests: network only (used by the オンライン/オフライン indicator)
const CACHE = 'neon-records-v2'
const AUDIO_CACHE = 'neon-audio-v1'
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']
const inflight = new Set()

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== AUDIO_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

async function rangeFrom(cached, rangeHeader) {
  const blob = await cached.clone().blob()
  const type = cached.headers.get('Content-Type') || 'audio/mpeg'
  const size = blob.size
  if (!rangeHeader) {
    return new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } })
  }
  const m = /bytes=(\d*)-(\d*)/.exec(rangeHeader)
  let start = m && m[1] ? parseInt(m[1], 10) : 0
  let end = m && m[2] ? parseInt(m[2], 10) : size - 1
  if (m && !m[1] && m[2]) { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1 }
  if (start >= size) return new Response(null, { status: 416, statusText: 'Range Not Satisfiable', headers: { 'Content-Range': `bytes */${size}` } })
  end = Math.min(end, size - 1)
  return new Response(blob.slice(start, end + 1, type), {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': type,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  })
}

function saveSong(path) {
  if (inflight.has(path)) return Promise.resolve()
  inflight.add(path)
  return caches.open(AUDIO_CACHE)
    .then(async (cache) => {
      if (await cache.match(path)) return
      const res = await fetch(path, { cache: 'no-store' })
      if (res.status === 200) await cache.put(path, res)
    })
    .catch(() => {})
    .finally(() => inflight.delete(path))
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (url.searchParams.has('ping')) return

  if (url.pathname.includes('/songs/')) {
    e.respondWith((async () => {
      try {
        const cache = await caches.open(AUDIO_CACHE)
        const cached = await cache.match(url.pathname)
        if (cached) return await rangeFrom(cached, e.request.headers.get('range'))
      } catch { /* fall through to network */ }
      const res = await fetch(e.request)
      e.waitUntil(saveSong(url.pathname))
      return res
    })())
    return
  }

  const key = url.pathname.endsWith('songs.json') ? './songs.json' : e.request
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(key, copy))
        }
        return res
      })
      .catch(() => caches.match(key).then((r) => r || caches.match('./index.html'))),
  )
})
