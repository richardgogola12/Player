/* Service worker – PWA: offline shell, cache statických súborov a obalov. */
const VERSION = 'player-v1.2.0';
const SCOPE = self.registration.scope; // napr. https://domena.sk/player/
const STATIC = [
  'assets/css/app.css',
  'assets/js/common.js',
  'assets/js/app.js',
  'assets/js/auth.js',
  'assets/js/visual.js',
  'assets/vendor/bootstrap/bootstrap.min.css',
  'assets/vendor/bootstrap/bootstrap.bundle.min.js',
  'assets/vendor/bootstrap-icons/bootstrap-icons.min.css',
  'assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2',
  'assets/vendor/jsmediatags/jsmediatags.min.js',
  'assets/icons/icon.svg',
  'assets/icons/icon-192.png',
  'assets/icons/cover-default.svg',
  'offline.html'
].map(p => SCOPE + p);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(STATIC)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !req.url.startsWith(SCOPE)) return;
  const path = url.pathname;

  // Audio stream a API – vždy zo siete (range požiadavky, aktuálne dáta).
  if (path.endsWith('/stream.php') || path.endsWith('/note_image.php') || path.endsWith('/api.php') || path.endsWith('/logout.php') || path.includes('/admin')) return;

  // Navigácia: vždy zo siete (stránky obsahujú osobné údaje, preto sa neukladajú), pri výpadku offline stránka.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match(SCOPE + 'offline.html')));
    return;
  }

  // Obaly albumov: cache-first.
  if (path.endsWith('/cover.php')) {
    e.respondWith(caches.open(VERSION + '-covers').then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }

  // Statické súbory: stale-while-revalidate.
  if (path.includes('/assets/')) {
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(req, { ignoreSearch: true });
      const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
  }
});
