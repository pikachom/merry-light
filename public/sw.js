// Cache-first service worker: precaches the shell, then caches hashed assets at runtime.
const CACHE = 'merry-light-v4';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // Network-first for navigations so new deploys are picked up; cache-first for everything else.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))),
    );
    return;
  }
  // Right after a deploy the host can answer a not-yet-propagated asset with the HTML page (200), and the
  // browser's HTTP cache may keep that answer. Never use or store an HTML page for an asset: refetch past the
  // HTTP cache instead, or the player is stuck with a broken stylesheet or script.
  const isHtml = (res) => (res.headers.get('content-type') || '').startsWith('text/html');
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => (isHtml(res) ? fetch(req, { cache: 'reload' }) : res)).then((res) => {
      if (res.ok && !isHtml(res)) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    })),
  );
});
