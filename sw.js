/* Service worker – PWA: celá aplikácia funguje aj bez internetu (shell, dáta knižnice, uložené skladby). */
const VERSION = 'player-v1.31.0';
const MUSIC = 'player-music';   // skladby uložené na offline počúvanie (nemaže sa pri aktualizácii)
const DATA = 'player-data';     // posledná známa knižnica, poznámky, stránka prehrávača
const SCOPE = self.registration.scope; // napr. https://domena.sk/player/
const STATIC = [
  'assets/css/app.css',
  'assets/js/common.js',
  'assets/js/combo.js',
  'assets/js/app.js',
  'assets/js/auth.js',
  'assets/js/visual.js',
  'assets/js/offline.js',
  'assets/js/pitch-worklet.js',
  'assets/js/help.js',
  'assets/vendor/qrcode/qrcode.js',
  'assets/vendor/bootstrap/bootstrap.min.css',
  'assets/vendor/bootstrap/bootstrap.bundle.min.js',
  'assets/vendor/bootstrap-icons/bootstrap-icons.min.css',
  'assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2',
  'assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff',
  'assets/vendor/jsmediatags/jsmediatags.min.js',
  'assets/vendor/lamejs/lame.min.js',
  'assets/icons/icon.svg',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/cover-default.svg',
  'manifest.php',
  'offline.html'
].map(p => SCOPE + p);
const SHELL_KEY = SCOPE + 'index.php';
/** GET akcie API, ktorých poslednú odpoveď si pamätáme pre offline režim. */
const CACHED_API = ['state', 'tracks', 'playlists', 'history', 'note_get', 'lyrics_get', 'notes_all', 'radios'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(STATIC.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('player-v') && !k.startsWith(VERSION)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const jsonOffline = () => new Response(JSON.stringify({ error: 'Bez internetu – údaje nie sú uložené v zariadení.', offline: true }),
  { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** Sieť, pri úspechu uložiť do cache; bez siete posledná uložená odpoveď. */
async function networkFirst(req, key, fallback) {
  const c = await caches.open(DATA);
  try {
    const res = await fetch(req);
    if (res.ok && !res.redirected) c.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await c.match(key);
    if (hit) return hit;
    return fallback ? fallback() : Response.error();
  }
}

/** Uloženú skladbu vrátime aj po častiach (HTTP Range), ako to vyžaduje prvok audio. */
async function serveSaved(req, hit) {
  const blob = await hit.blob();
  const type = hit.headers.get('Content-Type') || 'audio/mpeg';
  const size = blob.size;
  const range = req.headers.get('Range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (!m) {
    return new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  }
  let start = m[1] === '' ? Math.max(0, size - (+m[2] || 0)) : +m[1];
  let end = m[1] !== '' && m[2] !== '' ? Math.min(+m[2], size - 1) : size - 1;
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(blob.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: {
    'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes'
  } });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !req.url.startsWith(SCOPE)) return;
  const path = url.pathname;
  const scopePath = new URL(SCOPE).pathname;

  if (path.endsWith('/logout.php') || path.includes('/admin') || path.endsWith('/install.php') || path.endsWith('/check.php')) return;

  // Internetové rádio – vždy živo zo siete.
  if (path.endsWith('/radio.php') || path.endsWith('/podcast.php') || path.endsWith('/party.php')) return;

  // Audio: uložená skladba z cache, inak zo siete.
  if (path.endsWith('/stream.php')) {
    if (url.searchParams.has('download')) return;
    const key = SCOPE + 'stream.php?id=' + (url.searchParams.get('id') || '');
    e.respondWith(caches.open(MUSIC).then(c => c.match(key)).then(hit => hit ? serveSaved(req, hit) : fetch(req)));
    return;
  }

  // API: posledná známa odpoveď pre čítacie akcie.
  if (path.endsWith('/api.php')) {
    const action = url.searchParams.get('action');
    if (!CACHED_API.includes(action)) return;
    const key = SCOPE + 'api.php?action=' + action + (action === 'note_get' || action === 'lyrics_get' ? '&id=' + url.searchParams.get('id') : '');
    e.respondWith(networkFirst(req, key, jsonOffline));
    return;
  }

  // Obrázky v poznámkach.
  if (path.endsWith('/note_image.php')) {
    e.respondWith(networkFirst(req, req.url));
    return;
  }

  // Navigácia: hlavná stránka prehrávača sa pamätá pre offline, ostatné stránky vždy zo siete.
  if (req.mode === 'navigate') {
    const isShell = path === scopePath || path === scopePath + 'index.php';
    if (isShell) {
      e.respondWith(networkFirst(req, SHELL_KEY, () => caches.match(SCOPE + 'offline.html')));
    } else {
      e.respondWith(fetch(req).catch(() => caches.match(SHELL_KEY, { cacheName: DATA }).then(r => r || caches.match(SCOPE + 'offline.html'))));
    }
    return;
  }

  // Obaly albumov: cache-first.
  if (path.endsWith('/cover.php')) {
    e.respondWith(caches.open('player-covers').then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      } catch (err) {
        return caches.match(SCOPE + 'assets/icons/cover-default.svg');
      }
    }));
    return;
  }

  // Statické súbory a manifest: stale-while-revalidate.
  if (path.includes('/assets/') || path.endsWith('/manifest.php')) {
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(req, { ignoreSearch: true });
      const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
  }
});

self.addEventListener('message', (e) => {
  if (e.data === 'clear-private') {
    e.waitUntil(Promise.all([caches.delete(DATA), caches.delete(MUSIC), caches.delete('player-covers')]));
  }
});
