const CACHE = 'trainkit-shell-__BUILD__';
const PRECACHE = __ASSET_MANIFEST__;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/', '/icon.svg', '/apple-touch-icon.png', '/manifest.webmanifest', ...PRECACHE])));
});
self.addEventListener('activate', event => {
  // Waiting workers activate only after old clients close. Keep each shell paired
  // with the exact asset manifest that installed it.
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('trainkit-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(async response => {
      if (response.ok) return response;
      return (await caches.match('/', { cacheName: CACHE })) || response;
    }).catch(() => caches.match('/', { cacheName: CACHE }).then(response => response || Response.error())));
    // Never overwrite the installed shell with HTML from a later deployment:
    // its lazy chunks may not belong to this worker's precached asset manifest.
  } else if (PRECACHE.includes(new URL(request.url).pathname)) {
    event.respondWith(caches.match(request, { cacheName: CACHE }).then(cached => cached || fetch(request)));
  } else if (['/icon.svg', '/apple-touch-icon.png', '/manifest.webmanifest'].includes(new URL(request.url).pathname)) {
    event.respondWith(caches.match(request, { cacheName: CACHE }).then(cached => cached || fetch(request)));
  }
});
