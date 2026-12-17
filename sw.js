// sw.js
const VERSION = 'v20.15.21-2026-12-16'; // EAGLENEST_LOCATION_DISPLAY_V2 // EAGLENEST_TEACHER_PHONE_NOTIFICATION_DISMISS_V1 // EAGLENEST_OFFICE_POPUPS_DEFAULT_ON_V1 // EAGLENEST_OFFICE_PHONE_POPUP_V2 // EAGLENEST_ATTENDANCE_PIPELINE_V1 // EAGLENEST_NURSE_DASHBOARD_V30_32 // EAGLENEST_OFFICE_LOCATION_DISPLAY_V1 // EAGLENEST_MAIN_OFFICE_CHECKIN_ONLY_V242 // EAGLENEST_MAIN_OFFICE_ADMISSION_V241  // EAGLENEST_OFFICE_DEPARTURE_V24  // EAGLENEST_PARENT_DISMISSAL_V23  // EAGLENEST_TECHNOLOGY_QUEUE_V22  // EAGLENEST_KEYPAD_ENTER_FIX_V1 EAGLENEST_MAIN_OFFICE_PHONE_V21 EAGLENEST_OFFICE_PURPOSE_POPUP_V1 // EAGLENEST_MAIN_OFFICE_PHONE_ROUNDTRIP_V1 // EAGLENEST_PARENT_DISMISSAL_LIVE_DROPDOWN_V1 // EAGLENEST_BATTERY_PILL_STABILITY_V1
const STATIC_CACHE = `static-${VERSION}`;

const PRECACHE = [
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((c) => c.addAll(PRECACHE)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((k) => (k.startsWith('static-') && k !== STATIC_CACHE) ? caches.delete(k) : null)
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // EAGLENEST_SW_TRUE_NETWORK_BYPASS_V1
  // These live/network app surfaces must bypass the scanner service worker
  // entirely. In particular, Grandstream's long-lived /admin/.../live/stream
  // request must be owned directly by the page/browser, not proxied through SW.
  if (
    url.pathname.includes('/admin/') ||
    url.pathname.includes('/visitor/') ||
    url.pathname.includes('/phone-kiosk/') ||
    url.pathname.includes('/scanner-lab/')
  ) {
    return;
  }

  const isNav =
    req.mode === 'navigate' ||
    req.destination === 'document' ||
    (req.headers.get('accept') || '').includes('text/html');

  if (isNav) {
    // ✅ Network-only HTML so normal refresh never serves stale app shell
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() =>
        new Response('<h1>Offline</h1>', { status: 503, headers: { 'Content-Type': 'text/html' } })
      )
    );
    return;
  }

  // Kiosk brand.js owns the config-card interception hook. Always prefer the
  // network copy so a freshly deployed Worker cannot be paired with a stale
  // cached brand.js from the previous service-worker generation.
  if (url.origin === self.location.origin && /\/brand\.js$/.test(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }

  event.respondWith(cacheFirst(req));
});

async function networkFirst(req) {
  if (req.method !== 'GET') return fetch(req);
  try {
    const res = await fetch(req, { cache: 'no-store' });
    if (res && res.ok) {
      const cache = await caches.open(STATIC_CACHE);
      await cache.put(req, res.clone());
    }
    return res;
  } catch (err) {
    const cached = await caches.match(req);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(req) {
  // Only cache GETs
  if (req.method !== 'GET') return fetch(req);

  const cached = await caches.match(req);
  if (cached) {
    // background revalidate
    fetch(req).then((res) => {
      if (res && res.ok) caches.open(STATIC_CACHE).then((c) => c.put(req, res.clone()));
    }).catch(() => {});
    return cached;
  }

  const res = await fetch(req);
  if (res && res.ok) {
    const cache = await caches.open(STATIC_CACHE);
    cache.put(req, res.clone());
  }
  return res;
}

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type !== 'GET_SW_VERSION') return;

  const payload = { type: 'SW_VERSION', version: VERSION };

  // Preferred: respond over MessageChannel if provided
  if (event.ports && event.ports[0]) {
    event.ports[0].postMessage(payload);
    return;
  }

  // Fallback: respond directly to the sending client
  if (event.source && event.source.postMessage) {
    event.source.postMessage(payload);
  }
});


self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {
    try { data = { body: event.data ? event.data.text() : '' }; } catch { data = {}; }
  }
  const title = String(data.title || 'EagleNEST');
  const body = String(data.body || 'You have a new EagleNEST notification.');
  const tag = String(data.tag || 'eaglenest-notification');
  const url = String(data.url || './admin/notifications.html');
  const icon = new URL('./icons/icon-192.png', self.registration.scope).href;
  const badge = new URL('./icons/icon-192.png', self.registration.scope).href;
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, icon, badge,
    data: { url },
    renotify: true
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = String(event.notification?.data?.url || './admin/notifications.html');
  const targetUrl = new URL(raw, self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      try {
        if ('navigate' in client) await client.navigate(targetUrl);
        if ('focus' in client) return client.focus();
      } catch {}
    }
    if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    return null;
  })());
});
