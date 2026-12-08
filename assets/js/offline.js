/* Offline režim: skladby uložené v prehliadači (Cache Storage) a fronta akcií, ktoré sa odošlú po pripojení. */
(function () {
  'use strict';
  const P = window.Player;
  const BASE = P.BASE;
  const MUSIC = 'player-music';
  const DATA = 'player-data';
  const USER_ID = (window.PLAYER_USER || {}).id || 0;
  const OUTBOX_KEY = 'player.outbox.' + USER_ID;
  const hasCaches = 'caches' in window;

  const streamKey = (id) => new URL(BASE + 'stream.php?id=' + id, location.href).href;
  const abs = (u) => new URL(u, location.href).href;
  const AUTO_KEY = 'player.off.auto.' + USER_ID;
  const listeners = new Set();
  const emit = (type, detail) => listeners.forEach(fn => { try { fn(type, detail); } catch (e) { /* ignore */ } });

  // ------------------------------------------------------------------ skutočný stav pripojenia
  // navigator.onLine hlási len pripojenie k sieti (Wi-Fi bez internetu = „online“), preto overujeme server.
  let online = navigator.onLine, probing = null, lastProbe = 0;
  function setOnline(v) {
    if (v === online) return;
    online = v;
    emit('online', v);
    if (v) { flush(); run(); }
  }
  function probe() {
    if (probing) return probing;
    probing = (async () => {
      let ok = false;
      if (navigator.onLine) {
        const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 6000);
        try {
          const r = await fetch(BASE + 'api.php?action=ping&_=' + Date.now(), { cache: 'no-store', credentials: 'same-origin', signal: ctl.signal });
          const j = await r.json().catch(() => null);
          ok = !!(j && j.pong) || r.status === 401;
        } catch (e) { ok = false; }
        clearTimeout(tm);
      }
      lastProbe = Date.now();
      setOnline(ok);
      return ok;
    })();
    const mine = probing;
    mine.finally(() => { if (probing === mine) probing = null; });
    return mine;
  }
  window.addEventListener('online', () => { probe(); [1500, 5000].forEach(ms => setTimeout(() => { if (!online) probe(); }, ms)); });
  window.addEventListener('offline', () => setOnline(false));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') probe(); });
  setInterval(() => {
    if (document.visibilityState !== 'visible' && online) return;
    if (Date.now() - lastProbe > (online ? 60000 : 12000)) probe();
  }, 4000);
  P.isOnline = () => online;
  P.netFail = () => { if (Date.now() - lastProbe > 3000) probe(); };
  setTimeout(probe, 1500);

  // ------------------------------------------------------------------ uložené skladby
  const saved = new Map(); // id -> veľkosť v bajtoch
  async function scan() {
    saved.clear();
    if (!hasCaches) return saved;
    const c = await caches.open(MUSIC);
    for (const req of await c.keys()) {
      const id = +new URL(req.url).searchParams.get('id');
      if (!id) continue;
      const res = await c.match(req);
      saved.set(id, +(res && res.headers.get('X-Size')) || 0);
    }
    return saved;
  }

  const job = { queue: [], running: false, done: 0, total: 0, failed: 0, bytes: 0, quiet: true };
  /** Skladby uložené automaticky (podľa nastavení) – tie sa môžu aj samé odstrániť. Ručne uložené nikdy. */
  const autoSet = new Set((() => { try { return JSON.parse(localStorage.getItem(AUTO_KEY) || '[]'); } catch (e) { return []; } })());
  const saveAuto = () => { try { localStorage.setItem(AUTO_KEY, JSON.stringify([...autoSet])); } catch (e) { /* ignore */ } };
  /** Stiahne skladby (a ich obaly a poznámky) do zariadenia. opts.auto = automatické ukladanie (bez hlášok). */
  function save(tracks, opts = {}) {
    if (!hasCaches) { if (!opts.auto) P.toast('Tento prehliadač nepodporuje offline ukladanie (potrebné je HTTPS).', 'danger', 6000); return; }
    tracks = tracks.filter(x => x && x.id > 0); // skladby zo zariadenia (záporné id) sú už v zariadení
    if (opts.auto) tracks.forEach(t => { if (!saved.has(t.id)) autoSet.add(t.id); });
    else tracks.forEach(t => autoSet.delete(t.id));
    saveAuto();
    const add = tracks.filter(t => !saved.has(t.id) && !job.queue.some(q => q.id === t.id));
    if (!opts.auto) job.quiet = false;
    if (!add.length) { emit('progress', status()); return; }
    job.queue.push(...add); job.total += add.length;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    run();
  }
  async function run() {
    if (job.running) return;
    job.running = true;
    emit('progress', status());
    const c = await caches.open(MUSIC);
    while (job.queue.length) {
      const t = job.queue[0];
      try {
        if (!online) throw new Error('offline');
        const res = await fetch(BASE + 'stream.php?id=' + t.id, { credentials: 'same-origin', cache: 'no-store' });
        if (!res.ok || res.status !== 200) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        await c.put(streamKey(t.id), new Response(blob, { headers: {
          'Content-Type': res.headers.get('Content-Type') || blob.type || 'audio/mpeg',
          'Content-Length': String(blob.size), 'X-Size': String(blob.size), 'X-Saved': new Date().toISOString()
        } }));
        saved.set(t.id, blob.size);
        job.bytes += blob.size;
        extras(t).catch(() => {});
      } catch (e) {
        job.failed++;
        if (e.message === 'offline' || (e instanceof TypeError)) { job.queue.length = 0; if (!job.quiet) P.toast('Sťahovanie prerušené – chýba internet. Dokončí sa po pripojení.', 'warning'); P.netFail(); break; }
        if (e.name === 'QuotaExceededError') { job.queue.length = 0; P.toast('V zariadení už nie je miesto na ďalšie skladby.', 'danger', 6000); break; }
      }
      job.queue.shift(); job.done++;
      emit('progress', status());
    }
    if (!job.quiet) {
      if (job.failed && job.done) P.toast(`Niektoré skladby sa nepodarilo uložiť (${job.failed}).`, 'warning');
      else if (job.done) P.toast(`Uložené offline: ${job.done - job.failed} ${job.done - job.failed === 1 ? 'skladba' : 'skladieb'}`, 'success');
    }
    job.running = false; job.done = job.total = job.failed = 0; job.quiet = true;
    emit('progress', status());
    emit('changed');
  }
  /** Obal, poznámka a obrázky v poznámke, text piesne – aby boli dostupné aj bez internetu (ukladá ich service worker). */
  async function extras(t) {
    if (t.cover) await fetch(BASE + 'cover.php?id=' + t.id + '&v=' + t.cover, { credentials: 'same-origin' }).catch(() => {});
    if (t.lyrics) await fetch(BASE + 'api.php?action=lyrics_get&id=' + t.id, { credentials: 'same-origin' }).catch(() => {});
    if (t.note) {
      const r = await fetch(BASE + 'api.php?action=note_get&id=' + t.id, { credentials: 'same-origin' }).catch(() => null);
      const j = r ? await r.json().catch(() => null) : null;
      const html = j && j.note ? j.note.content || '' : '';
      const imgs = [...html.matchAll(/src="([^"]*note_image\.php[^"]*)"/g)].map(m => m[1].replace(/&amp;/g, '&'));
      for (const u of imgs) await fetch(abs(u), { credentials: 'same-origin' }).catch(() => {});
    }
  }
  /** Čo k uloženej skladbe chýba v zariadení (obal, text, poznámka). */
  async function extrasMissing(t) {
    const miss = [];
    if (!hasCaches) return miss;
    if (t.cover && !(await caches.match(abs(BASE + 'cover.php?id=' + t.id + '&v=' + t.cover), { cacheName: 'player-covers' }))) miss.push('cover');
    if (t.lyrics && !(await caches.match(abs(BASE + 'api.php?action=lyrics_get&id=' + t.id), { cacheName: DATA }))) miss.push('lyrics');
    if (t.note && !(await caches.match(abs(BASE + 'api.php?action=note_get&id=' + t.id), { cacheName: DATA }))) miss.push('note');
    return miss;
  }
  /**
   * Kontrola pripravenosti na offline: aplikácia, dáta, trvalé úložisko a ku každej uloženej skladbe obal/text/poznámka.
   * tracksById: Map id → skladba, wanted: skladby, ktoré majú byť uložené (automatické ukladanie).
   */
  async function check(tracksById, wanted = []) {
    const r = { sw: false, shell: false, assets: 0, assetsTotal: 0, data: [], persisted: false, saved: saved.size, extrasMissing: [], wantedMissing: [] };
    r.sw = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
    if (hasCaches) {
      r.shell = !!(await caches.match(abs(BASE + 'index.php'), { cacheName: DATA }));
      const keys = (await caches.keys()).filter(k => k.startsWith('player-v'));
      const static_ = ['assets/js/app.js', 'assets/js/common.js', 'assets/js/offline.js', 'assets/js/visual.js', 'assets/css/app.css', 'assets/vendor/bootstrap/bootstrap.bundle.min.js', 'assets/vendor/bootstrap/bootstrap.min.css', 'assets/vendor/bootstrap-icons/bootstrap-icons.min.css', 'assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2', 'offline.html'];
      r.assetsTotal = static_.length;
      for (const u of static_) { for (const k of keys) { if (await caches.match(abs(BASE + u), { cacheName: k, ignoreSearch: true })) { r.assets++; break; } } }
      for (const a of ['state', 'tracks', 'playlists']) if (!(await caches.match(abs(BASE + 'api.php?action=' + a), { cacheName: DATA }))) r.data.push(a);
    }
    try { r.persisted = !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); } catch (e) { /* ignore */ }
    for (const id of saved.keys()) { const t = tracksById.get(id); if (t && (await extrasMissing(t)).length) r.extrasMissing.push(id); }
    r.wantedMissing = wanted.filter(t => t && !saved.has(t.id)).map(t => t.id);
    r.ok = r.sw && r.shell && r.assets === r.assetsTotal && !r.data.length && !r.extrasMissing.length && !r.wantedMissing.length;
    return r;
  }
  /** Doplní všetko, čo kontrola našla ako chýbajúce. */
  async function repair(tracksById, wanted = []) {
    if (!online) { P.toast('Na doplnenie je potrebný internet.', 'warning'); return false; }
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* ignore */ }
    if (navigator.serviceWorker) { try { const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } catch (e) { /* ignore */ } }
    if (hasCaches) {
      try {
        const res = await fetch(BASE + 'index.php', { credentials: 'same-origin', cache: 'no-store' });
        if (res.ok && !res.redirected) await (await caches.open(DATA)).put(abs(BASE + 'index.php'), res);
      } catch (e) { /* ignore */ }
      const keys = (await caches.keys()).filter(k => k.startsWith('player-v'));
      if (keys.length) {
        const c = await caches.open(keys[keys.length - 1]);
        const static_ = ['assets/js/app.js', 'assets/js/common.js', 'assets/js/offline.js', 'assets/js/visual.js', 'assets/js/auth.js', 'assets/css/app.css', 'assets/vendor/bootstrap/bootstrap.bundle.min.js', 'assets/vendor/bootstrap/bootstrap.min.css', 'assets/vendor/bootstrap-icons/bootstrap-icons.min.css', 'assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2', 'assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff', 'assets/vendor/jsmediatags/jsmediatags.min.js', 'assets/icons/cover-default.svg', 'offline.html', 'manifest.php'];
        for (const u of static_) await c.add(abs(BASE + u)).catch(() => {});
      }
    }
    for (const a of ['state', 'tracks', 'playlists', 'history']) await fetch(BASE + 'api.php?action=' + a, { credentials: 'same-origin' }).catch(() => {});
    for (const id of saved.keys()) { const t = tracksById.get(id); if (t) await extras(t).catch(() => {}); }
    const miss = wanted.filter(t => t && !saved.has(t.id));
    if (miss.length) save(miss, { auto: true });
    return true;
  }
  async function remove(ids) {
    if (!hasCaches) return;
    const c = await caches.open(MUSIC);
    for (const id of ids) { await c.delete(streamKey(id)); saved.delete(id); autoSet.delete(id); }
    saveAuto();
    emit('changed');
  }
  /**
   * Uložená kópia, ktorej veľkosť nesedí so skladbou na serveri (súbor bol medzitým orezaný či nahradený),
   * sa stiahne znova – inak by offline hrala stará verzia.
   */
  async function refreshStale(tracks) {
    if (!hasCaches || !online) return 0;
    // poistka: tú istú verziu (veľkosť zo servera) sťahujeme znova najviac raz
    const FK = 'player.off.fresh.' + USER_ID;
    let fresh = {}; try { fresh = JSON.parse(localStorage.getItem(FK) || '{}') || {}; } catch (e) { fresh = {}; }
    const stale = tracks.filter(t => t && t.id > 0 && t.size > 0 && saved.has(t.id) && saved.get(t.id) > 0 && saved.get(t.id) !== t.size
      && fresh[t.id] !== t.size && !job.queue.some(q => q.id === t.id));
    if (!stale.length) return 0;
    stale.forEach(t => { fresh[t.id] = t.size; });
    try { localStorage.setItem(FK, JSON.stringify(fresh)); } catch (e) { /* ignore */ }
    const c = await caches.open(MUSIC);
    for (const t of stale) { await c.delete(streamKey(t.id)); saved.delete(t.id); }
    job.queue.push(...stale); job.total += stale.length;
    run();
    return stale.length;
  }
  async function clearAll() {
    if (!hasCaches) return;
    await caches.delete(MUSIC); saved.clear(); autoSet.clear(); saveAuto(); emit('changed');
  }
  const status = () => ({ running: job.running, done: job.done, total: job.total, left: job.queue.length });
  async function usage() {
    let used = 0; saved.forEach(v => { used += v; });
    let est = null;
    try { if (navigator.storage && navigator.storage.estimate) est = await navigator.storage.estimate(); } catch (e) { /* ignore */ }
    let persisted = false;
    try { if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted(); } catch (e) { /* ignore */ }
    return { music: used, count: saved.size, usage: est ? est.usage : null, quota: est ? est.quota : null, persisted };
  }

  // ------------------------------------------------------------------ fronta akcií (outbox)
  /** Akcie, ktoré sa bez internetu uložia a odošlú neskôr. Kľúč určuje, ktorá staršia akcia sa nahradí novšou. */
  const QUEUEABLE = {
    prefs_save: () => 'prefs',
    favorite: (d) => 'fav:' + d.id,
    note_save: (d) => 'note:' + d.id,
    item_note_save: (d) => 'inote:' + d.kind + ':' + d.ref,
    lyrics_save: (d) => 'lyr:' + d.id,
    trim_save: (d) => 'trim:' + d.id,
    track_ext: (d) => d.ids ? null : 'ext:' + d.id + ':' + Object.keys(d).filter(k => k !== 'id').sort().join(','),
    track_gain: (d) => 'gain:' + d.id,
    played: null,
    playlist_add: null,
    playlist_set: (d) => 'pls:' + d.id,
    history_clear: () => 'hclear',
    order_save: () => 'order'
  };
  const readBox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]'); } catch (e) { return []; } };
  const writeBox = (b) => { try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(b)); } catch (e) { /* ignore */ } emit('outbox', b.length); };
  function enqueue(action, data) {
    const box = readBox();
    const kf = QUEUEABLE[action];
    const key = kf ? kf(data) : null;
    const item = { action, data, key, at: Date.now() };
    const i = key ? box.findIndex(x => x.key === key) : -1;
    if (i >= 0) box[i] = item; else box.push(item);
    writeBox(box);
  }
  let flushing = null;
  function flush() {
    if (flushing || !online) return flushing;
    flushing = (async () => {
      let box = readBox(), sent = 0;
      while (box.length) {
        const it = box[0];
        try {
          await P.api(it.action, it.data, { noQueue: true, noRedirect: true });
          sent++;
        } catch (e) {
          if (e.status === 419) {
            try { const s = await P.api('state', undefined, { noRedirect: true }); window.PLAYER_CSRF = s.csrf; continue; } catch (e2) { break; }
          }
          if (e.network || e.status === 401 || e.status >= 500) break; // skúsime neskôr
        }
        box = readBox(); box.shift(); writeBox(box);
      }
      flushing = null;
      if (sent) emit('synced', sent);
    })();
    return flushing;
  }
  P.setQueueHandler((action, data, err) => {
    if (!(action in QUEUEABLE)) return null;
    if (online && !(err && err.network)) return null;
    enqueue(action, data);
    return { ok: true, queued: true };
  });

  async function clearPrivate() {
    if (!hasCaches) return;
    await Promise.all([caches.delete(DATA), caches.delete(MUSIC), caches.delete('player-covers')]);
    autoSet.clear(); saveAuto();
  }

  window.PlayerOffline = {
    scan, save, remove, clearAll, usage, status, flush, clearPrivate, probe, check, repair, extrasMissing,
    online: () => online,
    autoIds: () => [...autoSet].filter(id => saved.has(id)),
    isAuto: (id) => autoSet.has(id),
    has: (id) => saved.has(id),
    ids: () => [...saved.keys()],
    pending: () => readBox().length,
    pendingItems: () => readBox(),
    refreshStale,
    supported: hasCaches,
    on(fn) { listeners.add(fn); }
  };
})();
