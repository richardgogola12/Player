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
  const listeners = new Set();
  const emit = (type, detail) => listeners.forEach(fn => { try { fn(type, detail); } catch (e) { /* ignore */ } });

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

  const job = { queue: [], running: false, done: 0, total: 0, failed: 0, bytes: 0 };
  /** Stiahne skladby (a ich obaly a poznámky) do zariadenia. */
  function save(tracks) {
    if (!hasCaches) { P.toast('Tento prehliadač nepodporuje offline ukladanie (potrebné je HTTPS).', 'danger', 6000); return; }
    const add = tracks.filter(t => t && !saved.has(t.id) && !job.queue.some(q => q.id === t.id));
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
        if (!navigator.onLine) throw new Error('offline');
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
        if (e.message === 'offline' || (e instanceof TypeError)) { job.queue.length = 0; P.toast('Sťahovanie prerušené – chýba internet.', 'warning'); break; }
        if (e.name === 'QuotaExceededError') { job.queue.length = 0; P.toast('V zariadení už nie je miesto na ďalšie skladby.', 'danger', 6000); break; }
      }
      job.queue.shift(); job.done++;
      emit('progress', status());
    }
    if (job.failed && job.done) P.toast(`Niektoré skladby sa nepodarilo uložiť (${job.failed}).`, 'warning');
    else if (job.done) P.toast(`Uložené offline: ${job.done - job.failed} ${job.done - job.failed === 1 ? 'skladba' : 'skladieb'}`, 'success');
    job.running = false; job.done = job.total = job.failed = 0;
    emit('progress', status());
    emit('changed');
  }
  /** Obal, poznámka a obrázky v poznámke – aby boli dostupné aj bez internetu. */
  async function extras(t) {
    const urls = [];
    if (t.cover) urls.push(BASE + 'cover.php?id=' + t.id + '&v=' + t.cover);
    for (const u of urls) await fetch(u, { credentials: 'same-origin' }).catch(() => {});
    if (t.lyrics) await fetch(BASE + 'api.php?action=lyrics_get&id=' + t.id, { credentials: 'same-origin' }).catch(() => {});
    if (t.note) {
      const r = await fetch(BASE + 'api.php?action=note_get&id=' + t.id, { credentials: 'same-origin' });
      const j = await r.json().catch(() => null);
      const html = j && j.note ? j.note.content || '' : '';
      const imgs = [...html.matchAll(/src="([^"]*note_image\.php[^"]*)"/g)].map(m => m[1].replace(/&amp;/g, '&'));
      for (const u of imgs) await fetch(new URL(u, location.href).href, { credentials: 'same-origin' }).catch(() => {});
    }
  }
  async function remove(ids) {
    if (!hasCaches) return;
    const c = await caches.open(MUSIC);
    for (const id of ids) { await c.delete(streamKey(id)); saved.delete(id); }
    emit('changed');
  }
  async function clearAll() {
    if (!hasCaches) return;
    await caches.delete(MUSIC); saved.clear(); emit('changed');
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
    lyrics_save: (d) => 'lyr:' + d.id,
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
    if (flushing || !navigator.onLine) return flushing;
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
    if (navigator.onLine && !(err && err.network)) return null;
    enqueue(action, data);
    return { ok: true, queued: true };
  });
  window.addEventListener('online', () => { emit('online', true); flush(); });
  window.addEventListener('offline', () => emit('online', false));

  async function clearPrivate() {
    if (!hasCaches) return;
    await Promise.all([caches.delete(DATA), caches.delete(MUSIC), caches.delete('player-covers')]);
  }

  window.PlayerOffline = {
    scan, save, remove, clearAll, usage, status, flush, clearPrivate,
    has: (id) => saved.has(id),
    ids: () => [...saved.keys()],
    pending: () => readBox().length,
    supported: hasCaches,
    on(fn) { listeners.add(fn); }
  };
})();
