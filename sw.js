// Keeps the app available offline. Bump VERSION to force every device to refetch the app files.
const VERSION = 'tt-v2';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'insights.js', 'cards.js', 'firebase-config.js', 'manifest.webmanifest',
  'plans/', 'plans/index.html', 'plans/plans.js', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  // Cache what we can. One missing file must not stop the worker from installing.
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const sameOrigin = url => url.origin === self.location.origin;
// Versioned Firebase code and fonts never change, so a saved copy is always right.
const staticHost = url => (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) || url.hostname === 'fonts.gstatic.com' || url.hostname === 'fonts.googleapis.com';

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (sameOrigin(url)) {
    // Your own files: newest copy when online, saved copy when not.
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await cache.match(url.pathname.includes('/plans') ? 'plans/' : './') : undefined) || Response.error();
      }
    })());
    return;
  }

  if (staticHost(url)) {
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
      return res;
    })());
  }
  // Everything else (the database, sign-in) goes straight to the network.
});
