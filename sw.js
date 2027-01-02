// Открывает приложение без интернета и отдаёт фото из памяти телефона.
// __FILES__ и __VERSION__ подставляет сборка (vite.config.ts).
const SHELL = 'shell-42d3f441e7'
const PHOTOS = 'photos'
const FILES = ["./","./assets/inter-tight-cyrillic-ext-wght-normal-BDELkyB6.woff2","./assets/inter-tight-latin-ext-wght-normal-U-VBFmq4.woff2","./assets/inter-tight-latin-wght-normal-BtNPkl0W.woff2","./assets/inter-tight-cyrillic-wght-normal-BO0iPVNw.woff2","./assets/inter-tight-extra-wght-normal-CEhBKg2g.woff2","./assets/ibm-plex-mono-cyrillic-400-normal-Dr9Flf8X.woff2","./assets/ibm-plex-mono-cyrillic-ext-400-normal-D3cSlaqY.woff2","./assets/ibm-plex-mono-symbols2-400-normal-Dl9Kjps0.woff2","./assets/ibm-plex-mono-latin-ext-400-normal-DNGzVuFP.woff2","./assets/ibm-plex-mono-latin-400-normal-DTeCSTVy.woff2","./assets/ibm-plex-mono-extra-400-normal-gv8Odf1B.woff2","./assets/index-BBnLkNJ4.css","./assets/main-C8hptm5c.css","./assets/index-CzJIudSh.js","./assets/engine-DTrHhMll.js","./assets/main-BOXqT5YQ.js","./icon-180.png","./icon-512.png","./manifest.webmanifest"]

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
