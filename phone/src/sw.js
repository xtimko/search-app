// Открывает приложение без интернета и отдаёт фото из памяти телефона.
// __FILES__ и __VERSION__ подставляет сборка (vite.config.ts).
const SHELL = 'shell-__VERSION__'
const PHOTOS = 'photos'
const FILES = __FILES__

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

// Свежая страница, если сеть отвечает быстро, иначе сохранённая.
async function page(request) {
  const saved = await caches.match(new URL('./', self.registration.scope).href, { cacheName: SHELL })
  if (!saved) return fetch(request)
  return Promise.race([
    fetch(request).then((r) => (r.ok ? r : saved), () => saved),
    new Promise((ok) => setTimeout(() => ok(saved), 2500)),
  ])
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (url.pathname.startsWith('/photos/')) {
    e.respondWith(caches.match(url.href, { cacheName: PHOTOS }).then((r) => r ?? new Response('', { status: 404 })))
  } else if (url.href.startsWith(self.registration.scope)) {
    e.respondWith(e.request.mode === 'navigate' ? page(e.request) : caches.match(url.href, { cacheName: SHELL }).then((r) => r ?? fetch(e.request)))
  }
})
