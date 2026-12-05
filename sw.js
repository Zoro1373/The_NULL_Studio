const CACHE_NAME = 'collab-canvas-v1';
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/styles.css',
  '/manifest.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const reqUrl = new URL(e.request.url);
  // CRITICAL: Exclude cross-origin requests, WebSocket routes, and live/auth API responses from offline cache
  if (
    reqUrl.origin !== self.location.origin ||
    e.request.url.startsWith('ws:') ||
    e.request.url.startsWith('wss:') ||
    e.request.method !== 'GET' ||
    reqUrl.pathname.startsWith('/api/') ||
    reqUrl.pathname.startsWith('/board-v1-') ||
    e.request.url.includes('/socket.io/')
  ) {
    return;
  }

  e.respondWith(
    caches.match(e.request).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;
      return fetch(e.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && e.request.method === 'GET') {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
        }
        return networkResponse;
      }).catch(() => {
        if (e.request.destination === 'document') {
          return caches.match('/index.html');
        }
      });
    })
  );
});
