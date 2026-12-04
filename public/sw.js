const CACHE_NAME = 'aurasync-pwa-v3';

const CORE_ASSETS = ['./', './index.html', './manifest.webmanifest', './pwa-icon.png'];

function isOAuthCallbackUrl(url) {
  return (
    url.searchParams.has('code') ||
    url.searchParams.has('error') ||
    url.searchParams.has('state') ||
    url.searchParams.has('oauth') ||
    url.hash.includes('access_token') ||
    url.hash.includes('code=')
  );
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(CORE_ASSETS).catch(() => {})
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (msg.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const openUpdate = Boolean(event.notification?.data?.openUpdate);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if (openUpdate) {
            try { client.postMessage({ type: 'OPEN_UPDATE_SHEET' }); } catch (_) {}
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(openUpdate ? './?mobile=1&open_update=1' : './?mobile=1');
      }
      return undefined;
    })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept cross-origin OAuth or Cloud Provider API traffic
  if (url.origin !== self.location.origin) return;
  if (req.headers.has('authorization')) return;

  const hasOAuthParams = isOAuthCallbackUrl(url);

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (!hasOAuthParams && res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => {
              c.put('./index.html', copy.clone()).catch(() => {});
              if (!url.search || url.search === '?mobile=1') {
                c.put(req, copy).catch(() => {});
              }
            }).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./')))
    );
    return;
  }

  if (hasOAuthParams) {
    event.respondWith(fetch(req));
    return;
  }

  // Keep manifest fresh with network-first fallback
  if (url.pathname.endsWith('/manifest.webmanifest') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
