/* Hlavná aplikácia prehrávača – knižnica, playlisty, fronta, prehrávanie, upload, nastavenia. */
(function () {
  'use strict';
  const P = window.Player;
  const BASE = P.BASE;
  const USER = window.PLAYER_USER || {};
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const fmtTime = (s) => {
    if (s === Infinity) return 'naživo';
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
  };
  const fmtLong = (s) => {
    s = Math.round(s || 0);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    if (s < 60) return `${s} s`;
    return h ? `${h} h ${m} min` : `${m} min`;
  };
  const fmtBytes = (b) => {
    const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (i ? b.toFixed(1) : b) + ' ' + u[i];
  };
  const plural = (n, one, few, many) => n === 1 ? one : (n >= 2 && n <= 4 ? few : many);
  const coverUrl = (t) => t && t.localCover ? t.localCover : t && t.cover && t.id > 0 ? `${BASE}cover.php?id=${t.id}&v=${t.cover}` : `${BASE}assets/icons/cover-default.svg`;
  /** Skladba je prehrateľná bez internetu (uložená offline alebo z priečinka v zariadení). */
  const playableOffline = (id) => id < 0 || OFF.has(id);
  const DEFAULT_COVER = `${BASE}assets/icons/cover-default.svg`;

  // ------------------------------------------------------------------ stav
  const S = {
    tracks: [], byId: new Map(), playlists: [], history: [], formats: {}, ffmpeg: false, maxUpload: 0,
    queue: [], orig: [], qi: -1, shuffle: false, repeat: 'off', context: '',
    countedPlay: false, sleepAt: 0, sleepEndOfTrack: false, sleepTimer: null, rate: 1,
    sort: 'artist', loaded: false
  };
  const audio = $('#audio');
  /** Druhý prvok: dohráva koniec skladby pri prelínaní (crossfade). */
  const audioB = new Audio();
  audioB.preload = 'auto';
  const STORE_KEY = 'player.state.' + USER.id;
  const isOn = () => (P.isOnline ? P.isOnline() : navigator.onLine);
  const OFF = window.PlayerOffline || { has: () => false, save() {}, remove() {}, clearAll() {}, scan: async () => {}, usage: async () => ({}), status: () => ({}), flush: async () => {}, clearPrivate: async () => {}, pending: () => 0, on() {}, ids: () => [], supported: false };
  const Engine = window.PlayerAudio ? window.PlayerAudio.Engine : null;
  if (Engine) Engine.attach(audio, audioB);

  // ------------------------------------------------------------------ nastavenia používateľa (synchronizujú sa so serverom)
  const PREF_DEFAULTS = {
    accent: 'violet', density: 'normal', font: 'md', covers: true, animations: true, npBlur: true, startView: 'library', albumCol: true,
    endAction: 'stop', lyricsAuto: true, xfade: 0, gapless: true, rg: false, resume: true, carAuto: false, skipUnsupported: true, noteAuto: true, noteNext: true, noteAhead: 20, noteOrder: 'play', noteWhere: 'lists', noteList: true, noteListF: true, noteListUp: true, notePanel: 'open', wrapNames: 'off', fields: { title: 'cut', artist: 'cut', album: 'cut', genre: 'hide', year: 'hide', track: 'hide', rating: 'cut', bpm: 'hide' }, eqPin: false, eqDockOpen: true, keys: {}, followCurrent: true, trackEnd: {}, plOrder: [], smart: [], folders: [], inFolder: {}, plTree: {}, afterTrack: 'next',
    tapWindow: 1500, fadeSec: 4, lyricsNet: false, tpTrack: {},
    alarm: { on: false, time: '07:00', days: [1, 2, 3, 4, 5], src: 'fav', vol: 0.6, ramp: 60, snooze: 10 },
    guards: { when: 'playing', stop: 'allow', skip: 'allow', seek: 'allow', tap: 'allow', media: 'allow', back: 'double', close: 'confirm' },
    protect: { on: false, stop: 'confirm', skip: 'confirm', seek: 'confirm', tap: 'queue', media: true, pin: '', kiosk: false },
    vu: 'led', vuColors: 'classic',
    autoResume: true, watchdog: true, wakeLock: 'off', coverTint: true, gestures: true, eqUser: [],
    offAuto: { fav: false, pls: [], recent: 0, wifi: false },
    an: { style: 'bars', bars: 48, colors: 'accent', sens: 50, smooth: 0.75, scale: 'log', peaks: true, gap: 2, np: true, list: true, listSize: 'm', pin: false }
  };
  const PREFS_KEY = 'player.prefs.' + USER.id;
  function mergePrefs(base, extra) {
    const out = JSON.parse(JSON.stringify(base));
    if (extra && typeof extra === 'object') {
      Object.keys(out).forEach(k => {
        if (!(k in extra)) return;
        if (out[k] && typeof out[k] === 'object') Object.assign(out[k], extra[k] || {});
        else if (typeof extra[k] === typeof out[k]) out[k] = extra[k];
      });
    }
    return out;
  }
  S.prefs = (() => { try { return mergePrefs(PREF_DEFAULTS, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch (e) { return mergePrefs(PREF_DEFAULTS, {}); } })();
  let prefsTimer = null;
  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(S.prefs)); } catch (e) { /* ignore */ }
    clearTimeout(prefsTimer);
    prefsTimer = setTimeout(() => { prefsTimer = null; P.api('prefs_save', { prefs: S.prefs }).catch(() => {}); }, 800);
  }
  // neuložené nastavenia odoslať hneď pri zatvorení / obnovení stránky
  const flushPrefs = () => {
    if (!prefsTimer) return;
    clearTimeout(prefsTimer); prefsTimer = null;
    try { fetch('api.php?action=prefs_save', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': window.PLAYER_CSRF || '' }, body: JSON.stringify({ prefs: S.prefs }) }); } catch (e) { /* ignore */ }
  };
  window.addEventListener('pagehide', flushPrefs);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPrefs(); });
  function getPref(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), S.prefs); }
  function setPref(path, value) {
    const keys = path.split('.'); let o = S.prefs;
    keys.slice(0, -1).forEach(k => { o = o[k]; });
    o[keys[keys.length - 1]] = value;
    savePrefs(); applyPrefs();
    if (path.startsWith('offAuto')) { scheduleAutoSync(500); renderSidePlaylists(); updOffAutoNav(); }
  }
  function applyPrefs() {
    const p = S.prefs, root = document.documentElement;
    root.setAttribute('data-accent', p.accent);
    root.setAttribute('data-density', p.density);
    if (p.wrapNames === 'lists') { p.wrapNames = 'off'; ['title', 'artist', 'album'].forEach(k => { p.fields[k] = 'wrap'; }); } // staršie nastavenie
    root.setAttribute('data-wrap', p.wrapNames || 'off');
    Object.entries(p.fields || {}).forEach(([k, v]) => root.setAttribute('data-f-' + k, v));
    root.setAttribute('data-font', p.font);
    root.setAttribute('data-vu', p.vu);
    root.classList.toggle('no-covers', !p.covers);
    root.classList.toggle('no-anim', !p.animations);
    root.classList.toggle('no-blur', !p.npBlur);
    root.classList.toggle('cover-tint', !!p.coverTint);
    root.classList.toggle('no-album-col', !p.albumCol);
    root.classList.toggle('vu-off', p.vu === 'off');
    root.classList.toggle('an-np-off', !p.an.np);
    root.classList.toggle('an-list-off', !p.an.list);
    root.setAttribute('data-dock', p.an.listSize);
    root.classList.toggle('dock-pinned', !!(p.an.pin && p.an.list));
    root.classList.toggle('eq-pinned', !!p.eqPin);
    root.classList.toggle('eqd-closed', !p.eqDockOpen);
    try { eqDockSync(true); } catch (e) { /* ekvalizér ešte nie je pripravený */ }
    const pin = document.getElementById('dock-pin');
    if (pin) { pin.classList.toggle('active', !!p.an.pin); pin.innerHTML = `<i class="bi ${p.an.pin ? 'bi-pin-angle-fill' : 'bi-pin-angle'}"></i>`; pin.title = p.an.pin ? 'Odopnúť vizualizáciu' : 'Pripnúť – vizualizácia bude vždy viditeľná'; }
    if (S.loaded) renderNote();
    updateProtect();
    updateWakeLock();
    if (!audio.paused) ensureEq();
    if (window.PlayerAudio) window.PlayerAudio.kick();
  }
  /** Prepojí ovládacie prvky s data-pref="cesta" na nastavenia. */
  function bindPrefs(box) {
    $$('[data-pref]', box).forEach(el => {
      const path = el.dataset.pref, v = getPref(path);
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
      const out = el.dataset.out ? $(el.dataset.out, box) : null;
      const show = () => { if (out) out.textContent = el.dataset.fmt === 'pct' ? Math.round(el.value * 100) + ' %' : el.value; };
      show();
      el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
        let val = el.type === 'checkbox' ? el.checked : el.value;
        if (el.type === 'range' || el.dataset.num !== undefined) val = +val;
        setPref(path, val); show();
        if (el.dataset.rerender !== undefined) render();
      });
    });
    $$('[data-pref-swatch]', box).forEach(b => {
      b.classList.toggle('active', b.dataset.prefSwatch === S.prefs.accent);
      b.addEventListener('click', () => { setPref('accent', b.dataset.prefSwatch); $$('[data-pref-swatch]', box).forEach(x => x.classList.toggle('active', x === b)); });
    });
  }

  function saveState() {
    if (S.loaded) refreshNotes();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        queue: S.queue, orig: S.orig, qi: S.qi, pos: audio.currentTime || 0, vol: audio.volume, muted: audio.muted,
        shuffle: S.shuffle, repeat: S.repeat, context: S.context, src: S.src || '', rate: S.rate, sort: S.sort
      }));
    } catch (e) { /* ignore */ }
  }
  function loadState() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ dáta
  async function loadAll() {
    const [state, tr, pl] = await Promise.all([P.api('state'), P.api('tracks'), P.api('playlists')]);
    window.PLAYER_CSRF = state.csrf;
    S.formats = state.formats; S.ffmpeg = state.ffmpeg; S.maxUpload = state.maxUpload; S.offerPasskey = state.offerPasskey; S.quota = state.quota;
    if (state.prefs && Object.keys(state.prefs).length) {
      S.prefs = mergePrefs(PREF_DEFAULTS, state.prefs);
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(S.prefs)); } catch (e) { /* ignore */ }
    }
    if (state.prefs && state.prefs.protect && !state.prefs.guards && state.prefs.protect.on) {
      const o = state.prefs.protect;
      S.prefs.guards = Object.assign({}, S.prefs.guards, { stop: o.stop || 'confirm', skip: o.skip || 'confirm', seek: o.seek || 'confirm', tap: o.tap || 'queue', media: o.media ? 'block' : 'allow' });
      S.prefs.protect.on = false; savePrefs();
    }
    applyPrefs();
    setTracks(tr.tracks);
    S.customOrder = Array.isArray(tr.order) ? tr.order : [];
    setPlaylists(pl);
    applyPending();
    S.loaded = true;
  }
  /**
   * Zmeny urobené bez internetu ešte čakajú na odoslanie, no údaje zo servera (z cache) ich nepoznajú –
   * preto ich po načítaní premietneme, aby sa po obnovení stránky offline nič „nestratilo“.
   */
  function applyPending() {
    let items = [];
    try { items = (OFF.pendingItems && OFF.pendingItems()) || []; } catch (e) { return; }
    for (const it of items) {
      const d = it.data || {}, t = d.id ? T(+d.id) : null;
      try {
        switch (it.action) {
          case 'prefs_save': if (d.prefs) { S.prefs = mergePrefs(PREF_DEFAULTS, d.prefs); applyPrefs(); } break;
          case 'favorite': if (t) t.fav = !!d.on; break;
          case 'track_ext': (Array.isArray(d.ids) ? d.ids : [d.id]).forEach(id => { const x = T(+id); if (x) extApply(x, d); }); break;
          case 'trim_save':
            if (!t) break;
            if (d.clear) { t.trim = null; break; }
            {
              const dur = t.duration || 0, s0 = +d.start || 0, e0 = +d.end || 0, fi = +d.fade_in || 0, fo = +d.fade_out || 0;
              const full = !dur || e0 <= 0 || e0 >= dur - 0.05;
              t.trim = s0 < 0.01 && full && !fi && !fo ? null : { s: s0, e: full ? null : e0, fi, fo };
            }
            break;
          case 'note_save':
            if (!t) break;
            t.note = !!(d.content && (/<img|<hr/i.test(d.content) || d.content.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()));
            noteCache.set(t.id, t.note ? d.content : '');
            break;
          case 'lyrics_save':
            if (!t) break;
            t.lyrics = d.lyrics && String(d.lyrics).trim() ? (/\[\d{1,3}:\d/.test(d.lyrics) ? 'sync' : 'text') : null;
            if (t.lyrics) lyrCache.set(t.id, parseLrc(d.lyrics)); else lyrCache.delete(t.id);
            break;
          case 'item_note_save': if (d.kind && d.ref) { const k = d.kind + ':' + d.ref; if (d.content) S.itemNotes.set(k, d.content); else S.itemNotes.delete(k); } break;
          case 'playlist_set': { const pl = S.playlists.find(p => p.id === +d.id); if (pl && Array.isArray(d.track_ids)) pl.tracks = d.track_ids.map(Number); break; }
          case 'playlist_add': { const pl = S.playlists.find(p => p.id === +d.id); if (pl && Array.isArray(d.track_ids)) pl.tracks.push(...d.track_ids.map(Number).filter(id => S.byId.has(id))); break; }
          case 'order_save': if (Array.isArray(d.track_ids)) S.customOrder = d.track_ids.map(Number); break;
        }
      } catch (e) { /* jedna chybná položka nezastaví ostatné */ }
    }
  }
  function setTracks(list) {
    const keep = S.byId ? [...S.byId.values()].filter(t => t.id < 0) : [];
    S.tracks = list;
    S.byId = new Map(list.map(t => [t.id, t]));
    keep.forEach(t => S.byId.set(t.id, t));
    (S.foreign || []).forEach(t => { if (!S.byId.has(t.id)) S.byId.set(t.id, t); });
  }
  /** Playlisty: vlastné + zdieľané so mnou (a cudzie skladby v nich – len v S.byId, nie v knižnici). */
  function setPlaylists(r) {
    S.members = r.members || {};
    S.playlists = (r.playlists || []).concat((r.shared || []).map(p => Object.assign(p, { shared: true })));
    S.foreign = (r.sharedTracks || []).map(t => Object.assign(t, { foreign: true }));
    S.foreign.forEach(t => { if (!S.tracks.some(x => x.id === t.id)) S.byId.set(t.id, t); });
    setItemNotes(r.item_notes);
  }
  async function reloadTracks() { const r = await P.api('tracks'); setTracks(r.tracks); if (Array.isArray(r.order)) S.customOrder = r.order; scheduleAutoSync(); }
  async function reloadPlaylists() { const r = await P.api('playlists'); setPlaylists(r); renderSidePlaylists(); scheduleAutoSync(); }
  /** Poznámky k playlistom (p:ID), zložkám (f:ID) a inteligentným playlistom (s:ID). */
  S.itemNotes = new Map();
  function setItemNotes(o) { if (o && typeof o === 'object') S.itemNotes = new Map(Object.entries(o)); }
  const itemNote = (key) => (key && S.itemNotes.get(key)) || '';
  function itemName(key) {
    const k = key[0], id = key.slice(2);
    if (k === 'p') { const p = S.playlists.find(x => x.id === +id); return p ? p.name : ''; }
    if (k === 'f') { const f = folders().find(x => x.id === id); return f ? f.name : ''; }
    if (k === 's') { const sp = smartLists().find(x => x.id === id); return sp ? sp.name : ''; }
    return '';
  }
  const ITEM_KIND = { p: 'playlistu', f: 'zložke', s: 'inteligentnému playlistu' };
  /**
   * Poznámky zoznamov k hranej hudbe v pravom paneli (podľa Nastavení): playlist (aj inteligentný),
   * zložka, z ktorej hrá, a voliteľne aj zložky, v ktorých playlist / zložka leží. Poradie: od najvyššej zložky.
   */
  function srcNoteKeys(key) {
    const k = key === undefined ? srcItemKey() : key; if (!k) return [];
    const p = S.prefs, out = [];
    const isFolder = k[0] === 'f';
    if (isFolder ? p.noteListF : p.noteList) out.push(k);
    if (p.noteListF && p.noteListUp) {
      const fid = isFolder ? (folders().find(x => x.id === k.slice(2)) || {}).parent : folderOf(k);
      if (fid) folderPath(fid).reverse().forEach(f => out.push('f:' + f.id));
    }
    return out.reverse().filter(x => itemNote(x));
  }
  /** Otvorený zoznam (playlist, zložka, album…) – podľa neho sa riadi panel poznámok vpravo. */
  const OPEN = { key: '', ids: [], on: false };
  const OPEN_ROUTES = ['playlist', 'folder', 'smart', 'album', 'artist', 'genre', 'favorites', 'recent', 'library', 'notes'];
  function setOpenList() {
    OPEN.on = OPEN_ROUTES.includes(route.name) && !$('#search').value.trim();
    OPEN.key = OPEN.on && ['playlist', 'folder', 'smart'].includes(route.name) ? { playlist: 'p', folder: 'f', smart: 's' }[route.name] + ':' + decodeURIComponent(route.arg || '') : '';
    OPEN.ids = OPEN.on ? currentList.map(t => t.id) : [];
  }
  /** Kľúč položky (p:/f:/s:), z ktorej hrá hudba. */
  function srcItemKey() {
    const m = (S.src || '').match(/^#(playlist|folder|smart)\/(.+)$/); if (!m) return '';
    return { playlist: 'p', folder: 'f', smart: 's' }[m[1]] + ':' + decodeURIComponent(m[2]);
  }
  const itemNoteBtn = (key) => `<button class="btn btn-outline-secondary btn-pill" data-item-note="${esc(key)}" title="${itemNote(key) ? 'Upraviť poznámku' : 'Pridať poznámku'}"><i class="bi ${itemNote(key) ? 'bi-journal-text' : 'bi-journal-plus'}"></i><span class="d-none d-sm-inline"> Poznámka</span></button>`;
  const INOTE_CLOSED = (() => { try { return new Set(JSON.parse(localStorage.getItem('player.inote.closed') || '[]')); } catch (e) { return new Set(); } })();
  const itemNoteBlock = (key) => {
    const h = itemNote(key); if (!h) return '';
    const closed = INOTE_CLOSED.has(key);
    const first = (() => { const d = document.createElement('div'); d.innerHTML = h; return (d.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140); })();
    return `<section class="item-note${closed ? ' closed' : ''}" data-inote="${esc(key)}">
      <div class="item-note-head" data-inote-toggle role="button" tabindex="0" aria-expanded="${!closed}">
        <span class="item-note-ico"><i class="bi bi-journal-text"></i></span><b>Poznámka</b>
        <span class="item-note-peek text-truncate">${esc(first)}</span>
        <button type="button" class="btn btn-sm btn-pill btn-outline-secondary item-note-edit" data-item-note="${esc(key)}"><i class="bi bi-pencil"></i><span class="d-none d-sm-inline"> Upraviť</span></button>
        <button type="button" class="btn btn-icon btn-sm item-note-chev" data-inote-toggle aria-label="${closed ? 'Rozbaliť' : 'Zbaliť'}" title="${closed ? 'Rozbaliť' : 'Zbaliť'}"><i class="bi bi-chevron-down"></i></button>
      </div><div class="note-view item-note-body">${h}</div></section>`;
  };
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-inote-toggle]'); if (!t || e.target.closest('[data-item-note]')) return;
    const sec = t.closest('[data-inote]'); if (!sec) return;
    const key = sec.dataset.inote, closed = !sec.classList.contains('closed');
    sec.classList.toggle('closed', closed);
    sec.querySelector('.item-note-head').setAttribute('aria-expanded', String(!closed));
    if (closed) INOTE_CLOSED.add(key); else INOTE_CLOSED.delete(key);
    try { localStorage.setItem('player.inote.closed', JSON.stringify([...INOTE_CLOSED])); } catch (err) { /* ignore */ }
  });
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.item-note-head[data-inote-toggle]')) { e.preventDefault(); e.target.click(); } });

  const T = (id) => S.byId.get(id);
  const current = () => (S.radio ? null : T(S.queue[S.qi]));

  // ------------------------------------------------------------------ prehrávanie
  function canPlay(t) {
    if (!t) return false;
    return audio.canPlayType(t.mime || '') !== '';
  }

  function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  function playList(ids, start = 0, context = '', force = false, src) {
    ids = ids.filter(id => S.byId.has(id));
    if (!ids.length) return;
    if (src === undefined) src = srcHash();
    if (!force && locked()) { switchGuard(ids[start] ?? ids[0], () => playList(ids, start, context, true, src)); return; }
    S.orig = ids.slice();
    S.context = context;
    S.src = src;
    if (S.shuffle) {
      const first = ids[start] ?? ids[0];
      S.queue = [first, ...shuffled(ids.filter((_, i) => i !== start))];
      playIndex(0);
    } else {
      S.queue = ids.slice();
      playIndex(start);
    }
  }

  function playIndex(i, autoplay = true, startAt = 0) {
    if (i < 0 || i >= S.queue.length) return;
    bookLeave();
    if (S.radio) { S.radio = null; renderRadioState(); }
    if (autoplay && !isOn() && !playableOffline(S.queue[i])) {
      let j = i;
      while (j < S.queue.length && !playableOffline(S.queue[j])) j++;
      if (j >= S.queue.length) { P.toast('Bez internetu sa dajú prehrať len skladby uložené offline.', 'warning', 5000); return; }
      P.toast('Preskočené skladby, ktoré nie sú uložené offline.', 'warning');
      i = j;
    }
    if (S.queue[i] !== S.queue[S.qi]) S.afterThis = '';
    if (S.queue[i] !== REC.trackId) { REC.tries = 0; REC.trackId = S.queue[i]; REC.okFor = 0; }
    REC.still = 0; REC.waitOnline = null; TS.net = false;
    S.qi = i;
    const t = current();
    if (!t) return;
    tpForTrack(t);
    S.countedPlay = false;
    if (autoplay) noteRecent(t.id);
    if (XF.on && !XF.starting) xfadeStop();
    else if (!XF.starting && Engine && Engine.built && Engine.fadeA) Engine.ramp(Engine.fadeA, 1, 0);
    XF.gapFor = 0;
    TRIMP.endFor = 0;
    const tr = trimOf(t);
    if (tr && !startAt && tr.s > 0) startAt = tr.s;
    // audiokniha: pokračovať od uloženej pozície
    if (!startAt && t.book && t.pos && (!t.duration || t.pos < t.duration - 10)) { startAt = t.pos; if (autoplay) P.toast('Pokračujem od ' + fmtTime(t.pos), 'secondary', 2500); }
    BOOK.id = t.id;
    const begin = (src) => {
      audio.src = src;
      applyTrackGain(true);
      if (S.prefs.rg && t.gain === null && t.id > 0) RG.enqueue(t.id, true);
      audio.playbackRate = S.rate;
      if (startAt) {
        audio.addEventListener('loadedmetadata', function once() { audio.currentTime = startAt; audio.removeEventListener('loadedmetadata', once); });
      }
      if (autoplay) {
        ensureEq();
        audio.play().catch(err => { if (err.name !== 'AbortError') P.toast('Prehrávanie zablokované – ťuknite na ▶', 'warning'); });
      }
    };
    if (t.id < 0) {
      // skladba z priečinka v zariadení – bez nahrávania na server
      S.intentPause = Date.now(); nativePause();
      LOCAL.src(t, autoplay).then(url => { if (current() === t && url) begin(url); }).catch(err => {
        if (current() !== t) return;
        P.toast(err.message || 'Súbor sa nepodarilo otvoriť.', 'warning', 6000);
        if (autoplay && err.code === 'missing' && S.prefs.skipUnsupported) setTimeout(() => next(false, true), 800);
      });
    } else begin(streamUrl(t));
    updateNowPlaying();
    saveState();
  }

  function toggle() {
    if (S.radio) { if (audio.paused) { ensureEq(); audio.play().catch(() => {}); } else audio.pause(); return; }
    if (!current()) {
      const ids = visibleTrackIds();
      if (ids.length) playList(ids, 0, currentViewTitle());
      return;
    }
    if (audio.paused) { ensureEq(); audio.play().catch(() => {}); } else guard('stop', () => audio.pause());
  }

  /** Čo sa stane po dohraní aktuálnej skladby: jednorazovo (S.afterThis) alebo uložené pre skladbu (prefs.trackEnd). */
  function afterThisAction() {
    const t = current(); if (!t) return 'next';
    return S.afterThis || (S.prefs.trackEnd && S.prefs.trackEnd[t.id]) || S.prefs.afterTrack || 'next';
  }
  function next(auto = false, force = false) {
    if (S.radio) { if (S.radio.pod) podStep(1, auto); else if (auto) radioReconnect('ended'); else radioStep(1); return; }
    if (!S.queue.length) return;
    if (!auto && !force && locked()) { guard('skip', () => next(false, true)); return; }
    if (auto && STAGE && STAGE.on && STAGE.stopEach) { stageAuto(); return; }
    if (auto) {
      const act = afterThisAction();
      S.afterThis = '';
      if (act === 'repeat') { audio.currentTime = trimStart(current()); audio.play(); updateAfterBtns(); return; }
      if (act === 'stop') { audio.pause(); audio.currentTime = 0; updateAfterBtns(); P.toast('Zastavené po skladbe (nastavenie „Po tejto skladbe“)'); return; }
      if (END_ACTIONS[act]) { S.autoAdvance = true; afterEnd(true, act); return; }
      S.autoAdvance = true;
    }
    if (auto && S.repeat === 'one') { audio.currentTime = trimStart(current()); audio.play(); return; }
    if (auto && S.sleepEndOfTrack) { S.sleepEndOfTrack = false; updateSleepLabel(); audio.pause(); return; }
    if (S.qi + 1 < S.queue.length) playIndex(S.qi + 1, true);
    else if (S.repeat === 'all') {
      if (S.shuffle) { S.queue = shuffled(S.orig); }
      playIndex(0, true);
    } else {
      afterEnd(auto);
    }
  }

  const AFTER_BASE = { next: ['bi-skip-end', 'Pokračovať ďalšou vo fronte'], stop: ['bi-stop-circle', 'Zastaviť'], repeat: ['bi-repeat-1', 'Prehrať skladbu znova'] };
  const AFTER_MORE = { library: 'ďalšie z knižnice', similar: 'podobné skladby', random: 'náhodné skladby', favorites: 'náhodné obľúbené', unplayed: 'ešte nepočúvané' };
  const AFTER_SHORT = { next: 'ďalšia', stop: 'zastaviť', repeat: 'znova', library: 'knižnica', similar: 'podobné', random: 'náhodné', favorites: 'obľúbené', unplayed: 'nepočúvané' };
  function afterLabel(act) { return AFTER_BASE[act] ? AFTER_BASE[act][1] : 'Potom ' + (AFTER_MORE[act] || act); }
  const afterIcon = (act) => act === 'stop' ? 'bi-stop-circle' : act === 'repeat' ? 'bi-repeat-1' : act === 'next' ? 'bi-signpost-split' : 'bi-shuffle';
  const trackException = () => { const t = current(); return t && S.prefs.trackEnd ? S.prefs.trackEnd[t.id] : undefined; };
  function updateAfterBtns() {
    const act = afterThisAction(), exc = trackException();
    $$('[data-after-btn]').forEach(b => {
      b.classList.toggle('active', act !== 'next');
      b.innerHTML = `<i class="bi ${afterIcon(act)}"></i>` + (b.dataset.afterBtn === 'label' && act !== 'next' ? ` <span>${esc(afterLabel(act))}</span>` : '');
      b.title = 'Po skončení skladby: ' + afterLabel(act) + (exc ? ' (výnimka pre túto skladbu)' : ' (platí pre každú skladbu)');
    });
    updateStatus();
  }
  function fillAfterMenu(menu) {
    const act = afterThisAction(), t = current(), exc = trackException();
    const item = (k, icon, label) => `<li><button class="dropdown-item${k === act ? ' active' : ''}" data-after="${k}"><i class="bi ${icon}"></i> ${esc(label)}</button></li>`;
    menu.innerHTML = `<li><h6 class="dropdown-header">Po skončení ${exc ? 'tejto skladby' : 'každej skladby'}</h6></li>`
      + Object.entries(AFTER_BASE).map(([k, [i, l]]) => item(k, i, l)).join('')
      + '<li><hr class="dropdown-divider"></li>'
      + Object.entries(AFTER_MORE).map(([k, l]) => item(k, 'bi-shuffle', 'Potom ' + l)).join('')
      + `<li><hr class="dropdown-divider"></li><li><label class="dropdown-item d-flex gap-2 align-items-center"><input type="checkbox" class="form-check-input m-0" data-after-remember${exc ? ' checked' : ''}${t ? '' : ' disabled'}> Výnimka len pre túto skladbu</label></li>`
      + `<li><div class="dropdown-item-text small text-body-secondary">${exc ? 'Pre ostatné skladby: ' + esc(afterLabel(S.prefs.afterTrack || 'next')) : 'Platí pre každú skladbu.'}<br>Keď dohrá celá fronta: ${esc(END_ACTIONS[S.prefs.endAction] || '')}</div></li>`;
  }
  function fillEndMenu(menu) {
    menu.innerHTML = '<li><h6 class="dropdown-header">Keď dohrá celá fronta</h6></li>' + Object.entries(END_ACTIONS).map(([k, l]) =>
      `<li><button class="dropdown-item${k === S.prefs.endAction ? ' active' : ''}" data-end="${k}">${esc(l)}</button></li>`).join('');
  }
  document.addEventListener('show.bs.dropdown', (e) => {
    const box = e.target.parentElement; if (!box) return;
    const am = box.querySelector('.after-menu'); if (am) fillAfterMenu(am);
    const em = box.querySelector('.end-menu'); if (em) fillEndMenu(em);
  });
  document.addEventListener('click', (e) => {
    const eb = e.target.closest('.end-menu [data-end]');
    if (eb) { setPref('endAction', eb.dataset.end); updateStatus(); P.toast('Koniec fronty: ' + END_ACTIONS[eb.dataset.end]); return; }
    const menu = e.target.closest('.after-menu'); if (!menu) return;
    const t = current();
    const rem = e.target.closest('[data-after-remember]');
    if (rem) {
      e.stopPropagation();
      if (!t) return;
      const tes = Object.assign({}, S.prefs.trackEnd || {});
      if (rem.checked) tes[t.id] = afterThisAction(); else delete tes[t.id];
      setPref('trackEnd', tes); updateAfterBtns(); fillAfterMenu(menu);
      if (rem.checked) P.toast('Vyberte, čo sa má stať po tejto skladbe – ostatné skladby to neovplyvní');
      return;
    }
    const b = e.target.closest('[data-after]'); if (!b) return;
    const a = b.dataset.after;
    S.afterThis = '';
    if (t && trackException()) {
      const tes = Object.assign({}, S.prefs.trackEnd || {});
      if (a === (S.prefs.afterTrack || 'next')) delete tes[t.id]; else tes[t.id] = a;
      setPref('trackEnd', tes);
      P.toast('Len pre túto skladbu: ' + afterLabel(a));
    } else {
      setPref('afterTrack', a);
      P.toast('Po každej skladbe: ' + afterLabel(a));
    }
    updateAfterBtns();
  });

  // ------------------------------------------------------------------ ochrana prehrávania
  /**
   * Každá funkcia má vlastné nastavenie (prefs.guards): povoliť / opýtať sa / zakázať.
   * Platí, keď hrá hudba (alebo vždy). Zámok 🔒 navyše dočasne zamkne všetko naraz.
   */
  const PROT = () => S.prefs.protect || {};
  const G = () => S.prefs.guards || {};
  const lockOn = () => !!(PROT().on && current());
  const guardsActive = () => !!(current() && (G().when === 'always' || !audio.paused));
  const locked = () => lockOn() || guardsActive();
  const LOCK_MODE = { stop: 'block', skip: 'block', seek: 'block', tap: 'queue', media: 'block', back: 'block', close: 'confirm' };
  function guardMode(kind) {
    if (lockOn()) return LOCK_MODE[kind];
    if (!guardsActive()) return 'allow';
    return G()[kind] || 'allow';
  }
  const PROT_TEXT = { stop: 'Naozaj zastaviť prehrávanie?', skip: 'Naozaj preskočiť na inú skladbu?', seek: 'Naozaj pretočiť skladbu?' };
  let protBusy = false;
  async function guard(kind, fn) {
    const mode = guardMode(kind);
    if (mode === 'allow') return fn();
    if (mode === 'block') { P.toast(lockOn() ? (PROT().pin ? '🔒 Prehrávač je zamknutý. Odomknete ho ťuknutím na zámok a zadaním PIN.' : '🔒 Prehrávač je zamknutý. Odomknete ho podržaním zámku.') : 'Táto akcia je v Nastaveniach → Ochrana prehrávania zakázaná.', 'warning'); return; }
    if (protBusy) return;
    protBusy = true;
    try {
      const ok = await dialog({ title: '🛡️ Ochrana prehrávania', text: PROT_TEXT[kind] || 'Naozaj?', ok: 'Áno' });
      if (ok) fn();
    } finally { protBusy = false; }
  }
  let lastTap = { id: 0, t: 0 };
  /** Ťuknutie na inú skladbu počas prehrávania. */
  async function switchGuard(id, fn) {
    if (current() && current().id === id) return fn();
    const mode = guardMode('tap');
    if (mode === 'allow') return fn();
    if (mode === 'block') { P.toast('Prepínanie skladieb počas hrania je v Nastaveniach zakázané.', 'warning'); return; }
    const again = lastTap.id === id && Date.now() - lastTap.t < Math.min(5000, Math.max(300, +S.prefs.tapWindow || 1500));
    lastTap = { id, t: Date.now() };
    if (again && mode !== 'confirm') { lastTap = { id: 0, t: 0 }; return fn(); }
    if (mode === 'queue') {
      if (S.queue[S.qi + 1] !== id) addToQueue([id], true);
      P.toast('🛡️ Zaradené ako ďalšia skladba. Ťuknite ešte raz na okamžité prehratie.');
    } else if (mode === 'double') {
      P.toast('🛡️ Ťuknite ešte raz na prehratie tejto skladby.');
    } else if (mode === 'confirm') {
      const t = T(id);
      if (protBusy) return;
      protBusy = true;
      try { if (await dialog({ title: '🔒 Ochrana prehrávania', text: `Prepnúť na „${t ? t.title : ''}“?`, ok: 'Prehrať' })) fn(); } finally { protBusy = false; }
    }
  }
  function updateProtect() {
    const on = !!PROT().on;
    document.documentElement.classList.toggle('protect-on', on);
    document.documentElement.classList.toggle('kiosk', on && !!PROT().kiosk);
    if (on && PROT().kiosk && KIOSK_BLOCKED.includes(route.name)) location.hash = '#library';
    updateStatus();
  }
  const KIOSK_BLOCKED = ['upload', 'settings', 'more'];
  /** PIN zámku – ukladá sa len jeho odtlačok (SHA-256), nie samotný PIN. */
  async function pinHash(pin) {
    const txt = 'player-pin:' + USER.id + ':' + pin;
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
      return 's1:' + [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 2166136261; for (let i = 0; i < txt.length; i++) { h ^= txt.charCodeAt(i); h = Math.imul(h, 16777619); }
    return 'f1:' + (h >>> 0).toString(16);
  }
  const PINTRY = { bad: 0, until: 0 };
  async function askPin(title, text) {
    if (Date.now() < PINTRY.until) { P.toast(`Príliš veľa pokusov. Skúste o ${Math.ceil((PINTRY.until - Date.now()) / 1000)} s.`, 'warning'); return null; }
    const inp = $('#dlg-input'); inp.inputMode = 'numeric';
    const v = await dialog({ title, text, input: '', password: true, ok: 'Potvrdiť' });
    inp.inputMode = '';
    return v;
  }
  /** Overí PIN (ak je nastavený). Vráti true, ak je správny alebo PIN nie je nastavený. */
  async function verifyPin(title = '🔒 Odomknúť prehrávač') {
    if (!PROT().pin) return true;
    const v = await askPin(title, PINTRY.bad ? 'Nesprávny PIN. Skúste znova.' : 'Zadajte PIN zámku.');
    if (v === null || v === '') return false;
    if (await pinHash(v) === PROT().pin) { PINTRY.bad = 0; return true; }
    PINTRY.bad++;
    if (PINTRY.bad >= 5) { PINTRY.bad = 0; PINTRY.until = Date.now() + 30000; P.toast('Nesprávny PIN 5×. Ďalší pokus o 30 s.', 'danger'); }
    else P.toast('Nesprávny PIN', 'danger');
    return false;
  }
  async function unlockPlayer() {
    if (!await verifyPin()) return;
    S.prefs.protect = Object.assign({}, PROT(), { on: false }); savePrefs(); applyPrefs();
    P.toast('🔓 Odomknuté – platia nastavenia ochrany pre jednotlivé funkcie');
    if (navigator.vibrate) try { navigator.vibrate(20); } catch (e) { /* ignore */ }
    if (route.name === 'settings') render();
  }
  async function setPin() {
    if (PROT().pin && !await verifyPin('Zmeniť PIN')) return;
    const a = await askPin('Nový PIN zámku', 'Zadajte 4 až 8 číslic.');
    if (!a) return;
    if (!/^\d{4,8}$/.test(a)) { P.toast('PIN musí mať 4 až 8 číslic.', 'warning'); return; }
    const b = await askPin('Nový PIN zámku', 'Zadajte PIN ešte raz pre kontrolu.');
    if (b !== a) { P.toast('PIN sa nezhoduje.', 'warning'); return; }
    S.prefs.protect = Object.assign({}, PROT(), { pin: await pinHash(a) }); savePrefs();
    P.toast('PIN zámku je nastavený', 'success'); render();
  }
  async function clearPin() {
    if (!PROT().pin || !await verifyPin('Zrušiť PIN')) return;
    S.prefs.protect = Object.assign({}, PROT(), { pin: '' }); savePrefs();
    P.toast('PIN zrušený – zámok sa odomyká podržaním'); render();
  }

  // ------------------------------------------------------------------ stavový pás (základné nastavenia vždy na očiach)
  const END_SHORT = { stop: 'zastaviť', repeat: 'znova od začiatku', library: 'knižnica', similar: 'podobné', random: 'náhodné', favorites: 'obľúbené', unplayed: 'nepočúvané' };
  const statusHtml = () => `
    <button type="button" class="st-chip on" data-action="karaoke-off" data-st="kara" title="Ťuknutím vypnete karaoke" hidden><i class="bi bi-mic-mute"></i> Karaoke: <b>vypnúť</b></button>
    <button type="button" class="st-chip st-src" data-action="go-source" data-st="src" hidden title="Prejsť na zoznam, z ktorého hrá hudba"><i class="bi bi-music-note-list"></i><span class="st-k">Hrá z:</span> <b></b></button>
    <div class="dropup st-wrap"><button type="button" class="st-chip" data-bs-toggle="dropdown" data-bs-popper-config='{"strategy":"fixed"}' data-st="after" title="Čo sa stane po skončení skladby"><i class="bi"></i><span class="st-k">Po skladbe:</span> <b></b></button><ul class="dropdown-menu shadow after-menu"></ul></div>
    <button type="button" class="st-chip" data-action="repeat" data-st="repeat" title="Opakovanie (R)"><i class="bi"></i><span class="st-k">Opakovanie:</span> <b></b></button>
    <button type="button" class="st-chip" data-action="shuffle" data-st="shuffle" title="Náhodné poradie (S)"><i class="bi bi-shuffle"></i><span class="st-k">Náhodne:</span> <b></b></button>
    <div class="dropup st-wrap"><button type="button" class="st-chip" data-bs-toggle="dropdown" data-bs-popper-config='{"strategy":"fixed"}' data-st="end" title="Čo sa stane, keď dohrá celá fronta"><i class="bi bi-flag"></i><span class="st-k">Koniec fronty:</span> <b></b></button><ul class="dropdown-menu shadow end-menu"></ul></div>
    <button type="button" class="st-chip" data-st="protect" data-protect-chip title="Zámok – kliknutím zamknete všetko, podržaním odomknete"><i class="bi"></i><span class="st-k">Zámok:</span> <b></b></button>
    <button type="button" class="st-chip" data-action="sleep-timer" data-st="sleep" hidden><i class="bi bi-moon-stars"></i> <b></b></button>
    <button type="button" class="st-chip" data-action="ab-clear" data-st="ab" hidden title="A–B slučka – ťuknutím zrušíte"><i class="bi bi-arrow-repeat"></i><span class="st-k">A–B:</span> <b></b></button>
    <button type="button" class="st-chip" data-action="speed" data-st="tempo" hidden title="Tempo a výška tónu"><i class="bi bi-speedometer2"></i><span class="st-k">Tempo:</span> <b></b></button>
    <button type="button" class="st-chip" data-action="go-alarm" data-st="alarm" hidden title="Budík"><i class="bi bi-alarm"></i> <b></b></button>
    <button type="button" class="st-chip" data-action="go-party" data-st="party" hidden title="Párty – návrhy hostí"><i class="bi bi-balloon-heart"></i><span class="st-k">Párty:</span> <b></b></button>`;
  $$('.pb-status').forEach(el => { el.innerHTML = statusHtml(); });
  function updateStatus() {
    if (!S.prefs) return;
    const act = afterThisAction(), exc = trackException(), p = PROT();
    const set = (k, on, text, icon) => $$(`[data-st="${k}"]`).forEach(b => {
      b.classList.toggle('on', !!on);
      b.querySelector('b').textContent = text;
      if (icon) b.querySelector('.bi').className = 'bi ' + icon;
    });
    set('after', act !== 'next', AFTER_SHORT[act] + (exc ? ' (táto)' : ''), afterIcon(act));
    set('repeat', S.repeat !== 'off', { off: 'vyp.', all: 'všetko', one: '1 skladba' }[S.repeat], S.repeat === 'one' ? 'bi-repeat-1' : 'bi-repeat');
    set('shuffle', S.shuffle, S.shuffle ? 'zap.' : 'vyp.');
    set('end', S.prefs.endAction !== 'stop', END_SHORT[S.prefs.endAction] || S.prefs.endAction);
    set('protect', p.on, p.on ? 'zap.' : 'vyp.', p.on ? 'bi-lock-fill' : 'bi-unlock');
    $$('[data-st="src"]').forEach(b => { const on = !!(current() && (S.src || S.context)); b.hidden = !on; b.querySelector('b').textContent = S.context || 'fronta'; b.classList.toggle('on', on && !audio.paused); });
    const sl = S.sleepEndOfTrack ? 'po skladbe' : S.sleepAt ? fmtTime((S.sleepAt - Date.now()) / 1000) : '';
    $$('[data-st="sleep"]').forEach(b => { b.hidden = !sl; b.querySelector('b').textContent = sl; b.classList.toggle('on', !!sl); });
    try { statusHooks(); } catch (e) { /* ešte nie je pripravené */ }
  }
  // zámok: klik zapne, podržanie vypne (aby sa nedal vypnúť omylom)
  (() => {
    let timer = null, longDone = false;
    document.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-protect-chip], [data-protect-btn]'); if (!b) return;
      longDone = false;
      if (!PROT().on || PROT().pin) return;
      b.classList.add('holding');
      timer = setTimeout(() => {
        longDone = true; b.classList.remove('holding');
        unlockPlayer();
      }, 800);
    });
    const cancel = () => { clearTimeout(timer); $$('.holding').forEach(x => x.classList.remove('holding')); };
    document.addEventListener('pointerup', cancel); document.addEventListener('pointercancel', cancel);
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-protect-chip], [data-protect-btn]'); if (!b) return;
      if (longDone) { longDone = false; return; }
      if (PROT().on) { if (PROT().pin) unlockPlayer(); else P.toast('🔒 Zámok je zapnutý. Odomknete ho podržaním (asi 1 sekundu).'); return; }
      S.prefs.protect = Object.assign({}, PROT(), { on: true }); savePrefs(); applyPrefs();
      P.toast('🔒 Zamknuté – prehrávanie sa nedá zastaviť, preskočiť ani zavrieť. ' + (PROT().pin ? 'Odomknete ťuknutím na zámok a PIN.' : 'Odomknete podržaním zámku.'));
    });
  })();

  const END_ACTIONS = {
    stop: 'Zastaviť prehrávanie',
    repeat: 'Prehrať frontu znova od začiatku',
    library: 'Pokračovať ďalšími skladbami z knižnice',
    similar: 'Pokračovať podobnými skladbami (interpret, album, žáner)',
    random: 'Pokračovať náhodnými skladbami',
    favorites: 'Pokračovať náhodnými obľúbenými',
    unplayed: 'Pokračovať skladbami, ktoré som ešte nepočúval'
  };
  /** Čo sa stane, keď dohrá posledná skladba vo fronte. */
  function afterEnd(auto, override) {
    const action = override || S.prefs.endAction;
    if (action === 'stop' || !S.tracks.length) {
      if (auto) { audio.pause(); audio.currentTime = 0; } else P.toast('Koniec fronty');
      return;
    }
    if (action === 'repeat') {
      if (S.shuffle) S.queue = shuffled(S.orig);
      playIndex(0, true); P.toast('Fronta hrá znova od začiatku');
      return;
    }
    const ids = plannedMore(action);
    PLAN.key = '';
    if (!ids.length) { if (auto) audio.pause(); P.toast('Nie je čo ďalej prehrať'); return; }
    if (override) { S.queue.splice(S.qi + 1, S.queue.length, ...ids); S.orig = S.queue.slice(); }
    else { S.queue.push(...ids); S.orig.push(...ids); }
    const labels = { library: 'Knižnica', similar: 'Podobné skladby', random: 'Náhodný výber', favorites: 'Obľúbené (náhodne)', unplayed: 'Nepočúvané' };
    S.context = labels[action] || 'Automaticky'; S.src = '';
    playIndex(S.qi + 1, true);
    P.toast('Pokračujem: ' + S.context);
  }
  /** Pokračovanie vybrané vopred (rovnaké, aké sa potom naozaj prehrá). */
  const PLAN = { key: '', ids: [] };
  function plannedMore(mode) {
    const key = mode + ':' + S.qi + ':' + S.queue[S.qi] + ':' + S.queue.length + ':' + S.tracks.length;
    if (PLAN.key !== key) { PLAN.key = key; PLAN.ids = pickMore(mode); }
    return PLAN.ids.filter(id => S.byId.has(id));
  }
  function pickMore(mode) {
    const recent = new Set(S.queue.slice(-150));
    const ok = (t) => !S.prefs.skipUnsupported || canPlay(t);
    let pool = S.tracks.filter(t => !recent.has(t.id) && ok(t));
    if (!pool.length) pool = S.tracks.filter(t => t.id !== S.queue[S.qi] && ok(t));
    if (mode === 'library') {
      const sorted = sortTracks(S.tracks, S.sort).filter(ok).map(t => t.id);
      const i = sorted.indexOf(S.queue[S.qi]);
      const rest = sorted.slice(i + 1).concat(sorted.slice(0, Math.max(0, i)));
      return (rest.filter(id => !recent.has(id)).length ? rest.filter(id => !recent.has(id)) : rest).slice(0, 50);
    }
    if (mode === 'favorites') { const f = pool.filter(t => t.fav); return shuffled((f.length ? f : S.tracks.filter(t => t.fav && ok(t))).map(t => t.id)).slice(0, 25); }
    if (mode === 'unplayed') { const u = pool.filter(t => !t.plays); return shuffled((u.length ? u : pool).map(t => t.id)).slice(0, 25); }
    if (mode === 'similar') {
      const seeds = S.queue.slice(-5).map(T).filter(Boolean);
      const scored = pool.map(t => {
        let sc = Math.random() * 1.5;
        seeds.forEach((s, k) => {
          const w = (k + 1) / seeds.length;
          if (t.artist && norm(t.artist) === norm(s.artist)) sc += 3 * w;
          if (t.album && norm(t.album) === norm(s.album)) sc += 2 * w;
          if (t.genre && norm(t.genre) === norm(s.genre)) sc += 2.5 * w;
          if (t.year && s.year && Math.abs(t.year - s.year) <= 3) sc += 1 * w;
        });
        if (t.fav) sc += 0.5;
        return [sc, t.id];
      }).sort((a, b) => b[0] - a[0]);
      return scored.slice(0, 15).map(x => x[1]);
    }
    return shuffled(pool.map(t => t.id)).slice(0, 25);
  }

  function prev(force = false) {
    if (S.radio) { radioStep(-1); return; }
    if (force !== true && locked()) { guard('skip', () => prev(true)); return; }
    if (audio.currentTime > 3 || S.qi <= 0) { audio.currentTime = 0; return; }
    playIndex(S.qi - 1, true);
  }

  function setShuffle(on) {
    S.shuffle = on;
    const cur = S.queue[S.qi];
    if (S.queue.length) {
      if (on) {
        S.queue = [cur, ...shuffled(S.orig.filter(id => id !== cur))];
        S.qi = 0;
      } else {
        S.queue = S.orig.slice();
        S.qi = Math.max(0, S.queue.indexOf(cur));
      }
    }
    updateButtons(); saveState();
    if (route.name === 'queue') render();
    P.toast(on ? 'Náhodné poradie zapnuté' : 'Náhodné poradie vypnuté');
  }
  function cycleRepeat() {
    S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off';
    updateButtons(); saveState();
    P.toast({ off: 'Opakovanie vypnuté', all: 'Opakovať všetko', one: 'Opakovať jednu skladbu' }[S.repeat]);
  }

  function addToQueue(ids, playNextFlag = false) {
    ids = ids.filter(id => S.byId.has(id));
    if (!ids.length) return;
    if (!S.queue.length) { playList(ids, 0, 'Fronta'); return; }
    if (playNextFlag) {
      S.queue.splice(S.qi + 1, 0, ...ids);
      const oi = S.orig.indexOf(S.queue[S.qi]);
      S.orig.splice(oi + 1, 0, ...ids);
    } else {
      S.queue.push(...ids); S.orig.push(...ids);
    }
    saveState();
    if (route.name === 'queue') render();
    P.toast(playNextFlag ? 'Zahrá sa ako ďalšie' : `Pridané do fronty (${ids.length})`);
  }

  function removeFromQueue(i) {
    if (i === S.qi) return;
    const id = S.queue[i];
    S.queue.splice(i, 1);
    const oi = S.orig.indexOf(id); if (oi >= 0) S.orig.splice(oi, 1);
    if (i < S.qi) S.qi--;
    saveState(); render();
  }
  function moveInQueue(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= S.queue.length) return;
    [S.queue[i], S.queue[j]] = [S.queue[j], S.queue[i]];
    if (S.qi === i) S.qi = j; else if (S.qi === j) S.qi = i;
    if (!S.shuffle) S.orig = S.queue.slice();
    saveState(); render();
  }
  function clearQueue() {
    const cur = S.queue[S.qi];
    S.queue = cur ? [cur] : []; S.orig = S.queue.slice(); S.qi = cur ? 0 : -1;
    saveState(); render();
  }

  // ------------------------------------------------------------------ odkiaľ hrá hudba (zoznam, playlist, zložka)
  /** Aktuálna stránka ako zdroj prehrávania (bez dočasných stránok). */
  function srcHash() {
    const h = location.hash || '#library';
    if (/^#(settings|upload|more|stats|visualizer|queue)\b/.test(h)) return S.src || '';
    if ($('#search') && $('#search').value.trim()) return '#search:' + $('#search').value.trim();
    return h;
  }
  function goSource() {
    closeNowPlaying(true); closeCtx();
    let h = S.radio ? (S.radio.pod ? '#podcast/' + S.radio.pid : '#radio') : (S.src || '');
    if (!h) { location.hash = '#queue'; return; }
    const reveal = () => setTimeout(() => {
      const t = current(); if (!t) return;
      const row = $(`.track-row[data-id="${t.id}"]`);
      if (row) { row.scrollIntoView({ block: 'center', behavior: S.prefs.animations ? 'smooth' : 'auto' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
    }, 120);
    if (h.startsWith('#search:')) { const q = h.slice(8); $('#search').value = q; if (location.hash === '#library') render(); else location.hash = '#library'; reveal(); return; }
    if ($('#search').value) $('#search').value = '';
    // zložka/playlist v strome: rozbaliť cestu
    const m = h.match(/^#(playlist|smart|folder)\/(.+)$/);
    if (m) {
      const id = decodeURIComponent(m[2]);
      const fid = m[1] === 'folder' ? id : folderOf((m[1] === 'playlist' ? 'p:' : 's:') + id);
      if (fid) { folderPath(fid).forEach(f => FOLD_OPEN.add(f.id)); saveFoldOpen(); renderSidePlaylists(); }
    }
    if (location.hash === h) { render(); } else location.hash = h;
    reveal();
  }
  /** Označí v menu (aj na stránke Playlisty) playlist / zložku / sekciu, z ktorej hrá hudba. */
  function markSource() {
    $$('.src-on, .src-in').forEach(el => el.classList.remove('src-on', 'src-in', 'src-paused'));
    $$('.src-ind').forEach(el => el.remove());
    const h = S.radio ? (S.radio.pod ? '#podcasts' : '#radio') : current() ? (S.src || '') : '';
    if (!h || h.startsWith('#search:')) return;
    const paused = audio.paused;
    const mark = (el, cls) => {
      if (!el) return;
      el.classList.add(cls); if (paused) el.classList.add('src-paused');
      if (cls === 'src-on' && !el.querySelector('.src-ind')) {
        const ind = document.createElement('span'); ind.className = 'src-ind'; ind.title = 'Odtiaľto hrá hudba'; ind.innerHTML = '<span></span><span></span><span></span>';
        const before = el.querySelector('.tree-n, .pl-drag, .tree-play'); if (before) before.before(ind); else el.appendChild(ind);
      }
    };
    const m = h.match(/^#(\w+)(?:\/(.+))?$/); if (!m) return;
    const type = m[1], id = m[2] ? decodeURIComponent(m[2]) : '';
    let fid = '';
    if (type === 'playlist') {
      $$(`#side-playlists [data-pl-link="${CSS.escape(id)}"]`).forEach(el => mark(el, 'src-on'));
      $$(`.tree-page [data-tree-item="p:${CSS.escape(id)}"]`).forEach(el => mark(el, 'src-on'));
      fid = folderOf('p:' + id);
    } else if (type === 'smart') {
      $$(`#side-playlists [data-smart-link="${CSS.escape(id)}"]`).forEach(el => mark(el, 'src-on'));
      $$(`.tree-page [data-tree-item="s:${CSS.escape(id)}"]`).forEach(el => mark(el, 'src-on'));
      fid = folderOf('s:' + id);
    } else if (type === 'folder') {
      $$(`#side-playlists [data-folder-link="${CSS.escape(id)}"]`).forEach(el => mark(el, 'src-on'));
      $$(`.tree-page [data-tree-item="f:${CSS.escape(id)}"] > .tree-row`).forEach(el => mark(el, 'src-on'));
      const f = folders().find(x => x.id === id); fid = f ? f.parent : '';
    } else {
      const nav = { album: 'albums', artist: 'artists', genre: 'genres', year: 'year' }[type] || type;
      $$(`.sidebar a.nav-link[data-nav="${CSS.escape(nav)}"], .bottom-nav a[data-nav="${CSS.escape(nav)}"], .more-list a[href="#${CSS.escape(nav)}"]`).forEach(el => mark(el, 'src-on'));
      // položka v zbalenej skupine bočného menu → bodka pri skupine; na mobile bez tlačidla dole → bodka pri „Viac“
      $$(`.sidebar a.nav-link[data-nav="${CSS.escape(nav)}"]`).forEach(el => { const g = el.closest('[data-side-group]'); if (g) mark($('.side-group-head', g), 'src-in'); });
      if (!$(`.bottom-nav a[data-nav="${CSS.escape(nav)}"]`)) mark($('.bottom-nav a[data-nav="more"]'), 'src-in');
    }
    if (fid) folderPath(fid).forEach(f => {
      $$(`#side-playlists [data-folder-link="${CSS.escape(f.id)}"]`).forEach(el => mark(el, 'src-in'));
      $$(`.tree-page [data-tree-item="f:${CSS.escape(f.id)}"] > .tree-row`).forEach(el => mark(el, 'src-in'));
    });
    if (['playlist', 'smart', 'folder'].includes(type)) $$('.sidebar [data-side-toggle="pl"], .bottom-nav a[data-nav="playlists"]').forEach(el => mark(el, 'src-in'));
  }
  audio.addEventListener('play', () => { markSource(); updateStatus(); });
  audio.addEventListener('pause', () => { markSource(); updateStatus(); });

  // ------------------------------------------------------------------ UI prehrávača
  function updateNowPlaying() {
    topState();
    const t = current();
    const title = S.radio ? (S.radio.now && !S.radio.pod ? S.radio.now : S.radio.name) : t ? t.title : 'Nič nehrá';
    const artist = S.radio ? (S.radio.pod ? 'Podcast · ' + S.radio.genre : (S.radio.now ? S.radio.name : 'Internetové rádio') + (S.radio.genre && !S.radio.now ? ' · ' + S.radio.genre : '')) : t ? (t.artist || 'Neznámy interpret') + (t.album ? ' · ' + t.album : '') + (t.foreign && t.owner ? ' · od ' + t.owner : '') : 'Vyberte skladbu';
    $('#pb-title').textContent = title; $('#pb-artist').textContent = artist;
    $('#np-title').textContent = title; $('#np-artist').textContent = artist;
    const c = S.radio && S.radio.pod ? `${BASE}podcast.php?img=${S.radio.pid}` : coverUrl(t);
    $('#pb-cover').src = c; $('#np-cover').src = c;
    $('#np-bg').style.backgroundImage = `url("${c}")`;
    coverTint(t);
    $('#np-context').textContent = S.context ? 'Hrá z: ' + S.context : 'Práve hrá';
    $('#np-context').classList.toggle('np-src-link', !!(S.src || S.context));
    if (S.loaded) updNoteRoute();
    markSource();
    document.title = S.radio ? `${title} – ${S.radio.pod ? 'podcast' : 'rádio'}` : t ? `${t.title} – ${t.artist || ''}` : 'Prehrávač';
    updateFav();
    npRating();
    renderChapters();
    refreshNotes();
    updateAfterBtns();
    if (S.autoAdvance && S.prefs.followCurrent && t) {
      const row = $(`.track-row[data-id="${t.id}"]`);
      if (row) {
        const r = row.getBoundingClientRect();
        if (r.top < 120 || r.bottom > window.innerHeight - 110) row.scrollIntoView({ block: 'center', behavior: S.prefs.animations ? 'smooth' : 'auto' });
      }
    }
    S.autoAdvance = false;
    $$('.track-row').forEach(r => r.classList.toggle('playing', !!(t && +r.dataset.id === t.id)));
    if ('mediaSession' in navigator && t) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: t.artist, album: t.album,
        artwork: [{ src: new URL(c, location.href).href, sizes: '600x600', type: t.cover ? 'image/jpeg' : 'image/svg+xml' }]
      });
    }
    if (t && !canPlay(t)) P.toast(`Formát ${t.format.toUpperCase()} tento prehliadač možno neprehrá.`, 'warning', 5000);
    if (S.radio && !S.radio.pod && S.radio.now && 'mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: S.radio.now, artist: S.radio.name, album: 'Internetové rádio' });
    try { npHooks(); } catch (e) { /* ešte nie je pripravené */ }
  }
  function updateFav() {
    const t = current();
    const on = t && t.fav;
    [$('#pb-fav'), $('#np-fav')].forEach(b => {
      b.innerHTML = `<i class="bi ${on ? 'bi-heart-fill text-danger' : 'bi-heart'}"></i>`;
      b.disabled = !t;
    });
  }
  function updateButtons() {
    const playIcon = audio.paused ? 'bi-play-fill' : 'bi-pause-fill';
    $('#btn-play').innerHTML = `<i class="bi ${playIcon}"></i>`;
    $('#np-play').innerHTML = `<i class="bi ${playIcon}"></i>`;
    ['#btn-shuffle', '#np-shuffle'].forEach(s => $(s).classList.toggle('active', S.shuffle));
    const rIcon = S.repeat === 'one' ? 'bi-repeat-1' : 'bi-repeat';
    ['#btn-repeat', '#np-repeat'].forEach(s => { $(s).classList.toggle('active', S.repeat !== 'off'); $(s).innerHTML = `<i class="bi ${rIcon}"></i>`; });
    const vIcon = audio.muted || audio.volume === 0 ? 'bi-volume-mute' : audio.volume < 0.5 ? 'bi-volume-down' : 'bi-volume-up';
    $('#btn-mute').innerHTML = `<i class="bi ${vIcon}"></i>`;
    $('#volume').value = audio.muted ? 0 : audio.volume; $('#np-volume').value = audio.muted ? 0 : audio.volume;
    $('#np-speed').textContent = tempoLabel();
    document.body.classList.toggle('is-playing', !audio.paused);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
    updateStatus();
  }
  let seeking = false;
  function updateProgress() {
    const d = audio.duration || (current() && current().duration) || 0;
    const c = audio.currentTime || 0;
    if (!seeking) {
      const v = d ? Math.round(c / d * 1000) : 0;
      $('#seek').value = v; $('#np-seek').value = v;
      $('#seek').style.setProperty('--p', v / 10 + '%'); $('#np-seek').style.setProperty('--p', v / 10 + '%');
    }
    $('#mini-progress').style.width = (d ? c / d * 100 : 0) + '%';
    $('#t-cur').textContent = fmtTime(c); $('#np-cur').textContent = fmtTime(c);
    $('#t-dur').textContent = fmtTime(d); $('#np-dur').textContent = fmtTime(d);
    if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && d && isFinite(d)) {
      try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d), playbackRate: audio.playbackRate }); } catch (e) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ jasný stav prehrávača v hornej lište
  const TS = { waiting: false, error: false, sec: -1, net: false };
  function topState() {
    const box = $('#top-state'); if (!box) return;
    const t = current() || (S.radio ? { title: S.radio.now && !S.radio.pod ? S.radio.now + ' (' + S.radio.name + ')' : S.radio.name, artist: '' } : null);
    let st, label;
    if (!t) { st = 'stop'; label = 'Zastavené'; }
    else if (TS.net) { st = 'wait'; label = 'Čaká na internet'; }
    else if (TS.error) { st = 'err'; label = 'Chyba'; }
    else if (!audio.paused && (TS.waiting || audio.readyState < 3)) { st = 'load'; label = 'Načítava'; }
    else if (!audio.paused) { st = 'play'; label = 'Hrá'; }
    else if (audio.currentTime < 0.05 || audio.ended) { st = 'stop'; label = 'Zastavené'; }
    else { st = 'pause'; label = 'Pozastavené'; }
    if (box.dataset.st !== st) {
      box.dataset.st = st;
      $('.ts-label', box).textContent = label;
      $('#ts-play').innerHTML = `<i class="bi ${audio.paused ? 'bi-play-fill' : 'bi-pause-fill'}"></i>`;
      $('#ts-play').setAttribute('aria-label', audio.paused ? 'Prehrať' : 'Pozastaviť');
    }
    const title = t ? (t.title + (t.artist ? ' – ' + t.artist : '')) : 'Nič nehrá';
    if ($('.ts-title', box).textContent !== title) $('.ts-title', box).textContent = title;
    const src = S.radio ? (S.radio.pod ? 'z: Podcasty' : 'z: Rádiá') : t && S.context ? 'z: ' + S.context : '';
    if ($('.ts-src', box).textContent !== src) $('.ts-src', box).textContent = src;
    const d = audio.duration, c = audio.currentTime;
    const tm = t ? fmtTime(c) + (isFinite(d) && d > 0 ? ' / ' + fmtTime(d) : '') : '';
    if ($('.ts-time', box).textContent !== tm) $('.ts-time', box).textContent = tm;
    box.title = t ? `${label}: ${title}${src ? ' (' + src + ')' : ''}` : 'Nič nehrá';
  }
  ['play', 'pause', 'ended', 'loadstart', 'emptied', 'seeked', 'loadedmetadata'].forEach(ev => audio.addEventListener(ev, () => { if (ev === 'loadstart') TS.error = false; topState(); }));
  audio.addEventListener('waiting', () => {
    TS.waiting = true; topState();
    // výpadok siete: nečakať na strážcu (12 s) – po 4 s bez dát overiť pripojenie
    const t = current(); clearTimeout(TS.netTimer);
    if (!t && S.radio && !S.radio.pod) {
      const r = S.radio;
      TS.netTimer = setTimeout(async () => { if (S.radio !== r || audio.paused || audio.readyState >= 3 || CAST.on) return; if (!(await OFF.probe())) radioReconnect('net'); }, 4000);
      return;
    }
    if (!t || playableOffline(t.id)) return;
    TS.netTimer = setTimeout(async () => {
      if (current() !== t || audio.paused || audio.readyState >= 3 || CAST.on) return;
      if (!(await OFF.probe())) recover('net');
    }, 4000);
  });
  audio.addEventListener('playing', () => { TS.waiting = false; TS.error = false; TS.net = false; clearTimeout(TS.netTimer); topState(); });
  audio.addEventListener('canplay', () => { TS.waiting = false; topState(); });
  audio.addEventListener('error', () => { if (audio.getAttribute('src')) { TS.error = true; topState(); } });
  audio.addEventListener('timeupdate', () => { const s0 = Math.floor(audio.currentTime); if (s0 !== TS.sec) { TS.sec = s0; topState(); } });
  $('#ts-play').addEventListener('click', () => toggle());
  audio.addEventListener('play', () => { updateButtons(); ensureEq(); if (window.PlayerAudio) window.PlayerAudio.kick(); });
  audio.addEventListener('pause', () => { updateButtons(); saveState(); });
  audio.addEventListener('volumechange', updateButtons);
  audio.addEventListener('timeupdate', () => {
    updateProgress();
    const t = current();
    if (t && !S.countedPlay && audio.currentTime > Math.min(30, (audio.duration || 60) / 2)) {
      S.countedPlay = true;
      t.plays++; t.last_played = new Date().toISOString();
      if (t.id > 0) P.api('played', { id: t.id, duration: audio.duration || 0 }).catch(() => {});
    }
  });
  audio.addEventListener('loadedmetadata', () => {
    const t = current();
    if (t && !t.duration && isFinite(audio.duration)) t.duration = audio.duration;
    updateProgress();
  });
  audio.addEventListener('ended', () => next(true));

  // ------------------------------------------------------------------ orezanie skladby pri prehrávaní (bez úpravy súboru)
  const TRIMP = { endFor: 0, timer: null };
  function trimOf(t) { return t && t.id > 0 && t.trim ? t.trim : null; }
  function trimStart(t) { const tr = trimOf(t); return tr ? tr.s : 0; }
  function streamUrl(t) { return `${BASE}stream.php?id=${t.id}` + (t.v ? '&v=' + t.v : ''); }
  /** Zosilnenie na začiatku a stlmenie na konci orezaného úseku (cez Web Audio, ak beží). */
  function trimEnvelope() {
    const tr = trimOf(current());
    if (!tr || !(tr.fi > 0 || tr.fo > 0) || XF.on || !Engine || !Engine.built || !Engine.fadeA) return;
    const g = Engine.fadeA.gain, now = Engine.ctx.currentTime, c = audio.currentTime, rate = audio.playbackRate || 1;
    const end = tr.e || audio.duration;
    let v = 1;
    if (tr.fi > 0 && c < tr.s + tr.fi) v = Math.max(0, (c - tr.s) / tr.fi);
    if (tr.fo > 0 && isFinite(end) && c > end - tr.fo) v = Math.min(v, Math.max(0, (end - c) / tr.fo));
    g.cancelScheduledValues(now); g.setValueAtTime(v, now);
    if (audio.paused) return;
    if (tr.fi > 0 && c < tr.s + tr.fi) g.linearRampToValueAtTime(1, now + (tr.s + tr.fi - c) / rate);
    if (tr.fo > 0 && isFinite(end) && c < end) {
      const fs = end - tr.fo;
      if (c < fs) g.setValueAtTime(1, now + (fs - c) / rate);
      g.linearRampToValueAtTime(0, now + Math.max(0.02, (end - c) / rate));
    }
  }
  ['playing', 'seeked', 'ratechange'].forEach(ev => audio.addEventListener(ev, trimEnvelope));
  audio.addEventListener('seeked', () => { TRIMP.endFor = 0; clearTimeout(TRIMP.timer); });
  function trimEnd(t) {
    if (current() !== t || XF.on) return;
    if (!willAdvance() && afterThisAction() === 'next' && S.repeat !== 'one' && !S.sleepEndOfTrack) {
      // koniec fronty – zastaviť na konci orezaného úseku
      audio.pause(); audio.currentTime = trimStart(t); afterEnd(true); return;
    }
    next(true);
  }
  audio.addEventListener('timeupdate', () => {
    const t = current(), tr = trimOf(t);
    if (!tr || !tr.e || audio.paused || TRIMP.endFor === t.id) return;
    const left = (tr.e - audio.currentTime) / (audio.playbackRate || 1);
    if (left > 1.2) return;
    TRIMP.endFor = t.id; clearTimeout(TRIMP.timer);
    if (left <= 0.05) { trimEnd(t); return; }
    TRIMP.timer = setTimeout(() => {
      if (current() === t && !audio.paused && audio.currentTime >= tr.e - 0.35) trimEnd(t); else TRIMP.endFor = 0;
    }, Math.max(0, left * 1000 - 30));
  });

  // ------------------------------------------------------------------ prelínanie, bez medzier, vyrovnanie hlasitosti
  const XF = { on: false, starting: false, timer: null, iv: null, gapFor: 0, prefetched: 0 };
  /** Dohraná skladba plynule prejde do ďalšej len vtedy, keď by aj tak automaticky pokračovala ďalšou. */
  function willAdvance() {
    if (STAGE && STAGE.on && STAGE.stopEach) return false;
    if (S.repeat === 'one' || S.sleepEndOfTrack || afterThisAction() !== 'next') return false;
    return S.qi + 1 < S.queue.length || S.repeat === 'all';
  }
  function nextTrackId() {
    if (S.qi + 1 < S.queue.length) return S.queue[S.qi + 1];
    return S.repeat === 'all' && !S.shuffle ? S.queue[0] : 0;
  }
  function xfadeStop() {
    clearTimeout(XF.timer); clearInterval(XF.iv);
    XF.on = false;
    audioB.pause(); audioB.removeAttribute('src'); try { audioB.load(); } catch (e) { /* ignore */ }
    if (Engine && Engine.fadeA) Engine.ramp(Engine.fadeA, 1, 0.08);
  }
  function xfadeStart(len) {
    XF.on = true;
    const graph = !!(Engine && Engine.built && Engine.fadeB);
    audioB.src = audio.currentSrc || audio.src;
    audioB.currentTime = audio.currentTime;
    audioB.playbackRate = audio.playbackRate;
    audioB.volume = audio.volume; audioB.muted = audio.muted;
    if (graph) {
      Engine.ramp(Engine.rgB, Engine.rgA.gain.value, 0);
      Engine.ramp(Engine.fadeB, 1, 0);
      audioB.addEventListener('playing', function f() { audioB.removeEventListener('playing', f); Engine.ramp(Engine.fadeB, 0, Math.max(0.3, audioB.duration - audioB.currentTime || len)); });
    } else {
      // bez Web Audio stíšime prvok postupne (na iPhone sa hlasitosť prvku nedá meniť – tam skladba len doznie)
      const v0 = audio.volume, t0 = performance.now();
      XF.iv = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / (len * 1000)); try { audioB.volume = v0 * (1 - k); } catch (e) { /* ignore */ } }, 60);
    }
    audioB.play().catch(() => {});
    XF.starting = true;
    if (graph) Engine.ramp(Engine.fadeA, 0, 0);
    next(true);
    XF.starting = false;
    if (graph) Engine.ramp(Engine.fadeA, 1, len, 0);
    XF.timer = setTimeout(xfadeStop, len * 1000 + 400);
  }
  audioB.addEventListener('ended', () => { if (XF.on) xfadeStop(); });
  audio.addEventListener('pause', () => { setTimeout(() => { if (XF.on && audio.paused) xfadeStop(); }, 300); });
  audio.addEventListener('timeupdate', () => {
    const t = current(), trm = trimOf(t);
    const d = trm && trm.e ? Math.min(trm.e, audio.duration || trm.e) : audio.duration;
    if (audio.paused || !t || !isFinite(d) || d <= 0 || CAST.on) return;
    const left = (d - audio.currentTime) / (audio.playbackRate || 1);
    const xf = +S.prefs.xfade || 0;
    // načítať ďalšiu skladbu dopredu, aby prechod nemal medzeru
    const nid = nextTrackId();
    if (nid > 0 && XF.prefetched !== nid && left < 25 && !OFF.has(nid) && isOn() && (xf > 0 || S.prefs.gapless)) {
      XF.prefetched = nid;
      fetch(streamUrl(T(nid) || { id: nid }), { credentials: 'same-origin' }).then(r => r.blob()).catch(() => {});
    }
    if (XF.on) return;
    if (xf > 0 && d > xf * 2 + 4 && left <= xf && left > 0.4 && willAdvance()) { xfadeStart(left); return; }
    if (!xf && S.prefs.gapless && left < 0.6 && XF.gapFor !== t.id && willAdvance()) {
      // prehliadač hlási koniec až s oneskorením – ďalšiu skladbu spustíme presne v čase konca
      XF.gapFor = t.id;
      const id = t.id;
      setTimeout(() => { const c = current(); if (c && c.id === id && !audio.paused && !audio.ended) next(true); }, Math.max(0, left * 1000 - 40));
    }
  });

  // ------------------------------------------------------------------ Chromecast / AirPlay (Remote Playback API)
  /**
   * Hlavný prvok audio ide cez Web Audio (ekvalizér, vizualizácia), a taký prehliadače na iné zariadenie neposielajú.
   * Preto má cast vlastný prvok, ktorý dostane dočasný podpísaný odkaz na skladbu (zariadenie si ju stiahne samo).
   * Lokálny prehrávač počas castu beží potichu a riadi frontu, čas a ovládanie; cast prvok ho zrkadlí.
   */
  const CAST = { el: null, on: false, avail: false, kind: '', forId: 0, syncing: false, localMuted: false, watched: false };
  (() => {
    const el = document.createElement('audio');
    const airplay = !!window.WebKitPlaybackTargetAvailabilityEvent;
    if (!airplay && !('remote' in el)) return;
    el.preload = 'none'; el.setAttribute('x-webkit-airplay', 'allow');
    CAST.el = el; CAST.kind = airplay ? 'airplay' : 'remote';
    if (airplay) {
      el.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => { CAST.avail = e.availability === 'available'; castUi(); });
      el.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => { if (el.webkitCurrentPlaybackTargetIsWireless) castStart(); else castStop(); });
    } else {
      el.remote.onconnecting = () => castUi('connecting');
      el.remote.onconnect = () => castStart();
      el.remote.ondisconnect = () => castStop();
    }
    el.addEventListener('timeupdate', () => {
      if (!CAST.on || audio.seeking || el.paused) return;
      if (Math.abs(audio.currentTime - el.currentTime) > 1.5) { CAST.syncing = true; audio.currentTime = el.currentTime; setTimeout(() => { CAST.syncing = false; }, 400); }
    });
    el.addEventListener('error', () => { if (CAST.on && el.src) P.toast('Zariadenie nevie prehrať túto skladbu (formát alebo sieť).', 'warning', 5000); });
  })();
  function castUi(state) {
    const show = !!CAST.el && (CAST.avail || CAST.on);
    ['#btn-cast', '#np-cast'].forEach(sel => {
      const b = $(sel); if (!b) return;
      b.classList.toggle('d-none', !show);
      b.classList.toggle('active', CAST.on);
      b.classList.toggle('connecting', state === 'connecting');
      b.innerHTML = `<i class="bi ${CAST.on ? 'bi-cast text-primary' : 'bi-cast'}"></i>${sel === '#np-cast' ? (CAST.on ? ' Prehráva sa na zariadení' : ' Prehrať na zariadení') : ''}`;
      b.title = CAST.on ? 'Prehráva sa na inom zariadení – kliknutím odpojíte' : (CAST.kind === 'airplay' ? 'Prehrať cez AirPlay' : 'Prehrať na Chromecast / inom zariadení');
    });
    document.body.classList.toggle('casting', CAST.on);
  }
  async function castPrepare(t) {
    if (!CAST.el || !t || t.id < 0 || CAST.forId === t.id || !isOn()) return;
    CAST.forId = t.id;
    try {
      const r = await P.api('cast_url', { id: t.id }, { noQueue: true, noReauth: true });
      if (CAST.forId !== t.id) return;
      CAST.el.src = r.url;
      if (!CAST.watched && CAST.kind === 'remote') {
        CAST.watched = true;
        CAST.el.remote.watchAvailability(a => { CAST.avail = a; castUi(); })
          .catch(() => { CAST.avail = true; castUi(); }); // prehliadač nevie sledovať dostupnosť – tlačidlo necháme
      }
      if (CAST.on) { CAST.el.playbackRate = audio.playbackRate; if (!audio.paused) CAST.el.play().catch(() => {}); }
    } catch (e) { CAST.forId = 0; if (CAST.on) P.toast('Skladbu sa nepodarilo poslať do zariadenia: ' + e.message, 'warning'); }
  }
  function castLocalSilence(on) {
    if (Engine && (on ? Engine.ensure() : Engine.built) && Engine.out) { Engine.ramp(Engine.out, on ? 0 : 1, 0.15); return; }
    if (on && !audio.muted) { audio.muted = true; CAST.localMuted = true; }
    if (!on && CAST.localMuted) { audio.muted = false; CAST.localMuted = false; }
  }
  function castStart() {
    if (CAST.on) return;
    CAST.on = true;
    if (XF.on) xfadeStop();
    castLocalSilence(true);
    const el = CAST.el;
    const syncTime = () => { try { el.currentTime = audio.currentTime || 0; } catch (e) { /* ignore */ } };
    if (el.readyState > 0) syncTime(); else el.addEventListener('loadedmetadata', syncTime, { once: true });
    el.playbackRate = audio.playbackRate;
    if (!audio.paused) el.play().catch(() => {});
    castUi(); updateButtons();
    P.toast(CAST.kind === 'airplay' ? 'Prehráva sa cez AirPlay' : 'Prehráva sa na pripojenom zariadení', 'success');
  }
  function castStop() {
    if (!CAST.on) return;
    CAST.on = false;
    const t = CAST.el.currentTime;
    CAST.el.pause();
    if (!audio.paused) audio.pause();
    if (t > 0 && isFinite(t)) audio.currentTime = t;
    castLocalSilence(false);
    castUi(); updateButtons();
    P.toast('Zariadenie odpojené – pokračujte tlačidlom Prehrať');
  }
  async function castPrompt() {
    const el = CAST.el;
    if (!el) { P.toast('Tento prehliadač neumožňuje posielať zvuk do iných zariadení.', 'warning'); return; }
    if (!el.src) { P.toast('Najprv spustite skladbu', 'warning'); castPrepare(current()); return; }
    try {
      if (CAST.kind === 'airplay') el.webkitShowPlaybackTargetPicker();
      else await el.remote.prompt();
    } catch (e) {
      const m = { NotFoundError: 'Nenašlo sa žiadne zariadenie v sieti (Chromecast musí byť v rovnakej Wi-Fi).', NotSupportedError: 'Tento prehliadač alebo zariadenie cast nepodporuje.', NotAllowedError: '' }[e.name];
      if (m !== '') P.toast(m || ('Cast zlyhal: ' + e.message), 'warning', 6000);
    }
  }
  window.PlayerCast = { state: CAST, start: castStart, stop: castStop };
  audio.addEventListener('loadstart', () => castPrepare(current()));
  audio.addEventListener('play', () => { if (CAST.on) CAST.el.play().catch(() => {}); });
  audio.addEventListener('pause', () => { if (CAST.on && !audio.ended) CAST.el.pause(); });
  audio.addEventListener('seeked', () => { if (CAST.on && !CAST.syncing && Math.abs(CAST.el.currentTime - audio.currentTime) > 1) CAST.el.currentTime = audio.currentTime; });
  audio.addEventListener('ratechange', () => { if (CAST.el) CAST.el.playbackRate = audio.playbackRate; });

  /** Vyrovnanie hlasitosti: každá skladba má zmeranú hlasitosť, prehrávač ju zosilní/stíši na rovnakú úroveň. */
  const dbToGain = (db) => Math.pow(10, db / 20);
  function applyTrackGain(instant) {
    const t = current();
    const db = S.prefs.rg && t && typeof t.gain === 'number' ? t.gain : 0;
    if (Engine && Engine.rgA) Engine.ramp(Engine.rgA, dbToGain(db), instant ? 0 : 0.3);
  }
  const RG = {
    queue: [], busy: false, failed: new Set(), total: 0, done: 0, listeners: [],
    enqueue(id, front) {
      if (this.failed.has(id) || this.queue.includes(id)) return;
      if (front) this.queue.unshift(id); else this.queue.push(id);
      this.total++; this.run();
    },
    emit() { this.listeners.forEach(f => { try { f(this); } catch (e) { /* ignore */ } }); },
    async run(file) {
      if (this.busy) return;
      this.busy = true;
      while (this.queue.length) {
        const id = this.queue.shift();
        const t = S.byId.get(id);
        if (!t || t.gain !== null || t.size > 120 * 1048576) { this.done++; this.emit(); continue; }
        try {
          const buf = await (await fetch(streamUrl(t), { credentials: 'same-origin' })).arrayBuffer();
          const r = await measureLoudness(buf);
          t.gain = r.gain;
          await P.api('track_gain', { id, gain: r.gain, peak: r.peak }).catch(() => {});
          if (current() && current().id === id) applyTrackGain(false);
        } catch (e) { this.failed.add(id); }
        this.done++; this.emit();
        await new Promise(r => setTimeout(r, 50));
      }
      this.busy = false; this.total = this.done = 0; this.emit();
    }
  };
  /**
   * Hlasitosť skladby podľa EBU R128 (zjednodušene, bez K-filtra): priemer 400 ms blokov,
   * bez ticha (-70 dB) a tichých častí (-10 dB pod priemerom). Cieľ -14 dB, zosilnenie len po vrchol signálu.
   */
  async function measureLoudness(arrayBuffer) {
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new AC(1, 1, 44100);
    const ab = await new Promise((res, rej) => { const p = ctx.decodeAudioData(arrayBuffer, res, rej); if (p && p.catch) p.catch(rej); });
    const chs = []; for (let c = 0; c < ab.numberOfChannels; c++) chs.push(ab.getChannelData(c));
    const n = ab.length, blk = Math.max(1, Math.round(ab.sampleRate * 0.4)), nc = chs.length;
    const ms = []; let peak = 0;
    for (let i = 0; i + blk <= n; i += blk) {
      let sum = 0;
      for (let c = 0; c < nc; c++) { const d = chs[c]; for (let j = i; j < i + blk; j++) { const v = d[j]; sum += v * v; const a = v < 0 ? -v : v; if (a > peak) peak = a; } }
      ms.push(sum / (blk * nc));
    }
    const abs = ms.filter(x => x > 1e-7);
    if (!abs.length) return { gain: 0, peak };
    const mean = abs.reduce((a, b) => a + b, 0) / abs.length;
    const rel = abs.filter(x => x > mean * 0.1);
    const L = 10 * Math.log10((rel.length ? rel : abs).reduce((a, b) => a + b, 0) / (rel.length || abs.length));
    let gain = Math.max(-15, Math.min(12, -14 - L));
    if (gain > 0 && peak > 0) gain = Math.min(gain, -20 * Math.log10(peak) - 0.3);
    return { gain: Math.round(gain * 100) / 100, peak: Math.round(peak * 10000) / 10000 };
  }
  audio.addEventListener('error', async () => {
    const t = current();
    if (!t || !audio.src) return;
    const code = audio.error ? audio.error.code : 0;
    // výpadok siete (alebo skladba nie je v zariadení a sme offline) → obnoviť / pokračovať uloženou skladbou
    if (t.id > 0 && (code === 2 || (!OFF.has(t.id) && !(await OFF.probe())))) { recover('error'); return; }
    P.toast(`Skladbu „${t.title}“ sa nepodarilo prehrať (${t.format.toUpperCase()}).`, 'danger', 5000);
    if (S.prefs.skipUnsupported) setTimeout(() => next(true), 800);
  });

  // ------------------------------------------------------------------ odolné prehrávanie
  // 1) pokračovanie po prerušení (telefonát, odpojené slúchadlá, iná aplikácia), 2) strážca zaseknutia, 3) výpadok siete
  const REC = { tries: 0, trackId: 0, busy: false, lastT: -1, still: 0, okFor: 0, waitOnline: null, intr: 0, intrTimer: null };
  const nativePause = audio.pause.bind(audio);
  audio.pause = function () { S.intentPause = Date.now(); return nativePause(); };
  audio.addEventListener('loadstart', () => { S.intentPause = Date.now(); });
  audio.addEventListener('pause', () => {
    if (audio.ended || !current() || CAST.on) return;
    if (Date.now() - (S.intentPause || 0) < 700) { REC.intr = 0; return; }
    if (!S.prefs.autoResume) return;
    REC.intr = Date.now(); tryResume(1200);
  });
  audio.addEventListener('play', () => { REC.intr = 0; clearTimeout(REC.intrTimer); if (Engine) Engine.wake(); });
  function tryResume(delay = 3000) {
    clearTimeout(REC.intrTimer);
    if (!REC.intr) return;
    if (Date.now() - REC.intr > 10 * 60000) { REC.intr = 0; return; }
    REC.intrTimer = setTimeout(() => {
      if (!REC.intr || !audio.paused || audio.ended || !current()) { REC.intr = 0; return; }
      audio.play().then(() => { REC.intr = 0; P.toast('▶ Prehrávanie pokračuje po prerušení', 'secondary', 2500); }).catch(() => tryResume(3000));
    }, delay);
  }
  const resumeSoon = () => { if (REC.intr) tryResume(300); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resumeSoon(); });
  window.addEventListener('focus', resumeSoon);
  try { if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => { if (Engine && !audio.paused) Engine.wake(); resumeSoon(); }); } catch (e) { /* ignore */ }

  /** Obnoví prehrávanie: online → načítať skladbu znova na tom istom mieste; offline → ďalšia skladba uložená v zariadení. */
  async function recover(reason) {
    const t = current(); if (!t || REC.busy || CAST.on) return;
    REC.busy = true;
    try {
      const pos = audio.currentTime || 0;
      const on = playableOffline(t.id) ? true : await OFF.probe();
      if (!on) {
        let j = S.qi + 1; while (j < S.queue.length && !playableOffline(S.queue[j])) j++;
        if (j < S.queue.length) { P.toast('Bez internetu – pokračujem skladbou uloženou v zariadení', 'warning', 5000); playIndex(j); }
        else {
          if (!REC.waitOnline || REC.waitOnline.id !== t.id) P.toast('Vypadol internet. Prehrávanie bude pokračovať hneď po pripojení.', 'warning', 6000);
          REC.waitOnline = { id: t.id, pos };
          // pozastaviť (zámerne), aby strážca neopakoval obnovu a stav bol jasný; po pripojení sa pokračuje samo
          TS.net = true; if (!audio.paused) audio.pause(); topState();
        }
        return;
      }
      if (REC.tries >= 3) {
        REC.tries = 0;
        P.toast(`Skladbu „${t.title}“ sa nedarí prehrať${S.prefs.skipUnsupported ? ' – preskakujem' : ''}.`, 'danger', 5000);
        if (S.prefs.skipUnsupported) next(false, true);
        return;
      }
      REC.tries++;
      if (reason === 'stall') P.toast('Prehrávanie sa zaseklo – obnovujem…', 'secondary', 2500);
      playIndex(S.qi, true, pos);
    } finally { REC.busy = false; }
  }
  // strážca: skladba „hrá“, ale čas sa nehýbe
  setInterval(() => {
    if (!S.prefs.watchdog || audio.paused || audio.ended || !current() || CAST.on || seeking || document.querySelector('.modal.show')) { REC.still = 0; REC.lastT = audio.currentTime; return; }
    const t = audio.currentTime;
    if (Math.abs(t - REC.lastT) < 0.05) REC.still += 2;
    else { REC.still = 0; REC.okFor += 2; if (REC.okFor > 20) REC.tries = 0; }
    REC.lastT = t;
    if (REC.still >= 12) { REC.still = 0; REC.okFor = 0; recover('stall'); }
  }, 2000);
  /** Všetky poznámky skladieb do pamäte (a do offline cache) – panel poznámok potom funguje aj bez internetu. */
  async function loadAllNotes() {
    try {
      const r = await P.api('notes_all');
      const pend = new Set((OFF.pendingItems ? OFF.pendingItems() : []).filter(x => x.action === 'note_save').map(x => +(x.data || {}).id));
      Object.entries(r.notes || {}).forEach(([id, html]) => { if (!pend.has(+id)) noteCache.set(+id, html || ''); });
      renderNote();
    } catch (e) { /* bez internetu a bez uloženej kópie – načítajú sa po jednej neskôr */ }
  }
  function onBackOnline() {
    NOTE_TRIED.clear(); loadAllNotes();
    const w = REC.waitOnline; REC.waitOnline = null; if (TS.net) { TS.net = false; topState(); }
    if (RRC.wait && S.radio) { RRC.wait = false; RRC.tries = 0; P.toast('Internet je späť – rádio pokračuje', 'success', 2500); radioReconnect('online'); }
    if (w && current() && current().id === w.id && (audio.paused || audio.readyState < 3)) { P.toast('Internet je späť – pokračujem', 'success', 2500); playIndex(S.qi, true, w.pos); }
  }

  // ------------------------------------------------------------------ obrazovka nezhasne (Wake Lock)
  const WL = { s: null, busy: false };
  async function updateWakeLock() {
    if (!('wakeLock' in navigator) || WL.busy) return;
    const m = S.prefs.wakeLock;
    const want = document.visibilityState === 'visible' && (m === 'always' || (m === 'playing' && !audio.paused) || (m === 'np' && document.body.classList.contains('np-open')));
    WL.busy = true;
    try {
      if (want && !WL.s) { WL.s = await navigator.wakeLock.request('screen'); WL.s.addEventListener('release', () => { WL.s = null; }); }
      else if (!want && WL.s) { const x = WL.s; WL.s = null; await x.release(); }
    } catch (e) { WL.s = null; } finally { WL.busy = false; }
  }
  ['play', 'pause', 'ended'].forEach(ev => audio.addEventListener(ev, () => setTimeout(updateWakeLock, 50)));
  document.addEventListener('visibilitychange', () => setTimeout(updateWakeLock, 50));
  setInterval(() => { if (!audio.paused) saveState(); }, 5000);
  window.addEventListener('pagehide', saveState);

  function bindSeek(el) {
    el.addEventListener('input', () => {
      seeking = true;
      const d = audio.duration || 0;
      el.style.setProperty('--p', el.value / 10 + '%');
      const t = d * el.value / 1000;
      $('#t-cur').textContent = fmtTime(t); $('#np-cur').textContent = fmtTime(t);
    });
    el.addEventListener('change', () => {
      const d = audio.duration || 0, v = +el.value;
      seeking = false;
      const apply = () => { if (d) audio.currentTime = d * v / 1000; };
      if (locked()) { updateProgress(); guard('seek', apply); } else apply();
    });
  }
  bindSeek($('#seek')); bindSeek($('#np-seek'));

  /** Bublina s časom nad posuvníkom – pri prejdení myšou aj pri ťahaní prstom. */
  const seekTip = document.createElement('div');
  seekTip.className = 'seek-tip'; seekTip.hidden = true;
  document.body.appendChild(seekTip);
  let tipHide = null;
  function showSeekTip(el, ratio) {
    const d = audio.duration;
    if (!d || !isFinite(d)) { seekTip.hidden = true; return; }
    ratio = Math.max(0, Math.min(1, ratio));
    const r = el.getBoundingClientRect();
    const thumb = 14, x = r.left + thumb / 2 + ratio * (r.width - thumb);
    seekTip.innerHTML = `<b>${fmtTime(ratio * d)}</b><span> / ${fmtTime(d)}</span>`;
    seekTip.hidden = false;
    const w = seekTip.offsetWidth;
    seekTip.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, x - w / 2)) + 'px';
    seekTip.style.top = (r.top - seekTip.offsetHeight - 8) + 'px';
    seekTip.style.setProperty('--arrow', (x - parseFloat(seekTip.style.left)) + 'px');
    clearTimeout(tipHide);
  }
  const hideSeekTip = (delay = 0) => { clearTimeout(tipHide); tipHide = setTimeout(() => { seekTip.hidden = true; }, delay); };
  [$('#seek'), $('#np-seek')].forEach(el => {
    let down = false;
    const fromPointer = (e) => { const r = el.getBoundingClientRect(); return (e.clientX - r.left - 7) / (r.width - 14); };
    el.addEventListener('pointermove', (e) => { if (!down) showSeekTip(el, fromPointer(e)); });
    el.addEventListener('pointerdown', (e) => { down = true; showSeekTip(el, fromPointer(e)); });
    el.addEventListener('input', () => showSeekTip(el, el.value / 1000));
    el.addEventListener('pointerleave', () => { if (!down) hideSeekTip(); });
    const up = () => { if (down) { down = false; hideSeekTip(900); } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('change', () => hideSeekTip(900));
    el.addEventListener('touchend', () => hideSeekTip(900), { passive: true });
  });
  window.addEventListener('scroll', () => hideSeekTip(), true);
  [$('#volume'), $('#np-volume')].forEach(el => el.addEventListener('input', () => {
    audio.volume = +el.value; audio.muted = audio.volume === 0; saveState();
  }));

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    const h = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) { /* ignore */ } };
    // pri zapnutej ochrane sa tlačidlá na slúchadlách / zamknutej obrazovke ignorujú
    const mediaBlocked = () => guardMode('media') === 'block';
    // tlačidlo Play na zamknutej obrazovke / v slúchadlách: najprv prebudiť zvukový graf (po odpojení Bluetooth býva uspatý)
    h('play', async () => { if (Engine) await Engine.wake(); audio.play().catch(() => { setTimeout(() => audio.play().catch(() => {}), 400); }); }); h('pause', () => { if (!mediaBlocked()) audio.pause(); });
    h('previoustrack', () => { if (!mediaBlocked()) prev(true); }); h('nexttrack', () => { if (!mediaBlocked()) next(false, true); });
    h('seekbackward', (d) => { if (!mediaBlocked()) audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); });
    h('seekforward', (d) => { if (!mediaBlocked()) audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10)); });
    h('seekto', (d) => { if (!mediaBlocked()) audio.currentTime = d.seekTime; });
  }

  // ------------------------------------------------------------------ ekvalizér
  const EQ_BANDS = [60, 230, 910, 3600, 14000];
  // ------------------------------------------------------------------ 10-pásmový parametrický ekvalizér
  const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const EQ_TYPES = { peaking: 'Špička (peak)', lowshelf: 'Basový šelf', highshelf: 'Výškový šelf', lowpass: 'Dolná priepusť', highpass: 'Horná priepusť', notch: 'Zárez (notch)', bandpass: 'Pásmová priepusť' };
  const EQ_GAIN_TYPES = ['peaking', 'lowshelf', 'highshelf'];
  const eqDefaultBand = (i, g = 0) => ({ on: true, t: i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking', f: EQ_FREQS[i], g, q: i === 0 || i === 9 ? 0.71 : 1.41 });
  const eqFromGains = (gains) => EQ_FREQS.map((_, i) => eqDefaultBand(i, gains[i] || 0));
  const EQ_PRESETS = {
    'Plochý': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    'Basy': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
    'Super basy': [8, 7, 5, 3, 1, 0, 0, 0, 0, 0],
    'Bez basov': [-6, -5, -3, -1, 0, 0, 0, 0, 0, 0],
    'Výšky': [0, 0, 0, 0, 0, 0, 1, 3, 5, 6],
    'Basy a výšky (loudness)': [5, 4, 2, 0, -1, -1, 0, 2, 4, 5],
    'Vokály': [-3, -2, -1, 0, 2, 4, 4, 3, 1, 0],
    'Reč / podcast': [-6, -4, -2, 0, 2, 4, 4, 3, 1, -1],
    'Rock': [5, 4, 2, 0, -1, -1, 1, 3, 4, 4],
    'Metal': [4, 3, 1, -1, -2, 0, 2, 4, 4, 3],
    'Pop': [-1, 0, 2, 3, 4, 3, 1, 0, 1, 1],
    'Dance': [6, 5, 3, 0, 0, -1, 0, 2, 3, 3],
    'Elektronika': [5, 4, 1, 0, -2, 0, 1, 2, 4, 5],
    'Hip-hop': [6, 5, 2, 3, -1, -1, 1, 0, 2, 3],
    'R&B': [3, 6, 5, 1, -2, -1, 1, 2, 3, 3],
    'Jazz': [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
    'Klasika': [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
    'Akustika': [3, 2, 1, 1, 2, 1, 2, 2, 2, 1],
    'Country': [2, 2, 1, 0, -1, 1, 2, 3, 2, 2],
    'Dychovka / ľudovka': [2, 3, 2, 1, 0, 1, 2, 2, 1, 0],
    'Chill / lounge': [2, 1, 0, -1, -1, 0, 1, 1, 0, -1],
    'Večierok': [7, 6, 3, 0, 0, 0, 1, 2, 4, 5],
    'Teplý zvuk': [2, 2, 2, 1, 0, -1, -1, -2, -3, -3],
    'Jasný zvuk': [-1, -1, 0, 0, 0, 1, 2, 3, 4, 4],
    'Slúchadlá': [3, 2, 1, 0, -1, 0, 1, 2, 2, 1],
    'Malé reproduktory / notebook': [-4, -2, 3, 4, 3, 1, 0, 1, 2, 2],
    'Auto': [4, 3, 2, 0, -1, 0, 1, 2, 3, 3],
    'Tiché počúvanie (noc)': [4, 3, 2, 1, 0, 0, 0, 1, 2, 3]
  };
  const EQ = { filters: [], on: false, bands: eqFromGains([]), pre: 0, auto: true, preset: 'Plochý', sel: 0 };
  try {
    const sv = JSON.parse(localStorage.getItem('player.eq2') || 'null');
    if (sv && Array.isArray(sv.bands) && sv.bands.length === 10) Object.assign(EQ, { on: !!sv.on, bands: sv.bands, pre: +sv.pre || 0, auto: sv.auto !== false, preset: sv.preset || '' });
    else { const old = JSON.parse(localStorage.getItem('player.eq') || 'null'); if (old && old.on) EQ.on = true; }
  } catch (e) { /* ignore */ }
  /** Audio graf (Web Audio) zapneme len keď ho treba: ekvalizér, VU meter alebo analyzátor. */
  const needGraph = () => EQ.on || S.prefs.vu !== 'off' || S.prefs.an.np || S.prefs.an.list || route.name === 'visualizer' || S.prefs.rg || +S.prefs.xfade > 0;
  function ensureEq() {
    if (Engine && (Engine.built || needGraph()) && Engine.ensure()) EQ.filters = Engine.filters;
    applyEq();
  }
  const eqUser = () => Array.isArray(S.prefs.eqUser) ? S.prefs.eqUser.filter(x => x && x.name && Array.isArray(x.bands)) : [];
  /** Najväčšie zosilnenie krivky (dB) – podľa neho sa automaticky zníži predzosilnenie, aby zvuk neskresľoval. */
  function eqPeak() { const r = eqResponse(64); return Math.max(0, ...r.map(x => x.db)); }
  const eqPreamp = () => EQ.auto ? -Math.round(eqPeak() * 10) / 10 : EQ.pre;
  function applyEq() {
    const ctx = Engine && Engine.ctx, now = ctx ? ctx.currentTime : 0;
    EQ.filters.forEach((f, i) => {
      const b = EQ.bands[i] || eqDefaultBand(i);
      const active = EQ.on && b.on;
      // vypnuté pásmo = plochá špička (prechádza všetko)
      f.type = active ? b.t : 'peaking';
      f.frequency.setTargetAtTime(Math.min(20000, Math.max(20, b.f)), now, 0.015);
      f.Q.setTargetAtTime(Math.min(18, Math.max(0.1, b.q)), now, 0.015);
      f.gain.setTargetAtTime(active && EQ_GAIN_TYPES.includes(b.t) ? b.g : 0, now, 0.015);
    });
    if (Engine && Engine.pre) Engine.pre.gain.setTargetAtTime(EQ.on ? Math.pow(10, eqPreamp() / 20) : 1, now, 0.02);
    try { localStorage.setItem('player.eq2', JSON.stringify({ on: EQ.on, bands: EQ.bands, pre: EQ.pre, auto: EQ.auto, preset: EQ.preset })); } catch (e) { /* ignore */ }
    updateEqBtn();
    eqDockSync(false);
  }
  function updateEqBtn() { $$('[data-action="equalizer"]').forEach(b => { b.classList.toggle('active', EQ.on); b.title = EQ.on ? `Ekvalizér: ${EQ.preset || 'vlastné'}` : 'Ekvalizér (vypnutý)'; }); }

  // frekvenčná charakteristika (na kreslenie stačí offline kontext – funguje aj bez spusteného prehrávania)
  let eqDrawCtx = null, eqDrawFilters = null;
  function eqResponse(n = 240) {
    try {
      if (!eqDrawCtx) {
        const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) return [];
        eqDrawCtx = new OAC(1, 128, 44100); eqDrawFilters = EQ_FREQS.map(() => eqDrawCtx.createBiquadFilter());
      }
    } catch (e) { return []; }
    const fr = new Float32Array(n), mag = new Float32Array(n), ph = new Float32Array(n), tot = new Float32Array(n).fill(1);
    for (let i = 0; i < n; i++) fr[i] = 20 * Math.pow(1000, i / (n - 1));
    EQ.bands.forEach((b, i) => {
      if (!b.on) return;
      const f = eqDrawFilters[i]; f.type = b.t; f.frequency.value = b.f; f.Q.value = b.q; f.gain.value = EQ_GAIN_TYPES.includes(b.t) ? b.g : 0;
      f.getFrequencyResponse(fr, mag, ph);
      for (let k = 0; k < n; k++) tot[k] *= mag[k];
    });
    return [...fr].map((f, k) => ({ f, db: 20 * Math.log10(Math.max(1e-6, tot[k])) }));
  }
  const EQV = { range: 15 };
  const fx = (f, w) => Math.log(f / 20) / Math.log(1000) * w;
  const xf = (x, w) => 20 * Math.pow(1000, Math.max(0, Math.min(1, x / w)));
  const gy = (g, h) => h / 2 - g / EQV.range * (h / 2 - 10);
  const yg = (y, h) => (h / 2 - y) / (h / 2 - 10) * EQV.range;
  const fmtHz = (f) => f >= 1000 ? (Math.round(f / 100) / 10).toString().replace('.', ',') + ' kHz' : Math.round(f) + ' Hz';
  function drawEq() { drawEqOn($('#eq-curve'), false); }
  function drawEqOn(cv, mini) {
    if (!cv || !cv.offsetWidth) return;
    const dpr = window.devicePixelRatio || 1, w = cv.offsetWidth, h = cv.offsetHeight;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--pl-accent').trim() || '#7c5cff', grid = css.getPropertyValue('--bs-border-color').trim() || '#ccc', txt = css.getPropertyValue('--bs-secondary-color').trim() || '#888';
    c.font = '10px system-ui, sans-serif'; c.lineWidth = 1;
    [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(f => { const x = fx(f, w); c.strokeStyle = grid; c.globalAlpha = .6; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); c.globalAlpha = 1; c.fillStyle = txt; if (!mini && f > 20 && f < 20000) c.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), x + 2, h - 3); });
    [-12, -6, 0, 6, 12].forEach(g => { const y = gy(g, h); c.strokeStyle = grid; c.globalAlpha = g === 0 ? 1 : .5; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); c.globalAlpha = 1; c.fillStyle = txt; if (!mini) c.fillText((g > 0 ? '+' : '') + g, 3, y - 2); });
    const r = eqResponse(Math.max(120, Math.round(w / 2)));
    const pre = EQ.on ? eqPreamp() : 0;
    if (r.length) {
      c.beginPath(); r.forEach((p, i) => { const x = fx(p.f, w), y = gy(Math.max(-EQV.range - 3, Math.min(EQV.range + 3, p.db)), h); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
      c.lineTo(w, gy(0, h)); c.lineTo(0, gy(0, h)); c.closePath(); c.fillStyle = accent; c.globalAlpha = EQ.on ? .14 : .06; c.fill(); c.globalAlpha = 1;
      c.beginPath(); r.forEach((p, i) => { const x = fx(p.f, w), y = gy(Math.max(-EQV.range - 3, Math.min(EQV.range + 3, p.db)), h); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
      c.strokeStyle = accent; c.globalAlpha = EQ.on ? 1 : .4; c.lineWidth = 2.5; c.stroke(); c.globalAlpha = 1; c.lineWidth = 1;
    }
    EQ.bands.forEach((b, i) => {
      const x = fx(b.f, w), y = gy(EQ_GAIN_TYPES.includes(b.t) ? b.g : 0, h), on = b.on;
      if (mini) { c.beginPath(); c.arc(x, y, 3.5, 0, Math.PI * 2); c.fillStyle = on ? accent : grid; c.fill(); return; }
      c.beginPath(); c.arc(x, y, i === EQ.sel ? 9 : 7, 0, Math.PI * 2);
      c.fillStyle = i === EQ.sel ? accent : (on ? css.getPropertyValue('--bs-body-bg') || '#fff' : grid); c.fill();
      c.strokeStyle = on ? accent : txt; c.lineWidth = 2; c.stroke(); c.lineWidth = 1;
      c.fillStyle = i === EQ.sel ? '#fff' : (on ? accent : txt); c.font = 'bold 9px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(i + 1), x, y + .5); c.textAlign = 'start'; c.textBaseline = 'alphabetic'; c.font = '10px system-ui, sans-serif';
    });
    if (mini) return;
    const pi = $('#eq-pre-info'); if (pi) pi.textContent = EQ.auto ? `automaticky ${pre > -0.05 ? '0' : pre.toFixed(1).replace('.', ',')} dB` : '';
  }
  function eqPresetOptions() {
    const u = eqUser();
    return `<option value="">— Vlastné nastavenie —</option><optgroup label="Predvoľby">${Object.keys(EQ_PRESETS).map(n => `<option value="b:${esc(n)}">${esc(n)}</option>`).join('')}</optgroup>`
      + (u.length ? `<optgroup label="Moje predvoľby">${u.map(x => `<option value="u:${esc(x.name)}">${esc(x.name)}</option>`).join('')}</optgroup>` : '');
  }
  function eqSyncUi(full) {
    const box = $('#modal-eq'); if (!box) return;
    $('#eq-on').checked = EQ.on;
    box.classList.toggle('eq-off', !EQ.on);
    const sel = $('#eq-preset');
    if (full) sel.innerHTML = eqPresetOptions();
    const u = eqUser().find(x => x.name === EQ.preset);
    sel.value = EQ.preset ? (u ? 'u:' + EQ.preset : EQ_PRESETS[EQ.preset] ? 'b:' + EQ.preset : '') : '';
    $('#eq-del').hidden = !u;
    $('#eq-auto').checked = EQ.auto; $('#eq-pre').disabled = EQ.auto; $('#eq-pre').value = EQ.pre; $('#eq-pre-out').textContent = (EQ.pre > 0 ? '+' : '') + EQ.pre + ' dB';
    // zvislé posuvníky zisku (ako grafický ekvalizér)
    const sl = $('#eq-sliders');
    if (full || sl.children.length !== 10) sl.innerHTML = EQ.bands.map((b, i) => `<div class="eq-band" data-i="${i}"><output></output><input type="range" min="-15" max="15" step="0.5" data-gain="${i}" aria-label="Pásmo ${i + 1}"><button type="button" class="eq-f" data-pick="${i}"></button></div>`).join('');
    EQ.bands.forEach((b, i) => {
      const el = sl.children[i]; const g = EQ_GAIN_TYPES.includes(b.t);
      el.classList.toggle('sel', i === EQ.sel); el.classList.toggle('off', !b.on); el.classList.toggle('nogain', !g);
      const inp = $('input', el); if (document.activeElement !== inp) inp.value = b.g; inp.disabled = !g || !b.on;
      $('output', el).textContent = g ? (b.g > 0 ? '+' : '') + String(b.g).replace('.', ',') : '—';
      $('.eq-f', el).textContent = fmtHz(b.f);
    });
    // editor vybraného pásma
    const b = EQ.bands[EQ.sel];
    $('#eq-sel-n').textContent = EQ.sel + 1;
    $('#eq-b-on').checked = b.on;
    $('#eq-b-type').value = b.t;
    $('#eq-b-f').value = Math.round(Math.log(b.f / 20) / Math.log(1000) * 1000); $('#eq-b-f-out').textContent = fmtHz(b.f);
    $('#eq-b-g').value = b.g; $('#eq-b-g-out').textContent = (b.g > 0 ? '+' : '') + String(b.g).replace('.', ',') + ' dB'; $('#eq-b-g').disabled = !EQ_GAIN_TYPES.includes(b.t);
    $('#eq-b-q').value = Math.round(Math.log(b.q / 0.1) / Math.log(180) * 1000); $('#eq-b-q-out').textContent = b.q.toFixed(2).replace('.', ',');
    drawEq();
  }
  function eqChanged(keepPreset) { if (!keepPreset) EQ.preset = ''; ensureEq(); eqSyncUi(false); }
  function eqLoad(val) {
    if (!val) return;
    if (val.startsWith('b:')) { const n = val.slice(2); EQ.bands = eqFromGains(EQ_PRESETS[n] || []); EQ.preset = n; EQ.auto = true; }
    else if (val.startsWith('u:')) { const u = eqUser().find(x => x.name === val.slice(2)); if (!u) return; EQ.bands = JSON.parse(JSON.stringify(u.bands)); EQ.pre = +u.pre || 0; EQ.auto = u.auto !== false; EQ.preset = u.name; }
    if (!EQ.on) EQ.on = true;
    ensureEq(); eqSyncUi(false);
  }
  async function eqSave() {
    const name = await promptDlg('Uložiť predvoľbu ekvalizéra', EQ.preset && !EQ_PRESETS[EQ.preset] ? EQ.preset : '', 'Uložiť');
    if (!name) { bootstrap.Modal.getOrCreateInstance('#modal-eq').show(); return; }
    const n = name.slice(0, 40);
    const list = eqUser().filter(x => x.name !== n).concat([{ name: n, bands: JSON.parse(JSON.stringify(EQ.bands)), pre: EQ.pre, auto: EQ.auto }]).slice(-40);
    S.prefs.eqUser = list; savePrefs(); EQ.preset = n; applyEq();
    P.toast(`Predvoľba „${n}“ uložená – nájdete ju aj na iných zariadeniach`, 'success');
    openEq();
  }
  async function eqDelete() {
    const n = EQ.preset; if (!eqUser().some(x => x.name === n)) return;
    S.prefs.eqUser = eqUser().filter(x => x.name !== n); savePrefs(); EQ.preset = ''; applyEq(); eqSyncUi(true);
    P.toast(`Predvoľba „${n}“ zmazaná`);
  }
  function openEq() {
    EQ.sel = Math.min(9, Math.max(0, EQ.sel || 0));
    bootstrap.Modal.getOrCreateInstance('#modal-eq').show();
    eqSyncUi(true);
  }
  (function bindEq() {
    const m = $('#modal-eq'); if (!m) return;
    $('#eq-b-type').innerHTML = Object.entries(EQ_TYPES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
    m.addEventListener('shown.bs.modal', () => eqSyncUi(false));
    $('#eq-on').addEventListener('change', (e) => { EQ.on = e.target.checked; ensureEq(); eqSyncUi(false); });
    $('#eq-preset').addEventListener('change', (e) => eqLoad(e.target.value));
    $('#eq-save').addEventListener('click', () => { bootstrap.Modal.getOrCreateInstance('#modal-eq').hide(); setTimeout(eqSave, 250); });
    $('#eq-del').addEventListener('click', eqDelete);
    $('#eq-reset').addEventListener('click', () => { EQ.bands = eqFromGains([]); EQ.preset = 'Plochý'; EQ.auto = true; EQ.pre = 0; ensureEq(); eqSyncUi(false); });
    $('#eq-auto').addEventListener('change', (e) => { EQ.auto = e.target.checked; if (!EQ.auto) EQ.pre = Math.round(eqPreamp()); eqChanged(true); });
    $('#eq-pre').addEventListener('input', (e) => { EQ.pre = +e.target.value; eqChanged(true); });
    $('#eq-sliders').addEventListener('input', (e) => { const i = +e.target.dataset.gain; if (isNaN(i)) return; EQ.bands[i].g = +e.target.value; EQ.sel = i; eqChanged(); });
    $('#eq-sliders').addEventListener('click', (e) => { const b = e.target.closest('[data-pick], .eq-band'); if (!b) return; EQ.sel = +(b.dataset.pick ?? b.dataset.i); eqSyncUi(false); });
    $('#eq-prev').addEventListener('click', () => { EQ.sel = (EQ.sel + 9) % 10; eqSyncUi(false); });
    $('#eq-next').addEventListener('click', () => { EQ.sel = (EQ.sel + 1) % 10; eqSyncUi(false); });
    const band = () => EQ.bands[EQ.sel];
    $('#eq-b-on').addEventListener('change', (e) => { band().on = e.target.checked; eqChanged(); });
    $('#eq-b-type').addEventListener('change', (e) => { band().t = e.target.value; eqChanged(); });
    $('#eq-b-f').addEventListener('input', (e) => { const f = 20 * Math.pow(1000, e.target.value / 1000); band().f = Math.round(f < 1000 ? f : f / 10) * (f < 1000 ? 1 : 10); eqChanged(); });
    $('#eq-b-g').addEventListener('input', (e) => { band().g = +e.target.value; eqChanged(); });
    $('#eq-b-q').addEventListener('input', (e) => { band().q = Math.round(0.1 * Math.pow(180, e.target.value / 1000) * 100) / 100; eqChanged(); });
    $('#eq-b-reset').addEventListener('click', () => { EQ.bands[EQ.sel] = eqDefaultBand(EQ.sel); eqChanged(); });
    // ťahanie bodov priamo v krivke: vodorovne = frekvencia, zvisle = zisk, koliesko = šírka (Q)
    const cv = $('#eq-curve'); let drag = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; };
    cv.addEventListener('pointerdown', (e) => {
      const p = pos(e); let best = -1, bd = 1e9;
      EQ.bands.forEach((b, i) => { const d = Math.hypot(fx(b.f, p.w) - p.x, gy(EQ_GAIN_TYPES.includes(b.t) ? b.g : 0, p.h) - p.y); if (d < bd) { bd = d; best = i; } });
      if (best < 0 || bd > 28) return;
      EQ.sel = best; drag = { id: e.pointerId }; cv.setPointerCapture(e.pointerId); e.preventDefault(); eqSyncUi(false);
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const p = pos(e), b = EQ.bands[EQ.sel];
      b.f = Math.round(xf(p.x, p.w)); if (b.f >= 1000) b.f = Math.round(b.f / 10) * 10;
      if (EQ_GAIN_TYPES.includes(b.t)) b.g = Math.max(-15, Math.min(15, Math.round(yg(p.y, p.h) * 2) / 2));
      eqChanged();
    });
    const up = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const b = EQ.bands[EQ.sel]; b.q = Math.max(0.1, Math.min(18, Math.round(b.q * (e.deltaY < 0 ? 1.12 : 1 / 1.12) * 100) / 100)); eqChanged(); }, { passive: false });
    window.addEventListener('resize', () => { if (m.classList.contains('show')) drawEq(); });
    updateEqBtn();
  })();
  /** Pripnutý ekvalizér – panel nad obsahom na každej stránke (ako pripnutá vizualizácia). */
  let eqdOpts = '';
  function eqDockSync(full) {
    const box = document.getElementById('eq-dock'); if (!box) return;
    const pinned = !!(S.prefs && S.prefs.eqPin);
    box.hidden = !pinned;
    const pb = document.getElementById('eq-pin-btn');
    if (pb) { pb.classList.toggle('active', pinned); pb.innerHTML = `<i class="bi ${pinned ? 'bi-pin-angle-fill' : 'bi-pin-angle'}"></i><span class="d-none d-sm-inline"> ${pinned ? 'Odopnúť' : 'Pripnúť'}</span>`; pb.title = pinned ? 'Odopnúť ekvalizér' : 'Pripnúť ekvalizér nad obsah každej stránky'; }
    if (!pinned) return;
    box.classList.toggle('eq-off', !EQ.on);
    $('#eqd-on').checked = EQ.on;
    const sel = $('#eqd-preset'), o = eqPresetOptions();
    if (full || o !== eqdOpts) { sel.innerHTML = o; eqdOpts = o; }
    const u = eqUser().find(x => x.name === EQ.preset);
    sel.value = EQ.preset ? (u ? 'u:' + EQ.preset : EQ_PRESETS[EQ.preset] ? 'b:' + EQ.preset : '') : '';
    const cb = box.querySelector('[data-action="eqd-collapse"] i'); if (cb) cb.className = 'bi ' + (S.prefs.eqDockOpen ? 'bi-chevron-up' : 'bi-chevron-down');
    if (!S.prefs.eqDockOpen) return;
    const sl = $('#eqd-sliders');
    if (sl.children.length !== 10) sl.innerHTML = EQ.bands.map((b, i) => `<div class="eq-band" data-i="${i}"><output></output><input type="range" min="-15" max="15" step="0.5" data-gain="${i}" aria-label="Pásmo ${i + 1}"><span class="eq-f"></span></div>`).join('');
    EQ.bands.forEach((b, i) => {
      const el = sl.children[i]; const g = EQ_GAIN_TYPES.includes(b.t);
      el.classList.toggle('off', !b.on); el.classList.toggle('nogain', !g);
      const inp = $('input', el); if (document.activeElement !== inp) inp.value = b.g; inp.disabled = !g || !b.on;
      $('output', el).textContent = g ? (b.g > 0 ? '+' : '') + String(b.g).replace('.', ',') : '—';
      $('.eq-f', el).textContent = fmtHz(b.f).replace(' Hz', '').replace(' kHz', 'k');
    });
    drawEqOn($('#eqd-curve'), true);
  }
  (function bindEqDock() {
    const box = document.getElementById('eq-dock'); if (!box) return;
    $('#eqd-on').addEventListener('change', (e) => { EQ.on = e.target.checked; ensureEq(); eqSyncUi(false); });
    $('#eqd-preset').addEventListener('change', (e) => { if (e.target.value) eqLoad(e.target.value); });
    $('#eqd-sliders').addEventListener('input', (e) => { const i = +e.target.dataset.gain; if (isNaN(i)) return; EQ.bands[i].g = +e.target.value; EQ.sel = i; eqChanged(); });
    if (window.ResizeObserver) new ResizeObserver(() => { document.documentElement.style.setProperty('--pl-eqd-h', (box.offsetHeight || 0) + 'px'); drawEqOn($('#eqd-curve'), true); }).observe(box);
  })();
  function toggleEqPin(force) {
    const on = typeof force === 'boolean' ? force : !S.prefs.eqPin;
    setPref('eqPin', on);
    if (on) { setPref('eqDockOpen', true); P.toast('Ekvalizér je pripnutý – uvidíte ho na každej stránke'); }
    else P.toast('Ekvalizér je odopnutý');
  }
  window.PlayerEq = { state: () => JSON.parse(JSON.stringify({ on: EQ.on, preset: EQ.preset, pre: eqPreamp(), bands: EQ.bands })), presets: () => Object.keys(EQ_PRESETS), filters: () => (Engine && Engine.filters || []).map(f => ({ t: f.type, f: Math.round(f.frequency.value), g: Math.round(f.gain.value * 10) / 10, q: Math.round(f.Q.value * 100) / 100 })) };

  if (window.PlayerAudio) window.PlayerAudio.configure(() => ({ vu: S.prefs.vu, vuColors: S.prefs.vuColors, an: S.prefs.an }), () => !audio.paused);

  // ------------------------------------------------------------------ časovač vypnutia, rýchlosť
  function updateSleepLabel() {
    const el = $('#np-sleep');
    if (S.sleepEndOfTrack) el.textContent = '🌙 Zastaví sa po tejto skladbe';
    else if (S.sleepAt) el.textContent = '🌙 Zastaví sa o ' + fmtTime((S.sleepAt - Date.now()) / 1000);
    else el.textContent = '';
    updateStatus();
  }
  setInterval(() => {
    if (S.sleepAt && Date.now() >= S.sleepAt) { S.sleepAt = 0; audio.pause(); P.toast('Časovač vypnutia – dobrú noc 🌙'); }
    updateSleepLabel();
  }, 1000);
  async function sleepTimer() {
    const v = await choose('Časovač vypnutia', [
      ['0', 'Vypnúť časovač'], ['15', '15 minút'], ['30', '30 minút'], ['45', '45 minút'], ['60', '1 hodina'], ['90', '1,5 hodiny'], ['end', 'Po skončení skladby']
    ]);
    if (v == null) return;
    S.sleepAt = 0; S.sleepEndOfTrack = false;
    if (v === 'end') S.sleepEndOfTrack = true;
    else if (v !== '0') S.sleepAt = Date.now() + (+v) * 60000;
    updateSleepLabel();
    if (v !== '0') P.toast('Časovač nastavený');
  }
  function cycleSpeed() {
    const rates = [0.75, 1, 1.25, 1.5, 2];
    S.rate = rates[(rates.indexOf(S.rate) + 1) % rates.length];
    audio.playbackRate = S.rate; updateButtons(); saveState();
  }

  // ------------------------------------------------------------------ dialógy
  let dlgResolve = null;
  const dlgModal = () => bootstrap.Modal.getOrCreateInstance('#modal-dialog');
  function dialog({ title, text = '', input = null, ok = 'OK', danger = false, html = null, password = false }) {
    const m = $('#modal-dialog');
    // predchádzajúci dialóg sa ešte zatvára (animácia) – nový otvoríme až potom, inak by ho Bootstrap ignoroval
    if (m.style.display === 'block' && !m.classList.contains('show')) {
      return new Promise(r => m.addEventListener('hidden.bs.modal', r, { once: true })).then(() => dialog({ title, text, input, ok, danger, html, password }));
    }
    return new Promise(resolve => {
      dlgResolve = resolve;
      $('#dlg-title').textContent = title;
      if (html) $('#dlg-text').innerHTML = html; else $('#dlg-text').textContent = text;
      const inp = $('#dlg-input');
      inp.classList.toggle('d-none', input === null);
      inp.value = input || '';
      inp.type = password ? 'password' : 'text';
      inp.autocomplete = password ? 'current-password' : 'off';
      const okBtn = $('#dlg-ok');
      okBtn.textContent = ok; okBtn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
      okBtn.classList.toggle('d-none', !!html);
      dlgModal().show();
      if (input !== null) setTimeout(() => inp.focus(), 300);
    });
  }
  $('#form-dialog').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = $('#dlg-input');
    const r = dlgResolve; dlgResolve = null;
    dlgModal().hide();
    if (r) r(inp.classList.contains('d-none') ? true : inp.value.trim());
  });
  $('#modal-dialog').addEventListener('hidden.bs.modal', () => { if (dlgResolve) { dlgResolve(null); dlgResolve = null; } });
  $('#dlg-text').addEventListener('click', (e) => {
    const b = e.target.closest('[data-choice]'); if (!b) return;
    const r = dlgResolve; dlgResolve = null; dlgModal().hide(); if (r) r(b.dataset.choice);
  });
  const confirmDlg = (title, text, ok = 'Áno', danger = true) => dialog({ title, text, ok, danger });
  const promptDlg = (title, value = '', ok = 'Uložiť') => dialog({ title, input: value, ok });
  /** Citlivá akcia – server žiada znova zadať heslo (platí 15 minút). */
  window.PLAYER_REAUTH = async () => {
    for (let i = 0; i < 3; i++) {
      const pw = await dialog({ title: '🔐 Potvrďte heslo', text: i ? 'Nesprávne heslo, skúste znova.' : 'Táto akcia je citlivá. Zadajte svoje heslo.', input: '', password: true, ok: 'Potvrdiť' });
      if (!pw) return false;
      try { await P.api('reauth', { password: pw }, { noReauth: true, noQueue: true }); return true; }
      catch (e) { if (e.status !== 422 || /pokusov/.test(e.message)) { P.toast(e.message, 'danger'); return false; } }
    }
    return false;
  };
  const choose = (title, options) => dialog({
    title, html: '<div class="list-group">' + options.map(([v, l]) => `<button type="button" class="list-group-item list-group-item-action" data-choice="${esc(v)}">${esc(l)}</button>`).join('') + '</div>'
  });

  // ------------------------------------------------------------------ inteligentné playlisty (plnia sa samé podľa pravidiel)
  const SMART_FIELDS = {
    title: ['Názov', 'text'], artist: ['Interpret', 'text'], album: ['Album', 'text'], genre: ['Žáner', 'text'], format: ['Formát', 'text'],
    year: ['Rok', 'num'], plays: ['Počet prehratí', 'num'], duration: ['Dĺžka (minúty)', 'num'],
    added: ['Pridané', 'date'], last_played: ['Naposledy hrané', 'date'],
    rating: ['Hodnotenie (0–5)', 'num'], bpm: ['Tempo (BPM)', 'num'],
    fav: ['Obľúbená', 'bool'], note: ['Má poznámku', 'bool'], lyrics: ['Má text piesne', 'bool'], offline: ['Uložená offline', 'bool'], book: ['Audiokniha', 'bool']
  };
  const SMART_OPS = {
    text: [['contains', 'obsahuje'], ['not_contains', 'neobsahuje'], ['is', 'je presne'], ['is_not', 'nie je'], ['empty', 'je prázdne']],
    num: [['gt', 'viac ako'], ['lt', 'menej ako'], ['eq', 'presne']],
    date: [['within', 'v posledných … dňoch'], ['older', 'pred viac ako … dňami'], ['never', 'nikdy']],
    bool: [['yes', 'áno'], ['no', 'nie']]
  };
  const SMART_SORTS = { random: 'Náhodne', rating: 'Hodnotenie', bpm: 'Tempo (BPM)', key: 'Tónina (mix)', plays: 'Najhranejšie', added: 'Naposledy pridané', last_played: 'Naposledy hrané', least: 'Najmenej hrané', artist: 'Interpret', title: 'Názov', year: 'Rok' };
  const SMART_PRESETS = [
    { name: 'Najhranejšie', match: 'all', rules: [{ f: 'plays', op: 'gt', v: 0 }], sort: 'plays', limit: 50 },
    { name: 'Nedávno pridané', match: 'all', rules: [{ f: 'added', op: 'within', v: 30 }], sort: 'added', limit: 100 },
    { name: 'Ešte nepočúvané', match: 'all', rules: [{ f: 'plays', op: 'eq', v: 0 }], sort: 'random', limit: 0 },
    { name: 'Zabudnuté obľúbené', match: 'all', rules: [{ f: 'fav', op: 'yes' }, { f: 'last_played', op: 'older', v: 60 }], sort: 'random', limit: 50 },
    { name: 'Krátke skladby', match: 'all', rules: [{ f: 'duration', op: 'lt', v: 3 }], sort: 'random', limit: 0 },
    { name: 'Najlepšie hodnotené', match: 'all', rules: [{ f: 'rating', op: 'gt', v: 3 }], sort: 'rating', limit: 0 },
    { name: 'Päť hviezdičiek', match: 'all', rules: [{ f: 'rating', op: 'eq', v: 5 }], sort: 'random', limit: 0 },
    { name: 'Nehodnotené', match: 'all', rules: [{ f: 'rating', op: 'eq', v: 0 }], sort: 'plays', limit: 0 }
  ];
  const smartLists = () => Array.isArray(S.prefs.smart) ? S.prefs.smart.filter(x => x && x.id) : [];
  const toTime = (s) => s ? Date.parse(String(s).replace(' ', 'T')) : NaN;
  function smartMatch(t, r) {
    const kind = (SMART_FIELDS[r.f] || [])[1];
    if (kind === 'bool') {
      const v = r.f === 'offline' ? OFF.has(t.id) : !!t[r.f];
      return r.op === 'no' ? !v : v;
    }
    if (kind === 'text') {
      const v = norm(t[r.f] || ''), q = norm(r.v || '');
      if (r.op === 'empty') return !v;
      if (r.op === 'is') return v === q;
      if (r.op === 'is_not') return v !== q;
      if (r.op === 'not_contains') return !v.includes(q);
      return v.includes(q);
    }
    if (kind === 'num') {
      let v = r.f === 'duration' ? (t.duration || 0) / 60 : +(t[r.f] || 0);
      const q = +r.v || 0;
      if ((r.f === 'year' && !t.year) || (r.f === 'bpm' && !t.bpm)) return false;
      return r.op === 'gt' ? v > q : r.op === 'lt' ? v < q : Math.round(v) === Math.round(q);
    }
    if (kind === 'date') {
      const tm = toTime(t[r.f]);
      if (r.op === 'never') return isNaN(tm);
      const days = (Date.now() - tm) / 86400000;
      if (isNaN(tm)) return r.op === 'older';
      return r.op === 'within' ? days <= (+r.v || 0) : days > (+r.v || 0);
    }
    return true;
  }
  const hashStr = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  function smartTracks(sp) {
    const rules = (sp.rules || []).filter(r => SMART_FIELDS[r.f]);
    let list = S.tracks.filter(t => !rules.length || (sp.match === 'any' ? rules.some(r => smartMatch(t, r)) : rules.every(r => smartMatch(t, r))));
    const by = sp.sort || 'artist';
    if (by === 'random') { const seed = sp.seed || sp.id; list = list.slice().sort((a, b) => hashStr(seed + a.id) - hashStr(seed + b.id)); }
    else if (by === 'plays') list = list.slice().sort((a, b) => b.plays - a.plays || (toTime(b.last_played) || 0) - (toTime(a.last_played) || 0));
    else if (by === 'least') list = list.slice().sort((a, b) => a.plays - b.plays);
    else if (by === 'added') list = list.slice().sort((a, b) => (toTime(b.added) || 0) - (toTime(a.added) || 0) || b.id - a.id);
    else if (by === 'last_played') list = list.slice().sort((a, b) => (toTime(b.last_played) || 0) - (toTime(a.last_played) || 0));
    else if (by === 'year') list = list.slice().sort((a, b) => (b.year || 0) - (a.year || 0));
    else list = sortTracks(list, by);
    return sp.limit > 0 ? list.slice(0, sp.limit) : list;
  }
  function smartDescribe(sp) {
    const parts = (sp.rules || []).filter(r => SMART_FIELDS[r.f]).map(r => {
      const [label, kind] = SMART_FIELDS[r.f];
      const op = (SMART_OPS[kind].find(o => o[0] === r.op) || ['', ''])[1];
      if (kind === 'bool') return `${label}: ${op}`;
      if (r.op === 'never' || r.op === 'empty') return `${label} ${op}`;
      return `${label} ${op.replace('…', r.v)}${op.includes('…') ? '' : ' ' + r.v}`;
    });
    return (parts.length ? parts.join(sp.match === 'any' ? ' alebo ' : ' a ') : 'všetky skladby') + ` · ${SMART_SORTS[sp.sort] || ''}` + (sp.limit > 0 ? ` · max. ${sp.limit}` : '');
  }
  function smartEditor(sp) {
    const isNew = !sp;
    const cur = sp ? JSON.parse(JSON.stringify(sp)) : { id: 's' + Date.now().toString(36), name: '', match: 'all', rules: [{ f: 'plays', op: 'gt', v: 0 }], sort: 'plays', limit: 50 };
    const ruleRow = (r) => {
      const kind = SMART_FIELDS[r.f][1];
      return `<div class="smart-rule d-flex gap-1 mb-1 align-items-center">
        <select class="form-select form-select-sm" data-r="f">${Object.entries(SMART_FIELDS).map(([k, [l]]) => `<option value="${k}"${k === r.f ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <select class="form-select form-select-sm" data-r="op">${SMART_OPS[kind].map(([k, l]) => `<option value="${k}"${k === r.op ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <input class="form-control form-control-sm" data-r="v" value="${esc(r.v ?? '')}" ${kind === 'bool' || ['never', 'empty'].includes(r.op) ? 'hidden' : ''} ${kind === 'text' ? '' : 'type="number" inputmode="decimal"'} placeholder="${kind === 'date' ? 'dní' : ''}">
        <button type="button" class="btn btn-sm btn-icon" data-r="del" aria-label="Odstrániť pravidlo"><i class="bi bi-x-lg"></i></button></div>`;
    };
    const html = `<div class="smart-ed">
      ${isNew ? `<div class="mb-2"><div class="small text-body-secondary mb-1">Rýchly výber:</div><div class="d-flex flex-wrap gap-1">${SMART_PRESETS.map((p, i) => `<button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-preset="${i}">${esc(p.name)}</button>`).join('')}</div></div>` : ''}
      <label class="small w-100 mb-2">Názov<input class="form-control" id="sm-name" value="${esc(cur.name)}" maxlength="80" placeholder="Napr. Moje top 50"></label>
      <div class="small mb-1">Skladby, ktoré spĺňajú <select class="form-select form-select-sm d-inline-block w-auto" id="sm-match"><option value="all">všetky</option><option value="any">aspoň jedno</option></select> z pravidiel:</div>
      <div id="sm-rules"></div>
      <button type="button" class="btn btn-sm btn-link px-0" id="sm-add"><i class="bi bi-plus-lg"></i> Pridať pravidlo</button>
      <div class="row g-2 mt-1"><div class="col-7"><label class="small w-100">Zoradiť<select class="form-select form-select-sm" id="sm-sort">${Object.entries(SMART_SORTS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label></div>
        <div class="col-5"><label class="small w-100">Max. skladieb (0 = všetky)<input class="form-control form-control-sm" type="number" min="0" id="sm-limit"></label></div></div>
      <div class="small text-body-secondary mt-2" id="sm-count"></div>
      <button type="button" class="btn btn-primary w-100 mt-2" id="sm-save">${isNew ? 'Vytvoriť' : 'Uložiť'}</button></div>`;
    $('#modal-dialog .modal-dialog').classList.add('modal-lg');
    dialog({ title: isNew ? '✨ Nový inteligentný playlist' : '✨ Pravidlá playlistu', html });
    const box = $('#dlg-text');
    $('#modal-dialog').addEventListener('hidden.bs.modal', () => { box.onclick = box.oninput = box.onchange = null; $('#modal-dialog .modal-dialog').classList.remove('modal-lg'); }, { once: true });
    const draw = () => {
      $('#sm-name').value = cur.name; $('#sm-match').value = cur.match; $('#sm-sort').value = cur.sort; $('#sm-limit').value = cur.limit || 0;
      $('#sm-rules').innerHTML = cur.rules.map(ruleRow).join('') || '<div class="small text-body-secondary mb-1">Bez pravidiel = všetky skladby.</div>';
      count();
    };
    const count = () => { const n = smartTracks(cur).length; $('#sm-count').textContent = `Teraz to je ${n} ${plural(n, 'skladba', 'skladby', 'skladieb')}.`; };
    const readRules = () => { cur.rules = $$('.smart-rule', box).map(row => ({ f: $('[data-r="f"]', row).value, op: $('[data-r="op"]', row).value, v: $('[data-r="v"]', row).value })); };
    box.oninput = box.onchange = (e) => {
      if (e.target.id === 'sm-name') { cur.name = e.target.value; return; }
      if (e.target.id === 'sm-match') cur.match = e.target.value;
      if (e.target.id === 'sm-sort') cur.sort = e.target.value;
      if (e.target.id === 'sm-limit') cur.limit = Math.max(0, +e.target.value || 0);
      if (e.target.dataset.r === 'f' && e.type === 'change') { readRules(); const i = $$('.smart-rule', box).indexOf(e.target.closest('.smart-rule')); const k = SMART_FIELDS[cur.rules[i].f][1]; cur.rules[i].op = SMART_OPS[k][0][0]; cur.rules[i].v = k === 'date' ? 30 : k === 'num' ? 0 : ''; draw(); return; }
      if (e.target.dataset.r === 'op' && e.type === 'change') { readRules(); draw(); return; }
      if (e.target.dataset.r) readRules();
      count();
    };
    box.onclick = (e) => {
      const pr = e.target.closest('[data-preset]');
      if (pr) { Object.assign(cur, JSON.parse(JSON.stringify(SMART_PRESETS[+pr.dataset.preset]))); draw(); return; }
      if (e.target.closest('#sm-add')) { readRules(); cur.rules.push({ f: 'artist', op: 'contains', v: '' }); draw(); return; }
      const del = e.target.closest('[data-r="del"]');
      if (del) { readRules(); cur.rules.splice($$('.smart-rule', box).indexOf(del.closest('.smart-rule')), 1); draw(); return; }
      if (e.target.closest('#sm-save')) {
        readRules();
        cur.name = ($('#sm-name').value || '').trim() || 'Inteligentný playlist';
        const list = smartLists().filter(x => x.id !== cur.id);
        if (isNew) list.push(cur); else list.splice(Math.max(0, smartLists().findIndex(x => x.id === cur.id)), 0, cur);
        if (JSON.stringify(list).length > 9000) { P.toast('Príliš veľa pravidiel – zjednodušte playlisty.', 'warning'); return; }
        setPref('smart', list);
        bootstrap.Modal.getOrCreateInstance('#modal-dialog').hide();
        renderSidePlaylists();
        if (isNew) location.hash = '#smart/' + cur.id; else render();
      }
    };
    draw();
  }

  // ------------------------------------------------------------------ zdieľanie odkazom
  const SH_DAYS = [[1, '1 deň'], [7, '7 dní'], [30, '30 dní'], [365, '1 rok'], [0, 'Bez obmedzenia']];
  const shDaysSel = (id, sel) => `<select class="form-select form-select-sm" id="${id}" data-native>${SH_DAYS.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  /** Riadok existujúceho odkazu: kopírovať, upraviť (platnosť od teraz, sťahovanie), zrušiť. */
  function shareRowHtml(x, showName) {
    const exp = +x.expired ? '<span class="text-danger">vypršal</span>' : x.expires_at ? 'platí do ' + esc(new Date(x.expires_at.replace(' ', 'T')).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })) : 'bez obmedzenia';
    return `<li class="list-group-item sh-row" data-sh="${esc(x.token)}">
      <div class="d-flex justify-content-between gap-2 align-items-center">
        <div class="overflow-hidden">${showName ? `<i class="bi ${x.kind === 'playlist' ? 'bi-music-note-list' : 'bi-music-note'}"></i> ${esc(x.name || '(zmazané)')}` : `<span class="font-monospace small text-truncate d-block">${esc(x.url.replace(/^https?:\/\//, ''))}</span>`}
          <div class="small text-body-secondary">${exp} · zobrazení ${x.views}${+x.allow_download ? ' · so sťahovaním' : ''} · vytvorený ${esc(new Date(x.created_at.replace(' ', 'T')).toLocaleDateString('sk-SK'))}</div></div>
        <div class="d-flex gap-1 flex-shrink-0">
          <button type="button" class="btn btn-sm btn-outline-secondary" data-sh-copy="${esc(x.url)}" title="Kopírovať odkaz" aria-label="Kopírovať odkaz"${+x.expired ? ' disabled' : ''}><i class="bi bi-clipboard"></i></button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-sh-edit title="Upraviť platnosť a sťahovanie" aria-label="Upraviť"><i class="bi bi-pencil"></i></button>
          <button type="button" class="btn btn-sm btn-outline-danger" data-sh-del title="Zrušiť odkaz" aria-label="Zrušiť"><i class="bi bi-trash"></i></button></div></div>
      <div class="sh-edit row g-2 align-items-end mt-1" hidden>
        <div class="col-6 col-sm-5"><label class="small w-100">Platnosť od teraz${shDaysSel('she-' + x.token, x.expires_at ? 30 : 0)}</label></div>
        <div class="col-6 col-sm-4"><div class="form-check mb-1"><input class="form-check-input" type="checkbox" id="shd-${esc(x.token)}"${+x.allow_download ? ' checked' : ''}><label class="form-check-label small" for="shd-${esc(x.token)}">Povoliť stiahnutie</label></div></div>
        <div class="col-12 col-sm-3"><button type="button" class="btn btn-sm btn-primary w-100" data-sh-save>Uložiť</button></div></div></li>`;
  }
  /** Ovládanie zoznamu odkazov (v Nastaveniach aj v okne Zdieľať). */
  function bindShareList(box, reload) {
    box.onclick = async (e) => {
      const row = e.target.closest('.sh-row'); if (!row) return;
      const token = row.dataset.sh;
      const cp = e.target.closest('[data-sh-copy]');
      if (cp) { navigator.clipboard.writeText(cp.dataset.shCopy).then(() => P.toast('Odkaz skopírovaný', 'success'), () => P.toast(cp.dataset.shCopy, 'secondary', 8000)); return; }
      if (e.target.closest('[data-sh-edit]')) { const ed = $('.sh-edit', row); ed.hidden = !ed.hidden; return; }
      if (e.target.closest('[data-sh-del]')) {
        if (!await confirmDlg('Zrušiť odkaz?', 'Kto má tento odkaz, už si skladbu ani playlist nevypočuje. Nedá sa to vrátiť.', 'Zrušiť odkaz')) return;
        try { await P.api('share_delete', { token }, { noQueue: true }); P.toast('Odkaz zrušený'); reload(); } catch (er) { P.toast(er.message, 'danger'); }
        return;
      }
      if (e.target.closest('[data-sh-save]')) {
        try {
          await P.api('share_update', { token, days: +$('#she-' + CSS.escape(token), row).value, download: $('#shd-' + CSS.escape(token), row).checked }, { noQueue: true });
          P.toast('Odkaz upravený', 'success'); reload();
        } catch (er) { P.toast(er.message, 'danger'); }
      }
    };
  }
  async function shareDialog(kind, id, name) {
    const html = `<div class="share-dlg">
      <p class="small text-body-secondary mb-2">Ktokoľvek s odkazom si ${kind === 'playlist' ? 'playlist' : 'skladbu'} „${esc(name)}“ vypočuje aj bez účtu. Odkazy môžete kedykoľvek upraviť alebo zrušiť – tu alebo v Nastaveniach.</p>
      <div id="sh-existing"></div>
      <h3 class="h6 mt-2">Nový odkaz</h3>
      <div class="row g-2 mb-2"><div class="col-7"><label class="small w-100">Platnosť${shDaysSel('sh-days', 7)}</label></div>
      <div class="col-5 d-flex align-items-end"><div class="form-check mb-1"><input class="form-check-input" type="checkbox" id="sh-dl"><label class="form-check-label small" for="sh-dl">Povoliť stiahnutie</label></div></div></div>
      <div id="sh-result"></div>
      <button type="button" class="btn btn-primary w-100" id="sh-create"><i class="bi bi-link-45deg"></i> Vytvoriť odkaz</button></div>`;
    const pr = dialog({ title: '🔗 Zdieľať odkazom', html });
    const ex = $('#sh-existing');
    const loadMine = async () => {
      try {
        const r = await P.api('shares', undefined, { noQueue: true });
        const mine = (r.shares || []).filter(x => x.kind === kind && +x.ref_id === +id);
        ex.innerHTML = mine.length ? `<h3 class="h6">Existujúce odkazy (${mine.length})</h3><ul class="list-group mb-2">${mine.map(x => shareRowHtml(x, false)).join('')}</ul>` : '';
      } catch (e) { ex.innerHTML = ''; }
    };
    bindShareList(ex, loadMine);
    loadMine();
    $('#sh-create').onclick = async () => {
      try {
        const r = await P.api('share_create', { kind, id, days: +$('#sh-days').value, download: $('#sh-dl').checked }, { noQueue: true });
        $('#sh-result').innerHTML = `<div class="input-group mb-2"><input class="form-control form-control-sm font-monospace" readonly value="${esc(r.url)}" data-select-all aria-label="Odkaz">
          <button class="btn btn-sm btn-outline-secondary" type="button" id="sh-copy"><i class="bi bi-clipboard"></i></button></div>`;
        $('#sh-create').outerHTML = navigator.share ? '<button type="button" class="btn btn-primary w-100" id="sh-native"><i class="bi bi-share"></i> Poslať…</button>' : '';
        $('#sh-copy').onclick = () => { navigator.clipboard.writeText(r.url).then(() => P.toast('Odkaz skopírovaný', 'success'), () => {}); };
        const nb = $('#sh-native'); if (nb) nb.onclick = () => navigator.share({ title: name, url: r.url }).catch(() => {});
        navigator.clipboard && navigator.clipboard.writeText(r.url).then(() => P.toast('Odkaz vytvorený a skopírovaný', 'success'), () => {});
        loadMine();
      } catch (e) { P.toast(e.message, 'danger'); }
    };
    return pr;
  }
  async function loadShares(view) {
    const box = $('#share-list', view); if (!box) return;
    let r; try { r = await P.api('shares'); } catch (e) { box.innerHTML = `<li class="list-group-item small text-body-secondary">${esc(e.message)}</li>`; return; }
    if (!r.enabled) { box.innerHTML = '<li class="list-group-item small text-body-secondary">Zdieľanie odkazom vypol administrátor.</li>'; return; }
    box.innerHTML = r.shares.length ? r.shares.map(x => shareRowHtml(x, true)).join('')
      : '<li class="list-group-item small text-body-secondary">Zatiaľ ste nič nezdieľali. Odkaz vytvoríte v menu <i class="bi bi-three-dots-vertical"></i> pri skladbe alebo pri playliste.</li>';
    bindShareList(box, () => loadShares(view));
  }

  // ------------------------------------------------------------------ stiahnutie ZIP (hudba + .m3u8)
  /**
   * ZIP so zachovanou štruktúrou: zložka → podzložky → playlisty (priečinok) → zložky v playliste.
   * Server dostane len cesty (názvy) a ID skladieb; názvy si sám očistí od nepovolených znakov.
   */
  function zipTreeManifest(key) {
    const kind = key[0], id = key.slice(2), lists = [], dirs = [];
    const addPl = (pl, base) => {
      const tree = plTree(pl.id), items = [];
      const pathOf = (fid) => { const out = []; let f = tree.f.find(x => x.id === fid); const seen = new Set(); while (f && !seen.has(f.id)) { seen.add(f.id); out.unshift(f.name); f = tree.f.find(x => x.id === f.parent); } return out; };
      plTreeOrder(pl, tree).forEach(pos => { const tid = pl.tracks[pos]; if (T(tid) && tid > 0) items.push({ id: tid, sub: pathOf(plFolderOfTrack(tree, tid)) }); });
      tree.f.forEach(f => dirs.push(base.concat([pl.name], pathOf(f.id))));
      lists.push({ dir: base.concat([pl.name]), name: pl.name, items });
    };
    const addSmart = (sp, base) => lists.push({ dir: base.concat([sp.name]), name: sp.name, items: smartTracks(sp).filter(t => t && t.id > 0).map(t => ({ id: t.id, sub: [] })) });
    const walk = (fid, base) => {
      const c = folderChildren(fid);
      dirs.push(base);
      c.fs.forEach(f => walk(f.id, base.concat([f.name])));
      c.sm.forEach(sp => addSmart(sp, base));
      c.pls.forEach(pl => addPl(pl, base));
    };
    let name = 'Hudba';
    if (kind === 'f') { const f = folders().find(x => x.id === id); if (!f) return null; name = f.name; walk(id, [f.name]); }
    else if (kind === 'p') { const pl = S.playlists.find(x => x.id === +id); if (!pl) return null; name = pl.name; addPl(pl, []); }
    else if (kind === 's') { const sp = smartLists().find(x => x.id === id); if (!sp) return null; name = sp.name; addSmart(sp, []); }
    return { name, lists, dirs: dirs.filter(d => d.length) };
  }
  function zipTree(key) {
    const m = zipTreeManifest(key);
    if (!m) return;
    if (!m.lists.some(l => l.items.length)) { P.toast('Nie sú tu žiadne skladby na stiahnutie.', 'warning'); return; }
    downloadZip({ scope: 'tree', name: m.name, tree: JSON.stringify({ lists: m.lists, dirs: m.dirs }) });
  }
  async function downloadZip(params) {
    try {
      const r = await P.api('export_zip', { ...params, dry: 1 }, { noQueue: true });
      if (r.bytes > r.limit) { P.toast('Výber má viac ako 4 GB – stiahnite ho po albumoch alebo playlistoch.', 'warning', 6000); return; }
      if (!await confirmDlg('Stiahnuť ZIP?', `${r.count} ${plural(r.count, 'skladba', 'skladby', 'skladieb')} · ${fmtBytes(r.bytes)}. Sťahovanie môže chvíľu trvať.`, 'Stiahnuť', false)) return;
      let fr = $('#dl-frame');
      if (!fr) { fr = document.createElement('iframe'); fr.name = 'dl-frame'; fr.id = 'dl-frame'; fr.hidden = true; document.body.appendChild(fr); }
      const f = document.createElement('form');
      f.method = 'post'; f.action = 'api.php?action=export_zip'; f.target = 'dl-frame'; f.hidden = true;
      Object.entries({ ...params, csrf: window.PLAYER_CSRF }).forEach(([k, v]) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); });
      document.body.appendChild(f); f.submit(); f.remove();
      P.toast('Sťahovanie ZIP sa začalo', 'success');
    } catch (err) { P.toast(err.message, 'danger'); }
  }

  // ------------------------------------------------------------------ hromadná úprava značiek a hľadanie obalov
  function bulkEdit(list, { search = false } = {}) {
    list = list.filter(t => t && !t.foreign && t.id > 0);
    if (!list.length) { P.toast('Žiadne skladby na úpravu', 'warning'); return; }
    const same = (k) => { const v = [...new Set(list.map(t => t[k] || ''))]; return v.length === 1 ? v[0] : null; };
    const fields = [['artist', 'Interpret', 'dl-artists'], ['album', 'Album', 'dl-albums'], ['genre', 'Žáner', 'dl-genres'], ['year', 'Rok', '']];
    const uniq = (k) => [...new Set(S.tracks.map(x => x[k]).filter(Boolean))].sort().slice(0, 500).map(v => `<option value="${esc(v)}">`).join('');
    $('#dl-artists').innerHTML = uniq('artist'); $('#dl-albums').innerHTML = uniq('album'); $('#dl-genres').innerHTML = uniq('genre');
    const firstCover = list.find(t => t.cover);
    const html = `<div class="bulk-ed">
      <div class="row g-2">${fields.map(([k, l, dl]) => {
        const v = same(k);
        return `<div class="col-6"><label class="small w-100"><span class="d-flex align-items-center gap-1"><input class="form-check-input mt-0" type="checkbox" data-bk-on="${k}"> ${l}</span>
          <input class="form-control form-control-sm" data-bk="${k}" ${dl ? `list="${dl}"` : 'type="number" min="0" max="2999" inputmode="numeric"'} value="${esc(v === null ? '' : String(v))}" placeholder="${v === null ? '(rôzne – ponechať)' : ''}"></label></div>`;
      }).join('')}</div>
      <div class="small text-body-secondary mt-1">Zmenia sa len zaškrtnuté polia. Prázdne zaškrtnuté pole hodnotu vymaže.</div>
      <div class="bulk-cover d-flex gap-2 align-items-center mt-3">
        <img id="bk-cover" class="bk-cover" src="${esc(coverUrl(firstCover))}" alt="">
        <div class="flex-grow-1"><div class="fw-semibold small mb-1">Obal</div>
          <div class="d-flex flex-wrap gap-1">
            <button type="button" class="btn btn-sm btn-outline-secondary btn-pill" id="bk-find"><i class="bi bi-search"></i> Nájsť na internete</button>
            <label class="btn btn-sm btn-outline-secondary btn-pill mb-0"><i class="bi bi-image"></i> Nahrať obrázok<input type="file" accept="image/*" id="bk-file" hidden></label>
            <button type="button" class="btn btn-sm btn-link d-none" id="bk-cover-reset">Ponechať pôvodné</button>
          </div></div></div>
      <div id="bk-results" class="bk-results mt-2"></div>
      <details class="mt-3"${list.length <= 30 ? ' open' : ''}><summary class="small">Skladby (<span id="bk-n">${list.length}</span> z ${list.length})</summary>
        <div class="d-flex gap-2 small my-1"><button type="button" class="btn btn-link btn-sm p-0" data-bk-all="1">Označiť všetky</button><button type="button" class="btn btn-link btn-sm p-0" data-bk-all="0">Zrušiť označenie</button></div>
        <div class="bk-list">${list.map(t => `<label class="d-flex gap-2 align-items-center small py-1"><input class="form-check-input mt-0" type="checkbox" data-bk-id="${t.id}" checked>
          <span class="text-truncate">${esc(t.title)}${t.artist ? `<span class="text-body-secondary"> · ${esc(t.artist)}</span>` : ''}${t.album ? `<span class="text-body-secondary"> · ${esc(t.album)}</span>` : ''}</span></label>`).join('')}</div></details>
      <button type="button" class="btn btn-primary w-100 mt-3" id="bk-save">Uložiť zmeny</button></div>`;
    $('#modal-dialog .modal-dialog').classList.add('modal-lg');
    dialog({ title: list.length === 1 ? '🖼️ Obal a údaje skladby' : `✏️ Hromadná úprava (${list.length})`, html });
    const box = $('#dlg-text');
    $('#modal-dialog').addEventListener('hidden.bs.modal', () => { box.onclick = box.oninput = box.onchange = null; $('#modal-dialog .modal-dialog').classList.remove('modal-lg'); }, { once: true });
    let coverFile = null, coverUrlPick = null, found = [];
    const ids = () => $$('[data-bk-id]', box).filter(c => c.checked).map(c => +c.dataset.bkId);
    const resetCover = () => { coverFile = null; coverUrlPick = null; $('#bk-cover').src = coverUrl(firstCover); $('#bk-cover-reset').classList.add('d-none'); $$('.bk-res', box).forEach(x => x.classList.remove('active')); };
    const doSearch = async () => {
      const artist = ($('[data-bk="artist"]', box).value || same('artist') || '').trim();
      const album = ($('[data-bk="album"]', box).value || same('album') || '').trim();
      const res = $('#bk-results');
      if (!artist && !album) { res.innerHTML = '<div class="small text-body-secondary">Vyplňte interpreta alebo album, podľa ktorých sa má obal hľadať.</div>'; return; }
      res.innerHTML = '<div class="small text-body-secondary"><span class="spinner-border spinner-border-sm"></span> Hľadám obaly…</div>';
      try {
        const r = await P.api('cover_search', { artist, album }, { noQueue: true });
        found = r.results || [];
        res.innerHTML = found.length
          ? '<div class="bk-grid">' + found.map((x, i) => `<button type="button" class="bk-res" data-bk-res="${i}" title="${esc([x.artist, x.title, x.year].filter(Boolean).join(' · '))}">
              <img loading="lazy" src="api.php?action=cover_preview&url=${encodeURIComponent(x.thumb)}" alt=""><span class="text-truncate">${esc(x.title)}</span><small class="text-truncate">${esc([x.artist, x.year].filter(Boolean).join(' · '))}</small></button>`).join('') + '</div><div class="small text-body-secondary mt-1">Zdroj: iTunes Search a MusicBrainz / Cover Art Archive.</div>'
          : '<div class="small text-body-secondary">Nič sa nenašlo. Skúste upraviť názov albumu alebo interpreta.</div>';
      } catch (err) { res.innerHTML = `<div class="small text-danger">${esc(err.message)}</div>`; }
    };
    box.onclick = async (e) => {
      if (e.target.closest('#bk-find')) { doSearch(); return; }
      if (e.target.closest('#bk-cover-reset')) { resetCover(); return; }
      const all = e.target.closest('[data-bk-all]');
      if (all) { $$('[data-bk-id]', box).forEach(c => { c.checked = all.dataset.bkAll === '1'; }); $('#bk-n').textContent = ids().length; return; }
      const r = e.target.closest('[data-bk-res]');
      if (r) {
        const x = found[+r.dataset.bkRes];
        coverUrlPick = x.url; coverFile = null;
        $$('.bk-res', box).forEach(b => b.classList.toggle('active', b === r));
        $('#bk-cover').src = 'api.php?action=cover_preview&url=' + encodeURIComponent(x.thumb);
        $('#bk-cover-reset').classList.remove('d-none');
        const yr = $('[data-bk="year"]', box);
        if (x.year && !yr.value) { yr.value = x.year; $('[data-bk-on="year"]', box).checked = true; }
        const gn = $('[data-bk="genre"]', box);
        if (x.genre && !gn.value && same('genre') === '') { gn.value = x.genre; $('[data-bk-on="genre"]', box).checked = true; }
        return;
      }
      if (e.target.closest('#bk-save')) {
        const sel = ids();
        if (!sel.length) { P.toast('Nie je označená žiadna skladba', 'warning'); return; }
        const data = {};
        fields.forEach(([k]) => { if ($(`[data-bk-on="${k}"]`, box).checked) data[k] = $(`[data-bk="${k}"]`, box).value.trim(); });
        if (coverUrlPick) data.cover_url = coverUrlPick;
        if (!Object.keys(data).length && !coverFile) { P.toast('Nie je čo uložiť – zaškrtnite pole alebo vyberte obal', 'warning'); return; }
        let body = { ids: sel, ...data };
        if (coverFile) { body = new FormData(); body.append('ids', JSON.stringify(sel)); Object.entries(data).forEach(([k, v]) => body.append(k, v)); body.append('cover', coverFile); }
        const btn = e.target.closest('#bk-save'); btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Ukladám…';
        try {
          const r2 = await P.api('tracks_bulk', body, { noQueue: true });
          (r2.tracks || []).forEach(tr => { const t = T(tr.id); if (t) Object.assign(t, tr); });
          dlgModal().hide();
          if (current()) updateNowPlaying();
          render(); P.toast(`Upravené: ${r2.updated} ${plural(r2.updated, 'skladba', 'skladby', 'skladieb')}`);
        } catch (err) { P.toast(err.message, 'danger'); btn.disabled = false; btn.textContent = 'Uložiť zmeny'; }
      }
    };
    box.oninput = (e) => {
      const k = e.target.dataset && e.target.dataset.bk;
      if (k) $(`[data-bk-on="${k}"]`, box).checked = true;
    };
    box.onchange = (e) => {
      if (e.target.id === 'bk-file' && e.target.files[0]) {
        coverFile = e.target.files[0]; coverUrlPick = null;
        $('#bk-cover').src = URL.createObjectURL(coverFile);
        $('#bk-cover-reset').classList.remove('d-none');
        $$('.bk-res', box).forEach(x => x.classList.remove('active'));
      }
      if (e.target.dataset && e.target.dataset.bkId) $('#bk-n').textContent = ids().length;
    };
    if (search) doSearch();
  }

  // ------------------------------------------------------------------ kontextové menu skladby
  const ctxMenu = document.createElement('div');
  ctxMenu.className = 'ctx-menu dropdown-menu shadow';
  document.body.appendChild(ctxMenu);
  let ctxTrack = null, ctxOpts = {};
  function openCtx(btn, trackId, opts = {}) {
    if (document.documentElement.classList.contains('kiosk')) return;
    if (trackId < 0) { LOCAL.menu(trackId); return; }
    ctxTrack = T(trackId); ctxOpts = opts;
    if (!ctxTrack) return;
    const t = ctxTrack, off = OFF.has(t.id);
    const it = (cmd, icon, label, cls) => `<button class="dropdown-item ${cls || ''}" data-cmd="${cmd}"><i class="bi ${icon}"></i> ${label}</button>`;
    const groups = [
      ['go', 'bi-compass', 'Prejsť na', [it('artist', 'bi-person', 'Interpret' + (t.artist ? ': ' + esc(t.artist) : '')), it('album', 'bi-disc', 'Album' + (t.album ? ': ' + esc(t.album) : '')), it('dupes', 'bi-files', 'Podobné / duplicitné skladby')]],
      ['notes', 'bi-journal-text', 'Poznámky a text', [
        ...(t.note ? [it('note-view', 'bi-journal-text', 'Zobraziť poznámku')] : []),
        it('notes', 'bi-journal-richtext', t.note ? 'Upraviť poznámky' : 'Pridať poznámky'),
        it('lyrics', 'bi-music-note-list', t.lyrics ? 'Upraviť text piesne' : 'Pridať text piesne'),
        KARA.on ? it('karaoke-stop', 'bi-mic-mute', 'Vypnúť karaoke') : it('karaoke', 'bi-mic', 'Karaoke (bez spevu + text)')]],
      ['book', 'bi-book', 'Audiokniha a záložky', [
        it('book', t.book ? 'bi-toggle-on' : 'bi-toggle-off', t.book ? 'Režim audioknihy: zapnutý' : 'Režim audioknihy (pamätať pozíciu)'),
        it('marks', 'bi-bookmark', 'Záložky a kapitoly' + (t.marks && t.marks.length ? ` (${t.marks.length})` : '')),
        it('mark-add', 'bi-bookmark-plus', 'Pridať záložku na aktuálnom mieste')]],
      ['edit', 'bi-pencil-square', 'Upraviť', [
        it('edit', 'bi-pencil', 'Údaje skladby'), it('cover', 'bi-image', 'Nájsť obal'),
        it('trim', 'bi-scissors', t.trim ? 'Upraviť / orezať (orezaná)' : 'Upraviť / orezať zvuk'),
        it('bpm', 'bi-speedometer', t.bpm ? `Tempo a tónina: ${Math.round(t.bpm)} BPM${t.key ? ' · ' + t.key : ''}` : 'Zmerať tempo (BPM) a tóninu')]],
      ['file', 'bi-box-arrow-up', 'Súbor a zdieľanie', [
        it('offline', off ? 'bi-cloud-minus' : 'bi-cloud-arrow-down', off ? 'Odstrániť z offline' : 'Uložiť offline'),
        it('download', 'bi-download', 'Stiahnuť'), it('share', 'bi-share', 'Zdieľať odkazom')]],
      ...(opts.playlistId ? [['pl', 'bi-music-note-list', 'V tomto playliste', [it('plf-move', 'bi-folder-symlink', 'Presunúť do zložky v playliste'), it('pl-remove', 'bi-x-circle', 'Odstrániť z playlistu')]]] : []),
    ];
    const plOf = opts.playlistId ? S.playlists.find(p => p.id === +opts.playlistId) : null;
    if (plOf && plOf.shared && !plOf.canEdit) groups.splice(groups.findIndex(g => g[0] === 'pl'), 1);
    if (t.foreign) {
      // skladba iného používateľa (zo spoločného playlistu): len počúvanie, text, offline, stiahnutie
      const keep = { go: ['artist', 'album'], notes: ['karaoke', 'karaoke-stop'], file: ['offline', 'download'], pl: ['pl-remove'] };
      for (let k = groups.length - 1; k >= 0; k--) {
        const g = groups[k], allow = keep[g[0]];
        if (!allow) { groups.splice(k, 1); continue; }
        g[3] = g[3].filter(h => allow.some(c => h.includes(`data-cmd="${c}"`)));
        if (!g[3].length) groups.splice(k, 1);
      }
    }
    let open = ''; try { open = localStorage.getItem('player.ctxGrp') || ''; } catch (e) { /* ignore */ }
    if (open && !groups.some(g => g[0] === open)) open = '';
    const q = (cmd, icon, label, on) => `<button class="ctx-q${on ? ' on' : ''}" data-cmd="${cmd}" title="${label}"><i class="bi ${icon}"></i><span>${label}</span></button>`;
    ctxMenu.innerHTML = `<div class="ctx-head text-truncate">${esc(t.title)}</div>
      ${t.foreign ? `<div class="ctx-head pt-0 small"><i class="bi bi-person"></i> Skladba používateľa ${esc(t.owner || '')}</div>` : ''}
      <div class="ctx-quick"${t.foreign ? ' style="grid-template-columns:repeat(3,1fr)"' : ''}>${q('play-next', 'bi-arrow-return-right', 'Ako ďalšia')}${q('queue', 'bi-list-ol', 'Do fronty')}${q('playlist', 'bi-plus-square', 'Do playlistu')}${t.foreign ? '' : q('fav', t.fav ? 'bi-heart-fill' : 'bi-heart', t.fav ? 'Obľúbená' : 'Obľúbiť', t.fav)}</div>
      ${t.foreign ? '' : `<div class="ctx-rate" role="group" aria-label="Hodnotenie">${starsHtml(t.rating, true)}</div>`}
      ${groups.map(([id, icon, label, items]) => `<div class="ctx-grp${open === id ? ' open' : ''}" data-grp="${id}">
        <button class="ctx-grp-h" data-grp-toggle="${id}" aria-expanded="${open === id}"><i class="bi ${icon}"></i> <span>${label}</span><i class="bi bi-chevron-down ctx-chev"></i></button>
        <div class="ctx-grp-b">${items.join('')}</div></div>`).join('')}
      ${t.foreign ? '' : `<hr class="dropdown-divider">${it('delete', 'bi-trash', 'Zmazať z knižnice', 'text-danger')}`}`;
    ctxMenu.classList.add('show');
    ctxBtn = btn; ctxAt = Date.now();
    placeCtx();
    document.body.classList.add('ctx-open');
  }
  let ctxBtn = null;
  function placeCtx() {
    const btn = ctxBtn;
    const mobile = window.innerWidth < 768;
    ctxMenu.classList.toggle('sheet', mobile);
    if (!mobile && btn) {
      const r = btn.getBoundingClientRect();
      const mh = ctxMenu.offsetHeight, mw = ctxMenu.offsetWidth;
      let top = r.bottom + 4; if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
      let left = r.right - mw; if (left < 8) left = 8;
      ctxMenu.style.top = top + 'px'; ctxMenu.style.left = left + 'px';
    } else { ctxMenu.style.top = ''; ctxMenu.style.left = ''; }
  }
  function closeCtx() { ctxMenu.classList.remove('show'); document.body.classList.remove('ctx-open'); }
  document.addEventListener('click', (e) => { if (!e.target.closest('.ctx-menu') && !e.target.closest('[data-ctx]')) closeCtx(); }, true);
  let ctxAt = 0;
  // posun v samotnom menu (mobil: dlhý zoznam) ani posun hneď po otvorení menu nezatvára
  window.addEventListener('scroll', (e) => { if ((e.target instanceof Element && e.target.closest('.ctx-menu')) || Date.now() - ctxAt < 350) return; closeCtx(); }, true);
  ctxMenu.addEventListener('click', async (e) => {
    const g = e.target.closest('[data-grp-toggle]');
    if (g) {
      const id = g.dataset.grpToggle, box = g.parentElement, was = box.classList.contains('open');
      $$('.ctx-grp', ctxMenu).forEach(x => { x.classList.toggle('open', false); $('.ctx-grp-h', x).setAttribute('aria-expanded', 'false'); });
      if (!was) { box.classList.add('open'); g.setAttribute('aria-expanded', 'true'); }
      try { localStorage.setItem('player.ctxGrp', was ? '' : id); } catch (er) { /* ignore */ }
      placeCtx();
      return;
    }
    const st = e.target.closest('[data-rate]');
    if (st && ctxTrack) { setRating(ctxTrack, +st.dataset.rate); $('.ctx-rate', ctxMenu).innerHTML = starsHtml(ctxTrack.rating, true); return; }
    const b = e.target.closest('[data-cmd]'); if (!b) return;
    const t = ctxTrack; closeCtx();
    await trackCommand(b.dataset.cmd, t, ctxOpts);
  });

  async function trackCommand(cmd, t, opts = {}) {
    switch (cmd) {
      case 'play-next': addToQueue([t.id], true); break;
      case 'queue': addToQueue([t.id]); break;
      case 'playlist': pickPlaylist([t.id]); break;
      case 'fav': toggleFav(t); break;
      case 'artist': location.hash = '#artist/' + encodeURIComponent(t.artist || ''); break;
      case 'album': location.hash = '#album/' + encodeURIComponent(albumKey(t)); break;
      case 'edit': editTrack(t); break;
      case 'cover': bulkEdit([t], { search: true }); break;
      case 'notes': openNotes(t); break;
      case 'note-view': openNoteView(t); break;
      case 'lyrics': openLyrics(t); break;
      case 'trim': openTrim(t); break;
      case 'book': extSave([t.id], { book: !t.book }); refreshRows([t.id]); P.toast(t.book ? 'Režim audioknihy zapnutý – pozícia sa bude pamätať' : 'Režim audioknihy vypnutý'); break;
      case 'marks': openMarks(t); break;
      case 'mark-add': addMark(t); break;
      case 'bpm': analyzeBpm([t]); break;
      case 'karaoke': openKaraoke(t); break;
      case 'karaoke-stop': setKaraoke(false); P.toast('Karaoke vypnuté'); break;
      case 'dupes': location.hash = '#dupes/' + t.id; break;
      case 'share': shareDialog('track', t.id, t.title); break;
      case 'offline': if (OFF.has(t.id)) OFF.remove([t.id]); else OFF.save([t]); break;
      case 'download': downloadFile(`${BASE}stream.php?id=${t.id}&download=1`); break;
      case 'plf-move': { const pl = S.playlists.find(p => p.id === opts.playlistId); if (pl) plMoveTracks(pl, [t.id]); break; }
      case 'pl-remove': {
        const pl = S.playlists.find(p => p.id === opts.playlistId); if (!pl) break;
        const idx = opts.index ?? pl.tracks.indexOf(t.id);
        pl.tracks.splice(idx, 1);
        await P.api('playlist_set', { id: pl.id, track_ids: pl.tracks });
        await reloadPlaylists(); render(); P.toast('Odstránené z playlistu');
        break;
      }
      case 'delete':
        if (await confirmDlg('Zmazať skladbu?', `„${t.title}“ sa natrvalo odstráni zo servera.`, 'Zmazať')) {
          await P.api('track_delete', { id: t.id });
          removeTracksLocal([t.id]);
          P.toast('Skladba zmazaná');
        }
        break;
    }
  }

  function removeTracksLocal(ids) {
    const set = new Set(ids);
    const cur = S.queue[S.qi];
    setTracks(S.tracks.filter(t => !set.has(t.id)));
    S.orig = S.orig.filter(id => !set.has(id));
    S.queue = S.queue.filter(id => !set.has(id));
    if (set.has(cur)) { audio.pause(); audio.removeAttribute('src'); S.qi = Math.min(S.qi, S.queue.length - 1); updateNowPlaying(); }
    else S.qi = S.queue.indexOf(cur);
    S.playlists.forEach(p => { p.tracks = p.tracks.filter(id => !set.has(id)); p.count = p.tracks.length; });
    saveState(); render();
  }

  async function toggleFav(t) {
    if (!t) return;
    if (t.id < 0) { P.toast('Skladby zo zariadenia sa nedajú pridať do obľúbených – najprv ich nahrajte do knižnice.', 'secondary', 4000); return; }
    if (t.foreign) { P.toast('Skladba patrí inému používateľovi – pridajte si ju do svojho playlistu.', 'secondary', 4000); return; }
    t.fav = !t.fav;
    updateFav();
    $$(`.track-row[data-id="${t.id}"] .fav-btn`).forEach(b => { b.innerHTML = favIcon(t); b.classList.toggle('on', t.fav); });
    try { await P.api('favorite', { id: t.id, on: t.fav }); } catch (e) { t.fav = !t.fav; updateFav(); P.toast(e.message, 'danger'); }
    if ((S.prefs.offAuto || {}).fav) scheduleAutoSync();
    if (route.name === 'favorites') render();
  }

  // ------------------------------------------------------------------ doplnkové údaje skladby (hodnotenie, BPM, audiokniha)
  function extApply(t, d) {
    if ('rating' in d) t.rating = Math.max(0, Math.min(5, +d.rating || 0));
    if ('bpm' in d) t.bpm = d.bpm ? +d.bpm : null;
    if ('key' in d) t.key = d.key || null;
    if ('book' in d) t.book = !!d.book;
    if ('pos' in d) t.pos = d.pos > 0 ? +d.pos : null;
    if ('marks' in d) t.marks = Array.isArray(d.marks) ? d.marks : [];
  }
  async function extSave(ids, d, quiet) {
    ids = ids.filter(id => id > 0);
    ids.forEach(id => { const t = T(id); if (t) extApply(t, d); });
    if (!ids.length) return;
    try { await P.api('track_ext', ids.length === 1 ? { id: ids[0], ...d } : { ids, ...d }); }
    catch (e) { if (!quiet) P.toast(e.message, 'danger'); }
  }
  function starsHtml(r, interactive) {
    r = +r || 0;
    if (!interactive) return r ? `<span class="stars" title="Hodnotenie ${r} z 5">${'<i class="bi bi-star-fill"></i>'.repeat(r)}</span>` : '';
    return [1, 2, 3, 4, 5].map(i => `<button type="button" class="star-btn${i <= r ? ' on' : ''}" data-rate="${i}" aria-label="${i} z 5" title="${i === r ? 'Zrušiť hodnotenie' : 'Hodnotenie ' + i + ' z 5'}"><i class="bi ${i <= r ? 'bi-star-fill' : 'bi-star'}"></i></button>`).join('');
  }
  function refreshRows(ids) {
    ids.forEach(id => { const t = T(id); if (!t) return; $$(`.track-row[data-id="${id}"] .tr-sub`).forEach(el => { el.innerHTML = trackSub(t); }); });
  }
  function setRating(t, r) {
    if (!t || t.id < 0) return;
    if (t.rating === r) r = 0;
    extSave([t.id], { rating: r });
    refreshRows([t.id]); npRating();
    if ((S.prefs.offAuto || {}).fav) scheduleAutoSync();
  }
  /** Hviezdičky v celoobrazovkovom prehrávači. */
  function npRating() {
    const box = $('#np-rating'); if (!box) return;
    const t = current();
    box.hidden = !t || t.id < 0;
    if (t && t.id > 0) box.innerHTML = starsHtml(t.rating, true);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('#np-rating [data-rate]'); if (!b) return;
    setRating(current(), +b.dataset.rate);
  });

  // ------------------------------------------------------------------ playlist výber
  let pickIds = [];
  function pickPlaylist(ids) {
    pickIds = ids;
    $('#pl-pick').innerHTML = S.playlists.length ? orderedPlaylists().filter(p => !p.shared || p.canEdit).map(p => `<button class="list-group-item list-group-item-action d-flex justify-content-between" data-pl="${p.id}">
      <span><i class="bi ${p.shared ? 'bi-people' : 'bi-music-note-list'} me-2"></i>${esc(p.name)}${p.shared ? ` <small class="text-body-secondary">· ${esc(p.owner)}</small>` : ''}</span><span class="text-body-secondary small">${p.tracks.length}</span></button>`).join('')
      : '<div class="text-body-secondary small">Zatiaľ nemáte žiadny playlist.</div>';
    bootstrap.Modal.getOrCreateInstance('#modal-playlist').show();
  }
  $('#pl-pick').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pl]'); if (!b) return;
    const pl = S.playlists.find(p => p.id === +b.dataset.pl);
    const r = await P.api('playlist_add', { id: +b.dataset.pl, track_ids: pickIds });
    bootstrap.Modal.getInstance('#modal-playlist').hide();
    if (r.queued) {
      if (pl && Array.isArray(pl.tracks)) pickIds.forEach(id => { if (!pl.tracks.includes(id)) pl.tracks.push(id); });
      P.toast(`Pridané do „${pl ? pl.name : 'playlistu'}“ – odošle sa po pripojení k internetu`);
      if (route.name === 'playlist') render();
      return;
    }
    await reloadPlaylists();
    P.toast(`Pridané do „${pl ? pl.name : 'playlistu'}“ (${r.added})`);
    if (route.name === 'playlist') render();
  });
  $('#form-new-pl').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = e.target.name.value.trim(); if (!name) return;
    await P.api('playlist_create', { name, track_ids: pickIds });
    e.target.reset();
    bootstrap.Modal.getInstance('#modal-playlist').hide();
    await reloadPlaylists();
    P.toast(`Playlist „${name}“ vytvorený`);
  });
  async function newPlaylist(folder = '') {
    const name = await promptDlg(folder ? 'Nový playlist v zložke' : 'Nový playlist', '', 'Vytvoriť');
    if (!name) return;
    const r = await P.api('playlist_create', { name });
    await reloadPlaylists();
    if (folder) setItemFolder('p:' + r.id, folder);
    location.hash = '#playlist/' + r.id;
  }

  // ------------------------------------------------------------------ úprava skladby
  function editTrack(t) {
    const f = $('#form-edit');
    f.id.value = t.id; f.title.value = t.title; f.artist.value = t.artist; f.album.value = t.album;
    f.genre.value = t.genre; f.year.value = t.year || ''; f.track_no.value = t.track_no || ''; f.cover.value = '';
    $('#edit-cover').src = coverUrl(t);
    $('#edit-info').textContent = `${t.format.toUpperCase()} · ${fmtBytes(t.size)} · ${fmtTime(t.duration)} · prehrané ${t.plays}× · pridané ${new Date(t.added.replace(' ', 'T')).toLocaleDateString('sk-SK')}`;
    const uniq = (k) => [...new Set(S.tracks.map(x => x[k]).filter(Boolean))].sort().slice(0, 500).map(v => `<option value="${esc(v)}">`).join('');
    $('#dl-artists').innerHTML = uniq('artist'); $('#dl-albums').innerHTML = uniq('album'); $('#dl-genres').innerHTML = uniq('genre');
    bootstrap.Modal.getOrCreateInstance('#modal-edit').show();
  }
  $('#form-edit').cover.addEventListener('change', (e) => {
    const f = e.target.files[0]; if (f) $('#edit-cover').src = URL.createObjectURL(f);
  });
  $('#form-edit').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (!e.target.cover.files.length) fd.delete('cover');
    try {
      const { track } = await P.api('track_update', fd);
      const t = T(track.id); Object.assign(t, track);
      bootstrap.Modal.getInstance('#modal-edit').hide();
      if (current() && current().id === t.id) updateNowPlaying();
      render(); P.toast('Uložené');
    } catch (err) { P.toast(err.message, 'danger'); }
  });

  // ------------------------------------------------------------------ zoskupenia
  const albumKey = (t) => norm(t.album || '') + '\u0001' + (t.album ? '' : norm(t.artist));
  function groupBy(list, keyFn) {
    const m = new Map();
    list.forEach(t => { const k = keyFn(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t); });
    return m;
  }
  function albums() {
    const out = [];
    groupBy(S.tracks.filter(t => t.album), albumKey).forEach((list, key) => {
      const artists = [...new Set(list.map(t => t.artist).filter(Boolean))];
      list.sort((a, b) => (a.track_no || 999) - (b.track_no || 999) || a.title.localeCompare(b.title, 'sk'));
      out.push({ key, name: list[0].album, artist: artists.length === 1 ? artists[0] : (artists.length ? 'Rôzni interpreti' : ''), tracks: list,
        cover: list.find(t => t.cover) || list[0], year: Math.max(...list.map(t => t.year || 0)) || null });
    });
    return out.sort((a, b) => a.name.localeCompare(b.name, 'sk'));
  }
  function artists() {
    const out = [];
    groupBy(S.tracks, t => norm(t.artist)).forEach((list) => {
      out.push({ name: list[0].artist || '', tracks: list, cover: list.find(t => t.cover) || list[0], albums: new Set(list.map(t => t.album).filter(Boolean)).size });
    });
    return out.sort((a, b) => (a.name || '￿').localeCompare(b.name || '￿', 'sk'));
  }

  function sortTracks(list, by) {
    const s = list.slice();
    const cmp = (a, b) => String(a).localeCompare(String(b), 'sk', { sensitivity: 'base' });
    switch (by) {
      case 'title': return s.sort((a, b) => cmp(a.title, b.title));
      case 'album': return s.sort((a, b) => cmp(a.album, b.album) || (a.track_no || 999) - (b.track_no || 999));
      case 'added': return s.sort((a, b) => b.added.localeCompare(a.added) || b.id - a.id);
      case 'plays': return s.sort((a, b) => b.plays - a.plays);
      case 'duration': return s.sort((a, b) => b.duration - a.duration);
      case 'year': return s.sort((a, b) => (b.year || 0) - (a.year || 0));
      case 'rating': return s.sort((a, b) => (b.rating || 0) - (a.rating || 0) || b.plays - a.plays);
      case 'bpm': return s.sort((a, b) => (a.bpm || 999) - (b.bpm || 999));
      case 'key': return s.sort((a, b) => camelotOrd(a.key) - camelotOrd(b.key) || (a.bpm || 999) - (b.bpm || 999));
      case 'custom': {
        const pos = new Map((S.customOrder || []).map((id, i) => [id, i]));
        const known = s.filter(t => pos.has(t.id)).sort((a, b) => pos.get(a.id) - pos.get(b.id));
        return known.concat(sortTracks(s.filter(t => !pos.has(t.id)), 'added'));
      }
      default: return s.sort((a, b) => cmp(a.artist || '￿', b.artist || '￿') || cmp(a.album, b.album) || (a.track_no || 999) - (b.track_no || 999) || cmp(a.title, b.title));
    }
  }

  // ------------------------------------------------------------------ vykresľovanie zoznamov
  const favIcon = (t) => `<i class="bi ${t.fav ? 'bi-heart-fill' : 'bi-heart'}"></i>`;
  let listState = null;

  /**
   * Zmena poradia potiahnutím (myš aj dotyk). Prvky sa presúvajú naživo, po pustení sa zavolá onDrop(novéPoradie).
   * Funguje pre zoznamy aj mriežky.
   */
  function sortable(container, { item, handle, onDrop }) {
    if (container._sortable) return;
    container._sortable = true;
    let justDragged = false;
    container.addEventListener('click', (e) => {
      if (justDragged || e.target.closest(handle)) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    container.addEventListener('pointerdown', (e) => {
      const h = e.target.closest(handle);
      if (!h || !container.contains(h) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const el = h.closest(item.replace(/^:scope > /, '')); if (!el || ![...container.querySelectorAll(item)].includes(el)) return;
      e.preventDefault(); e.stopPropagation();
      const parent = el.parentElement;
      const before = [...parent.children];
      let x = e.clientX, y = e.clientY, moved = false;
      el.classList.add('dragging'); document.body.classList.add('is-dragging');
      const scroller = (() => { let n = parent; while (n && n !== document.body) { const st = getComputedStyle(n); if (/(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight) return n; n = n.parentElement; } return null; })();
      const place = () => {
        for (const s of parent.querySelectorAll(':scope > ' + item.replace(/^:scope > /, ''))) {
          if (s === el) continue;
          const r = s.getBoundingClientRect();
          if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
          const after = el.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING;
          if (after) s.after(el); else s.before(el);
          moved = true;
          if (navigator.vibrate && e.pointerType === 'touch') navigator.vibrate(5);
          break;
        }
      };
      const timer = setInterval(() => {
        const edge = 70, bottomEdge = window.innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pl-player-h')) || 84) - 60;
        let dy = 0;
        if (scroller) {
          const r = scroller.getBoundingClientRect();
          if (y < r.top + 30) dy = -8; else if (y > r.bottom - 30) dy = 8;
          if (dy) { scroller.scrollTop += dy; place(); }
          return;
        }
        if (y < edge + 60) dy = -Math.ceil((edge + 60 - y) / 6);
        else if (y > bottomEdge) dy = Math.ceil((y - bottomEdge) / 6);
        if (dy) { window.scrollBy(0, Math.max(-18, Math.min(18, dy))); place(); }
      }, 16);
      const move = (ev) => { x = ev.clientX; y = ev.clientY; place(); };
      const end = () => {
        clearInterval(timer);
        document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', end); document.removeEventListener('pointercancel', end);
        el.classList.remove('dragging'); document.body.classList.remove('is-dragging');
        justDragged = true; setTimeout(() => { justDragged = false; }, 50);
        const after = [...parent.children];
        if (moved && after.some((n, i) => n !== before[i])) onDrop([...parent.querySelectorAll(':scope > ' + item.replace(/^:scope > /, ''))]);
      };
      // poslucháče na dokumente – prvok sa počas ťahania presúva v DOM, takže by stratil zachytenie ukazovateľa
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
    });
  }

  // ------------------------------------------------------------------ ľavé menu: kategórie a šírka
  (() => {
    const root = document.documentElement, side = $('.sidebar'); if (!side) return;
    let closed; try { closed = new Set(JSON.parse(localStorage.getItem('player.side.closed') || '[]')); } catch (e) { closed = new Set(); }
    const applyGroups = () => $$('[data-side-group]', side).forEach(g => g.classList.toggle('closed', closed.has(g.dataset.sideGroup)));
    applyGroups();
    side.addEventListener('click', (e) => {
      const t = e.target.closest('[data-side-toggle]'); if (!t) return;
      const k = t.dataset.sideToggle;
      if (side.classList.contains('mini')) return;
      if (closed.has(k)) closed.delete(k); else closed.add(k);
      try { localStorage.setItem('player.side.closed', JSON.stringify([...closed])); } catch (er) { /* ignore */ }
      applyGroups();
    });
    // šírka menu – potiahnutím pravého okraja (ako v programoch); pod 150 px sa menu zmení na úzky pás s ikonami
    const MIN = 200, MAX = 480, MINI = 72;
    const setW = (w, save) => {
      const mini = w < 150;
      const width = mini ? MINI : Math.max(MIN, Math.min(MAX, Math.round(w)));
      root.style.setProperty('--pl-sidebar-w', width + 'px');
      side.classList.toggle('mini', mini); document.body.classList.toggle('side-mini', mini);
      if (save) try { localStorage.setItem('player.side.w', String(width)); } catch (e) { /* ignore */ }
    };
    try { const w = +localStorage.getItem('player.side.w'); if (w) setW(w, false); } catch (e) { /* ignore */ }
    const rz = $('#side-resizer'); if (!rz) return;
    rz.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); rz.setPointerCapture(e.pointerId);
      document.body.classList.add('side-resizing');
      const move = (ev) => setW(ev.clientX, false);
      const up = (ev) => {
        rz.releasePointerCapture(e.pointerId); rz.removeEventListener('pointermove', move); rz.removeEventListener('pointerup', up);
        document.body.classList.remove('side-resizing'); setW(ev.clientX, true);
        window.dispatchEvent(new Event('resize'));
      };
      rz.addEventListener('pointermove', move); rz.addEventListener('pointerup', up);
    });
    rz.addEventListener('dblclick', () => { root.style.removeProperty('--pl-sidebar-w'); side.classList.remove('mini'); document.body.classList.remove('side-mini'); try { localStorage.removeItem('player.side.w'); } catch (e) { /* ignore */ } window.dispatchEvent(new Event('resize')); });
    rz.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const cur = side.getBoundingClientRect().width; setW(cur + (e.key === 'ArrowRight' ? 20 : -20), true);
    });
    rz.tabIndex = 0;
  })();

  // ------------------------------------------------------------------ zložky vnútri playlistu (skladby v zložkách, strom)
  // zložky v playliste sú predvolene otvorené – pamätáme si len zatvorené
  const PLF_CLOSED = (() => { try { return new Set(JSON.parse(localStorage.getItem('player.plf.closed') || '[]')); } catch (e) { return new Set(); } })();
  const savePlfClosed = () => { try { localStorage.setItem('player.plf.closed', JSON.stringify([...PLF_CLOSED])); } catch (e) { /* ignore */ } };
  /** prefs.plTree = { [playlistId]: { f: [{ id, name, parent }], of: { [trackId]: folderId } } } */
  function plTree(plId) {
    const all = S.prefs.plTree && typeof S.prefs.plTree === 'object' ? S.prefs.plTree : {};
    const t = all[plId] || {};
    return { f: Array.isArray(t.f) ? t.f.filter(x => x && x.id) : [], of: t.of && typeof t.of === 'object' ? t.of : {} };
  }
  function savePlTree(plId, tree) {
    const all = Object.assign({}, S.prefs.plTree || {});
    // upratanie: zmazané playlisty, skladby, ktoré už v playliste nie sú
    Object.keys(all).forEach(k => { if (!S.playlists.some(p => p.id === +k)) delete all[k]; });
    const pl = S.playlists.find(p => p.id === +plId);
    const of = {}; Object.entries(tree.of || {}).forEach(([tid, fid]) => { if (pl && pl.tracks.includes(+tid) && tree.f.some(x => x.id === fid)) of[tid] = fid; });
    if (tree.f.length) all[plId] = { f: tree.f, of }; else delete all[plId];
    S.prefs.plTree = all; savePrefs();
  }
  const plFolderKids = (tree, fid) => tree.f.filter(x => (x.parent && tree.f.some(y => y.id === x.parent) ? x.parent : '') === fid).sort((a, b) => a.name.localeCompare(b.name, 'sk'));
  const plFolderOfTrack = (tree, tid) => { const f = tree.of[tid]; return f && tree.f.some(x => x.id === f) ? f : ''; };
  /** Pozície skladieb playlistu v poradí stromu (zložky, potom skladby mimo zložiek) – takto sa aj prehráva. */
  function plTreeOrder(pl, tree, fid = '') {
    let out = [];
    plFolderKids(tree, fid).forEach(f => { out = out.concat(plTreeOrder(pl, tree, f.id)); });
    pl.tracks.forEach((tid, pos) => { if (plFolderOfTrack(tree, tid) === fid && T(tid)) out.push(pos); });
    return out;
  }
  function plFolderDesc(tree, fid) { const out = [fid]; for (let i = 0; i < out.length; i++) tree.f.filter(x => x.parent === out[i]).forEach(x => out.push(x.id)); return out; }
  async function plPickFolder(pl, title, current, exclude = new Set()) {
    const tree = plTree(pl.id);
    const opts = [['__root', (current === '' ? '✓ ' : '') + '— Bez zložky —']];
    const walk = (pid, d) => plFolderKids(tree, pid).forEach(f => { if (exclude.has(f.id)) return; opts.push([f.id, (current === f.id ? '✓ ' : '') + ' '.repeat(d) + '📁 ' + f.name]); walk(f.id, d + 1); });
    walk('', 0);
    opts.push(['__new', '＋ Nová zložka…']);
    const r = await choose(title, opts);
    if (!r) return null;
    if (r === '__root') return '';
    if (r === '__new') return (await plNewFolder(pl, '')) || null;
    return r;
  }
  async function plNewFolder(pl, parent) {
    const name = await promptDlg('Nová zložka v playliste', '', 'Vytvoriť');
    if (!name) return '';
    const tree = plTree(pl.id);
    const id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    tree.f.push({ id, name: name.slice(0, 80), parent: parent || '' });
    FOLD_OPEN.add(id); if (parent) FOLD_OPEN.add(parent); saveFoldOpen();
    savePlTree(pl.id, tree); render();
    return id;
  }
  async function plMoveTracks(pl, tids) {
    const tree = plTree(pl.id);
    const cur = tids.length === 1 ? plFolderOfTrack(tree, tids[0]) : null;
    const to = await plPickFolder(pl, tids.length === 1 ? `Presunúť „${(T(tids[0]) || {}).title}“ do zložky` : `Presunúť ${tids.length} skladieb do zložky`, cur);
    if (to === null) return;
    const t2 = plTree(pl.id);
    tids.forEach(tid => { if (to) t2.of[tid] = to; else delete t2.of[tid]; });
    if (to) { FOLD_OPEN.add(to); saveFoldOpen(); }
    savePlTree(pl.id, t2); render();
    P.toast(to ? 'Presunuté do zložky „' + (t2.f.find(x => x.id === to) || {}).name + '“' : 'Presunuté mimo zložiek');
    return true;
  }
  async function plFolderMenu(pl, fid) {
    const tree = plTree(pl.id), f = tree.f.find(x => x.id === fid); if (!f) return;
    const r = await choose('📁 ' + f.name, [['play', '▶ Prehrať zložku'], ['add', '↪ Presunúť sem skladby…'], ['upload', '⇪ Nahrať sem hudbu'], ['sub', '＋ Nová podzložka'], ['rename', '✏️ Premenovať'], ['move', '↪ Presunúť do inej zložky'], ['delete', '🗑 Zmazať zložku']]);
    if (r === 'play') {
      const ds = new Set(plFolderDesc(tree, fid));
      const ids = plTreeOrder(pl, tree).map(pos => pl.tracks[pos]).filter(tid => ds.has(plFolderOfTrack(tree, tid)));
      if (ids.length) playList(ids, 0, pl.name + ' › ' + f.name); else P.toast('Zložka je prázdna', 'warning');
    } else if (r === 'add') {
      const outside = pl.tracks.filter(tid => plFolderOfTrack(tree, tid) !== fid && T(tid));
      if (!outside.length) { P.toast('Všetky skladby už sú v tejto zložke'); return; }
      const html = `<div class="small text-body-secondary mb-2">Označte skladby, ktoré sa majú presunúť do zložky „${esc(f.name)}“:</div><div class="bk-list mb-2" style="max-height:50vh">${outside.map(tid => { const t = T(tid), cf = plFolderOfTrack(tree, tid);
        return `<label class="d-flex gap-2 align-items-center small py-1"><input class="form-check-input mt-0" type="checkbox" value="${tid}"><span class="text-truncate">${esc(t.title)}${t.artist ? `<span class="text-body-secondary"> · ${esc(t.artist)}</span>` : ''}${cf ? `<span class="badge text-bg-light ms-1">📁 ${esc((tree.f.find(x => x.id === cf) || {}).name || '')}</span>` : ''}</span></label>`; }).join('')}</div>
        <button type="button" class="btn btn-primary w-100" data-choice="__ok">Presunúť označené</button>`;
      const done = dialog({ title: 'Presunúť do zložky', html });
      let chosen = [];
      const grab = (e) => { if (e.target.closest('[data-choice="__ok"]')) chosen = $$('#dlg-text input[type=checkbox]:checked').map(c => +c.value); };
      $('#dlg-text').addEventListener('click', grab, true);
      const res = await done;
      $('#dlg-text').removeEventListener('click', grab, true);
      if (res !== '__ok' || !chosen.length) return;
      const t2 = plTree(pl.id); chosen.forEach(tid => { t2.of[tid] = fid; }); FOLD_OPEN.add(fid); saveFoldOpen();
      savePlTree(pl.id, t2); render(); P.toast(`Presunuté: ${chosen.length}`);
    } else if (r === 'upload') location.hash = '#upload/pl:' + pl.id + ':' + fid;
    else if (r === 'sub') plNewFolder(pl, fid);
    else if (r === 'rename') {
      const name = await promptDlg('Premenovať zložku', f.name); if (!name) return;
      const t2 = plTree(pl.id); t2.f = t2.f.map(x => x.id === fid ? Object.assign({}, x, { name: name.slice(0, 80) }) : x); savePlTree(pl.id, t2); render();
    } else if (r === 'move') {
      const to = await plPickFolder(pl, `Presunúť zložku „${f.name}“ do…`, f.parent || '', new Set(plFolderDesc(tree, fid)));
      if (to === null) return;
      const t2 = plTree(pl.id); t2.f = t2.f.map(x => x.id === fid ? Object.assign({}, x, { parent: to }) : x); if (to) FOLD_OPEN.add(to); saveFoldOpen(); savePlTree(pl.id, t2); render();
    } else if (r === 'delete') {
      const parent = f.parent && tree.f.some(x => x.id === f.parent) ? f.parent : '';
      if (!await confirmDlg('Zmazať zložku?', `Zložka „${f.name}“ sa zmaže. Skladby v nej zostanú v playliste – presunú sa ${parent ? 'o úroveň vyššie' : 'mimo zložiek'}.`, 'Zmazať zložku')) return;
      const t2 = plTree(pl.id);
      t2.f = t2.f.filter(x => x.id !== fid).map(x => x.parent === fid ? Object.assign({}, x, { parent }) : x);
      Object.keys(t2.of).forEach(k => { if (t2.of[k] === fid) { if (parent) t2.of[k] = parent; else delete t2.of[k]; } });
      savePlTree(pl.id, t2); render();
    }
  }
  /** Zoznam skladieb playlistu so zložkami (strom). */
  function renderPlaylistTree(container, pl) {
    const tree = plTree(pl.id);
    const order = plTreeOrder(pl, tree);
    const playIds = order.map(pos => pl.tracks[pos]);
    const ctx = pl.name;
    const playAt = (pos) => {
      const k = order.indexOf(pos);
      const cur = current();
      if (cur && cur.id === pl.tracks[pos] && S.context === ctx) { toggle(); return; }
      playList(playIds, Math.max(0, k), ctx);
    };
    const section = (box, fid, depth) => {
      plFolderKids(tree, fid).forEach(f => {
        const open = !PLF_CLOSED.has(f.id);
        const ds = new Set(plFolderDesc(tree, f.id));
        const cnt = pl.tracks.filter(tid => T(tid) && ds.has(plFolderOfTrack(tree, tid))).length;
        const dur = pl.tracks.filter(tid => T(tid) && ds.has(plFolderOfTrack(tree, tid))).reduce((a, tid) => a + (T(tid).duration || 0), 0);
        const wrap = document.createElement('div');
        wrap.className = 'plf' + (open ? ' open' : '');
        wrap.dataset.plfId = f.id;
        wrap.style.setProperty('--d', depth);
        wrap.innerHTML = `<div class="plf-head"><button type="button" class="tree-toggle btn btn-icon btn-sm" data-plf-toggle="${esc(f.id)}" aria-label="Otvoriť / zatvoriť"><i class="bi bi-chevron-right"></i></button>
          <span class="plf-ico" data-plf-toggle="${esc(f.id)}"><i class="bi ${open ? 'bi-folder2-open' : 'bi-folder2'}"></i></span>
          <span class="plf-name" data-plf-toggle="${esc(f.id)}"><b>${esc(f.name)}</b><small class="text-body-secondary">${cnt} ${plural(cnt, 'skladba', 'skladby', 'skladieb')}${dur ? ' · ' + fmtLong(dur) : ''}</small></span>
          <button class="btn btn-icon btn-sm tree-play" data-plf-play="${esc(f.id)}" aria-label="Prehrať zložku" title="Prehrať zložku"><i class="bi bi-play-fill"></i></button>
          <button class="btn btn-icon btn-sm" data-plf-menu="${esc(f.id)}" aria-label="Možnosti zložky"><i class="bi bi-three-dots-vertical"></i></button></div><div class="plf-body"></div>`;
        box.appendChild(wrap);
        if (open) {
          const body = $('.plf-body', wrap);
          section(body, f.id, depth + 1);
          if (!cnt && !plFolderKids(tree, f.id).length) body.insertAdjacentHTML('beforeend', '<div class="plf-empty small text-body-secondary">Prázdna zložka – skladbu sem presuniete cez <i class="bi bi-three-dots-vertical"></i> pri skladbe alebo cez <i class="bi bi-three-dots-vertical"></i> pri zložke.</div>');
        }
      });
      const idx = pl.tracks.map((tid, pos) => [tid, pos]).filter(([tid]) => T(tid) && plFolderOfTrack(tree, tid) === fid).map(([, pos]) => pos);
      if (!idx.length) return;
      const lb = document.createElement('div');
      lb.className = 'plf-tracks'; lb.style.setProperty('--d', depth);
      box.appendChild(lb);
      trackList(lb, idx.map(pos => T(pl.tracks[pos])), {
        context: ctx, numbers: true, sortable: true, playlistId: pl.id, indexMap: idx,
        onPlay: (i) => playAt(idx[i]),
        onReorder: async (ids) => {
          const nt = pl.tracks.slice(); idx.forEach((pos, k) => { nt[pos] = ids[k]; });
          pl.tracks = nt; render();
          await P.api('playlist_set', { id: pl.id, track_ids: pl.tracks }).catch(e => P.toast(e.message, 'danger'));
        },
        onMove: async (i, dir) => {
          const j = i + dir; if (j < 0 || j >= idx.length) return;
          const a = idx[i], b = idx[j];
          [pl.tracks[a], pl.tracks[b]] = [pl.tracks[b], pl.tracks[a]];
          render();
          await P.api('playlist_set', { id: pl.id, track_ids: pl.tracks }).catch(e => P.toast(e.message, 'danger'));
        }
      });
    };
    container.innerHTML = '';
    container.classList.add('plf-root');
    section(container, '', 0);
    if (!container.children.length) container.innerHTML = '<div class="empty"><p>Playlist je prázdny. Skladby pridáte cez menu <i class="bi bi-three-dots-vertical"></i> pri skladbe.</p></div>';
    container.onclick = (e) => {
      const tg = e.target.closest('[data-plf-toggle]');
      if (tg) { const id = tg.dataset.plfToggle; if (PLF_CLOSED.has(id)) PLF_CLOSED.delete(id); else PLF_CLOSED.add(id); savePlfClosed(); render(); return; }
      const pb = e.target.closest('[data-plf-play]');
      if (pb) {
        const tr = plTree(pl.id), ds = new Set(plFolderDesc(tr, pb.dataset.plfPlay));
        const ids = playIds.filter(tid => ds.has(plFolderOfTrack(tr, tid)));
        if (ids.length) playList(ids, 0, ctx); else P.toast('Zložka je prázdna', 'warning');
        return;
      }
      const mb = e.target.closest('[data-plf-menu]');
      if (mb) plFolderMenu(pl, mb.dataset.plfMenu);
    };
    return playIds;
  }

  // ------------------------------------------------------------------ zložky playlistov (strom)
  /**
   * Zložky sú uložené v nastaveniach účtu: prefs.folders = [{ id, name, parent }], prefs.inFolder = { 'p:12': 'fxy', 's:<id>': 'fxy' }.
   * Playlisty aj inteligentné playlisty môžu byť v zložke, zložky v zložkách. Otvorené/zatvorené zložky si pamätá zariadenie.
   */
  const folders = () => Array.isArray(S.prefs.folders) ? S.prefs.folders.filter(f => f && f.id) : [];
  const folderOf = (key) => { const f = (S.prefs.inFolder || {})[key]; return f && folders().some(x => x.id === f) ? f : ''; };
  const FOLD_OPEN = (() => { try { return new Set(JSON.parse(localStorage.getItem('player.folders.open') || '[]')); } catch (e) { return new Set(); } })();
  const saveFoldOpen = () => { try { localStorage.setItem('player.folders.open', JSON.stringify([...FOLD_OPEN])); } catch (e) { /* ignore */ } };
  function folderPath(id) {
    const out = []; let f = folders().find(x => x.id === id); const seen = new Set();
    while (f && !seen.has(f.id)) { seen.add(f.id); out.unshift(f); f = folders().find(x => x.id === f.parent); }
    return out;
  }
  /** Obsah zložky ('' = koreň): podzložky, inteligentné playlisty, playlisty. */
  function folderChildren(id) {
    const fs = folders().filter(f => (f.parent && folders().some(x => x.id === f.parent) ? f.parent : '') === id).sort((a, b) => a.name.localeCompare(b.name, 'sk'));
    const sm = smartLists().filter(sp => folderOf('s:' + sp.id) === id);
    const pls = orderedPlaylists().filter(pl => folderOf('p:' + pl.id) === id);
    return { fs, sm, pls };
  }
  function folderDescendants(id) {
    const out = [id];
    for (let i = 0; i < out.length; i++) folders().filter(f => f.parent === out[i]).forEach(f => out.push(f.id));
    return out;
  }
  function folderTracks(id) {
    const ids = new Set(folderDescendants(id)), seen = new Set(), list = [];
    const add = (arr) => arr.forEach(t => { if (t && !seen.has(t.id)) { seen.add(t.id); list.push(t); } });
    const walk = (fid) => {
      const c = folderChildren(fid);
      c.fs.forEach(f => walk(f.id));
      c.sm.forEach(sp => add(smartTracks(sp)));
      c.pls.forEach(pl => add(pl.tracks.map(T)));
    };
    if (ids.size) walk(id);
    return list;
  }
  /** Automatické udržiavanie offline: playlist (p:ID), zložka (obsahuje taký playlist), obľúbené, nedávno hrané. */
  function offAutoOn(key) {
    const o = S.prefs.offAuto || {};
    if (key === 'fav') return !!o.fav;
    if (key === 'recent') return (+o.recent || 0) > 0;
    const pls = (o.pls || []).map(Number);
    if (key.startsWith('p:')) return pls.includes(+key.slice(2));
    if (key.startsWith('f:')) { const ds = new Set(folderDescendants(key.slice(2))); return S.playlists.some(pl => pls.includes(pl.id) && ds.has(folderOf('p:' + pl.id))); }
    return false;
  }
  function offAutoIco(key) {
    if (!offAutoOn(key)) return '';
    const t = key.startsWith('f:') ? 'Obsahuje playlist, ktorý sa automaticky udržiava offline' : key === 'recent' ? `Posledných ${(S.prefs.offAuto || {}).recent} skladieb sa automaticky udržiava offline` : 'Automaticky udržiavané offline';
    return ` <i class="bi bi-cloud-check-fill off-auto-ico${key.startsWith('f:') ? ' part' : ''}" title="${esc(t)}" aria-label="${esc(t)}"></i>`;
  }
  /** Ikonky pri Obľúbených a Nedávno hraných v menu. */
  function updOffAutoNav() {
    [['favorites', 'fav'], ['recent', 'recent']].forEach(([nav, key]) => $$(`a.nav-link[data-nav="${nav}"]`).forEach(a => {
      let i = a.querySelector('.off-auto-ico');
      const h = offAutoIco(key);
      if (!h) { if (i) i.remove(); return; }
      if (!i) { a.insertAdjacentHTML('beforeend', h); } else i.outerHTML = h;
    }));
  }
  function folderCount(id) {
    const ds = new Set(folderDescendants(id));
    return S.playlists.filter(pl => ds.has(folderOf('p:' + pl.id))).length + smartLists().filter(sp => ds.has(folderOf('s:' + sp.id))).length;
  }
  /** Strom ako HTML. mode 'side' = bočný panel, 'page' = stránka Playlisty / zložka. */
  function treeHtml(rootId, mode, depth = 0) {
    const c = folderChildren(rootId);
    const pad = mode === 'side' ? `style="padding-left:${0.75 + depth * 0.9}rem"` : `style="--d:${depth}"`;
    const cover = (list) => { const t = list.find(x => x && x.cover) || list[0]; return t ? coverUrl(t) : DEFAULT_COVER; };
    let h = '';
    c.fs.forEach(f => {
      const open = FOLD_OPEN.has(f.id), n = folderCount(f.id);
      if (mode === 'side') {
        h += `<div class="tree-folder${open ? ' open' : ''}" data-tree-item="f:${esc(f.id)}"><a class="nav-link text-truncate tree-row" data-folder-link="${esc(f.id)}" href="#folder/${esc(f.id)}" ${pad}>
          <span class="tree-toggle" data-folder-toggle="${esc(f.id)}" role="button" aria-label="Otvoriť / zatvoriť"><i class="bi bi-chevron-right"></i></span><i class="bi ${open ? 'bi-folder2-open' : 'bi-folder2'}"></i> ${esc(f.name)}${offAutoIco('f:' + f.id)}<span class="tree-n">${n}</span></a>
          <div class="tree-children">${open ? treeHtml(f.id, mode, depth + 1) : ''}</div></div>`;
      } else {
        h += `<div class="tree-folder${open ? ' open' : ''}" data-tree-item="f:${esc(f.id)}"><div class="tree-row tree-row-folder" ${pad}>
          <button type="button" class="tree-toggle btn btn-icon btn-sm" data-folder-toggle="${esc(f.id)}" aria-label="Otvoriť / zatvoriť"><i class="bi bi-chevron-right"></i></button>
          <span class="tree-ico"><i class="bi ${open ? 'bi-folder2-open' : 'bi-folder2'}"></i></span>
          <a class="tree-name" href="#folder/${esc(f.id)}"><b>${esc(f.name)}${itemNote('f:' + f.id) ? ' <i class="bi bi-journal-text tree-has-note" title="Má poznámku"></i>' : ''}${offAutoIco('f:' + f.id)}</b><small class="text-body-secondary">${n} ${plural(n, 'playlist', 'playlisty', 'playlistov')}</small></a>
          <button class="btn btn-icon btn-sm tree-play" data-play-group="folder:${esc(f.id)}" aria-label="Prehrať zložku" title="Prehrať všetko v zložke"><i class="bi bi-play-fill"></i></button>
          <button class="btn btn-icon btn-sm" data-tree-menu="f:${esc(f.id)}" aria-label="Možnosti"><i class="bi bi-three-dots-vertical"></i></button></div>
          <div class="tree-children">${open ? treeHtml(f.id, mode, depth + 1) : ''}</div></div>`;
      }
    });
    const leaf = (key, href, icon, name, sub, img, play, linkAttr) => mode === 'side'
      ? `<a class="nav-link text-truncate tree-row" ${linkAttr} data-tree-item="${key}" href="${href}" ${pad}><span class="tree-toggle"></span><i class="bi ${icon}"></i> ${esc(name)}${offAutoIco(key)}<span class="pl-drag" data-drag title="Potiahnutím zmeníte poradie"><i class="bi bi-grip-vertical"></i></span></a>`
      : `<div class="tree-row tree-row-leaf" data-tree-item="${key}" ${pad}><span class="tree-drag pl-drag" data-drag title="Potiahnutím zmeníte poradie"><i class="bi bi-grip-vertical"></i></span>
          <img class="tree-cover" loading="lazy" src="${esc(img)}" alt=""><a class="tree-name" href="${href}"><b>${icon === 'bi-magic' ? '<i class="bi bi-magic text-primary"></i> ' : ''}${esc(name)}${itemNote(key) ? ' <i class="bi bi-journal-text tree-has-note" title="Má poznámku"></i>' : ''}${offAutoIco(key)}</b><small class="text-body-secondary">${sub}</small></a>
          <button class="btn btn-icon btn-sm tree-play" data-play-group="${play}" aria-label="Prehrať"><i class="bi bi-play-fill"></i></button>
          <button class="btn btn-icon btn-sm" data-tree-menu="${key}" aria-label="Možnosti"><i class="bi bi-three-dots-vertical"></i></button></div>`;
    c.sm.forEach(sp => { const l = mode === 'side' ? [] : smartTracks(sp); h += leaf('s:' + esc(sp.id), '#smart/' + esc(sp.id), 'bi-magic', sp.name, mode === 'side' ? '' : `Inteligentný · ${l.length} ${plural(l.length, 'skladba', 'skladby', 'skladieb')}`, mode === 'side' ? '' : cover(l), 'smart:' + esc(sp.id), `data-smart-link="${esc(sp.id)}"`); });
    c.pls.forEach(pl => { const l = mode === 'side' ? [] : pl.tracks.map(T).filter(Boolean); h += leaf('p:' + pl.id, '#playlist/' + pl.id, 'bi-music-note-list', pl.name, mode === 'side' ? '' : `${pl.tracks.length} ${plural(pl.tracks.length, 'skladba', 'skladby', 'skladieb')}`, mode === 'side' ? '' : cover(l), 'playlist:' + pl.id, `data-pl-link="${pl.id}"`); });
    if (!h && mode === 'page' && depth > 0) h = `<div class="tree-empty small text-body-secondary" ${pad}>Prázdna zložka</div>`;
    return h;
  }
  /** Poradie po potiahnutí v rámci jednej úrovne stromu – zmení len poradie presúvaných položiek, ostatné zostanú. */
  function saveTreeOrder(els) {
    const keys = els.map(e => e.dataset.treeItem);
    const pIds = keys.filter(k => k.startsWith('p:')).map(k => +k.slice(2));
    const sIds = keys.filter(k => k.startsWith('s:')).map(k => k.slice(2));
    if (pIds.length) {
      const all = orderedPlaylists().map(x => x.id), set = new Set(pIds); let i = 0;
      S.prefs.plOrder = all.map(id => set.has(id) ? pIds[i++] : id);
    }
    if (sIds.length) {
      const all = smartLists(), set = new Set(sIds); let i = 0;
      S.prefs.smart = all.map(sp => set.has(sp.id) ? all.find(x => x.id === sIds[i++]) : sp);
    }
    savePrefs();
  }
  function bindTree(box) {
    $$('.tree-children, ' + (box.id === 'side-playlists' ? '#side-playlists' : '.tree-root'), box.parentElement || box).forEach(c => {
      if (c.querySelector(':scope > [data-tree-item]:not(.tree-folder)')) sortable(c, { item: ':scope > [data-tree-item]:not(.tree-folder)', handle: '[data-drag]', onDrop: (els) => { saveTreeOrder(els); if (box.id === 'side-playlists') { if (['playlists', 'folder'].includes(route.name)) render(); } else renderSidePlaylists(); } });
    });
  }
  async function pickFolder(title, exclude = new Set(), current = '') {
    const opts = [['__root', (current === '' ? '✓ ' : '') + '— Bez zložky (hlavná úroveň) —']];
    const walk = (pid, d) => folderChildren(pid).fs.forEach(f => { if (exclude.has(f.id)) return; opts.push([f.id, (current === f.id ? '✓ ' : '') + ' '.repeat(d) + '📁 ' + f.name]); walk(f.id, d + 1); });
    walk('', 0);
    opts.push(['__new', '＋ Nová zložka…']);
    const r = await choose(title, opts);
    if (!r) return null;
    if (r === '__root') return '';
    if (r === '__new') { const id = await newFolder(''); return id || null; }
    return r;
  }
  async function newFolder(parent) {
    const name = await promptDlg('Nová zložka', '', 'Vytvoriť');
    if (!name) return '';
    const id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const fs = folders(); fs.push({ id, name: name.slice(0, 80), parent: parent || '' });
    S.prefs.folders = fs; FOLD_OPEN.add(id); if (parent) FOLD_OPEN.add(parent); saveFoldOpen(); savePrefs();
    renderSidePlaylists(); if (['playlists', 'folder'].includes(route.name)) render();
    P.toast('Zložka vytvorená');
    return id;
  }
  function setItemFolder(key, fid) {
    const m = Object.assign({}, S.prefs.inFolder || {});
    if (fid) m[key] = fid; else delete m[key];
    // upratať odkazy na zmazané playlisty
    Object.keys(m).forEach(k => { if ((k.startsWith('p:') && !S.playlists.some(p => 'p:' + p.id === k)) || (k.startsWith('s:') && !smartLists().some(x => 's:' + x.id === k))) delete m[k]; });
    S.prefs.inFolder = m; if (fid) { FOLD_OPEN.add(fid); folderPath(fid).forEach(f => FOLD_OPEN.add(f.id)); saveFoldOpen(); }
    savePrefs(); renderSidePlaylists(); if (['playlists', 'folder'].includes(route.name)) render();
  }

  /* ---------- režim výberu (aj na mobile): označiť viac položiek a presunúť do zložky ---------- */
  const SEL = { on: false, kind: '', at: '', keys: new Set() };
  const selRouteKey = () => route.name + '/' + (route.arg || '');
  const selRowKey = (el) => {
    const tr = el.closest('.track-row'); if (tr) return 't:' + tr.dataset.id;
    const lf = el.closest('.tree-page .tree-row-leaf[data-tree-item]'); if (lf) return lf.dataset.treeItem;
    const fr = el.closest('.tree-page .tree-row-folder'); if (fr) return fr.parentElement.dataset.treeItem;
    return null;
  };
  const selRows = () => $$('#view .track-row, #view .tree-page .tree-row-leaf[data-tree-item], #view .tree-page .tree-row-folder');
  function selBar() {
    let b = $('#sel-bar');
    if (!b) {
      document.body.insertAdjacentHTML('beforeend', `<div id="sel-bar" class="sel-bar d-none" role="toolbar" aria-label="Výber">
        <button type="button" class="btn btn-icon" data-sel="x" aria-label="Zrušiť výber"><i class="bi bi-x-lg"></i></button>
        <span class="sel-n"></span>
        <button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-sel="all">Všetko</button>
        <button type="button" class="btn btn-sm btn-primary btn-pill" data-sel="move"><i class="bi bi-folder-symlink"></i> Do zložky</button></div>`);
      b = $('#sel-bar');
      b.addEventListener('click', (e) => {
        const a = e.target.closest('[data-sel]'); if (!a) return;
        if (a.dataset.sel === 'x') selExit();
        else if (a.dataset.sel === 'all') { const ks = selRows().map(selRowKey).filter(Boolean); const all = ks.every(k => SEL.keys.has(k)); ks.forEach(k => all ? SEL.keys.delete(k) : SEL.keys.add(k)); selApply(); }
        else if (a.dataset.sel === 'move') selMove();
      });
    }
    return b;
  }
  function selStart(firstKey) {
    SEL.on = true; SEL.kind = route.name === 'playlist' ? 'tracks' : 'items'; SEL.at = selRouteKey(); SEL.keys = new Set();
    if (firstKey) SEL.keys.add(firstKey);
    selApply();
  }
  function selExit() {
    SEL.on = false; SEL.keys = new Set();
    $('#view').classList.remove('sel-mode'); $$('#view .selected').forEach(r => r.classList.remove('selected'));
    const b = $('#sel-bar'); if (b) b.classList.add('d-none');
    document.body.classList.remove('sel-open');
  }
  function selApply() {
    if (!SEL.on) return;
    if (SEL.at !== selRouteKey() || $('#search').value.trim()) { selExit(); return; }
    $('#view').classList.add('sel-mode'); document.body.classList.add('sel-open');
    selRows().forEach(r => r.classList.toggle('selected', SEL.keys.has(selRowKey(r))));
    const b = selBar(), n = SEL.keys.size;
    b.classList.remove('d-none');
    $('.sel-n', b).textContent = n ? `Vybrané: ${n}` : (SEL.kind === 'tracks' ? 'Ťuknite na skladby' : 'Ťuknite na playlisty');
    $('[data-sel="move"]', b).disabled = !n;
  }
  async function selMove() {
    const keys = [...SEL.keys]; if (!keys.length) return;
    if (SEL.kind === 'tracks') {
      const pl = S.playlists.find(p => p.id === +route.arg); if (!pl) return;
      const ids = keys.map(k => +k.slice(2)).filter(id => pl.tracks.includes(id));
      if (ids.length && await plMoveTracks(pl, ids)) selExit();
      return;
    }
    const fKeys = keys.filter(k => k.startsWith('f:')), items = keys.filter(k => !k.startsWith('f:'));
    const excl = new Set(); fKeys.forEach(k => folderDescendants(k.slice(2)).forEach(id => excl.add(id)));
    const to = await pickFolder(keys.length === 1 ? 'Presunúť do zložky' : `Presunúť ${keys.length} ${plural(keys.length, 'položku', 'položky', 'položiek')} do zložky`, excl);
    if (to === null) return;
    if (fKeys.length) {
      const ids = new Set(fKeys.map(k => k.slice(2)));
      S.prefs.folders = folders().map(x => ids.has(x.id) && x.id !== to ? Object.assign({}, x, { parent: to }) : x);
    }
    const m = Object.assign({}, S.prefs.inFolder || {});
    items.forEach(k => { if (to) m[k] = to; else delete m[k]; });
    S.prefs.inFolder = m;
    if (to) { FOLD_OPEN.add(to); folderPath(to).forEach(f => FOLD_OPEN.add(f.id)); saveFoldOpen(); }
    savePrefs(); selExit(); renderSidePlaylists(); render();
    P.toast(to ? `Presunuté do zložky „${(folders().find(f => f.id === to) || {}).name}“` : 'Presunuté na hlavnú úroveň');
  }
  (function selBind() {
    const view = $('#view');
    let lp = null, swallow = false;
    view.addEventListener('click', (e) => {
      if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); return; }
      if (!SEL.on) return;
      if (e.target.closest('.tree-toggle, [data-plf-toggle], .view-header, .crumbs')) return;
      const k = selRowKey(e.target); if (!k) return;
      if (SEL.kind === 'tracks' ? !k.startsWith('t:') : k.startsWith('t:')) return;
      e.preventDefault(); e.stopPropagation();
      SEL.keys.has(k) ? SEL.keys.delete(k) : SEL.keys.add(k);
      selApply();
    }, true);
    // dlhé podržanie prsta na riadku zapne výber
    const cancel = () => { if (lp) { clearTimeout(lp.t); lp = null; } };
    view.addEventListener('pointerdown', (e) => {
      if (SEL.on || e.pointerType === 'mouse' || !['playlist', 'playlists', 'folder'].includes(route.name)) return;
      if (e.target.closest('[data-drag], button, .tree-toggle, [data-plf-toggle]')) return;
      const k = selRowKey(e.target); if (!k || (route.name === 'playlist') !== k.startsWith('t:')) return;
      lp = { x: e.clientX, y: e.clientY, t: setTimeout(() => { lp = null; swallow = true; setTimeout(() => { swallow = false; }, 900); if (navigator.vibrate) try { navigator.vibrate(15); } catch (er) { /* */ } selStart(k); }, 550) };
    });
    view.addEventListener('pointermove', (e) => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) cancel(); });
    ['pointerup', 'pointercancel', 'scroll'].forEach(ev => view.addEventListener(ev, cancel));
    window.addEventListener('scroll', cancel, { passive: true });
    view.addEventListener('contextmenu', (e) => { if (SEL.on && selRowKey(e.target)) e.preventDefault(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && SEL.on && !document.querySelector('.modal.show')) selExit(); });
  })();
  async function moveItem(key) {
    if (key.startsWith('f:')) {
      const id = key.slice(2), f = folders().find(x => x.id === id); if (!f) return;
      const to = await pickFolder(`Presunúť zložku „${f.name}“ do…`, new Set(folderDescendants(id)), f.parent || '');
      if (to === null) return;
      S.prefs.folders = folders().map(x => x.id === id ? Object.assign({}, x, { parent: to }) : x);
      if (to) { FOLD_OPEN.add(to); saveFoldOpen(); }
      savePrefs(); renderSidePlaylists(); render(); P.toast('Zložka presunutá');
      return;
    }
    const to = await pickFolder('Presunúť do zložky', new Set(), folderOf(key));
    if (to === null) return;
    setItemFolder(key, to);
    P.toast(to ? 'Presunuté do zložky „' + (folders().find(x => x.id === to) || {}).name + '“' : 'Presunuté na hlavnú úroveň');
  }
  async function renameFolder(id) {
    const f = folders().find(x => x.id === id); if (!f) return;
    const name = await promptDlg('Premenovať zložku', f.name);
    if (!name) return;
    S.prefs.folders = folders().map(x => x.id === id ? Object.assign({}, x, { name: name.slice(0, 80) }) : x);
    savePrefs(); renderSidePlaylists(); render();
  }
  async function deleteFolder(id) {
    const f = folders().find(x => x.id === id); if (!f) return;
    const parent = f.parent && folders().some(x => x.id === f.parent) ? f.parent : '';
    if (!await confirmDlg('Zmazať zložku?', `Zložka „${f.name}“ sa zmaže. Playlisty a podzložky v nej sa NEZMAŽÚ – presunú sa ${parent ? 'o úroveň vyššie' : 'na hlavnú úroveň'}.`, 'Zmazať zložku')) return;
    if (S.itemNotes.has('f:' + id)) { S.itemNotes.delete('f:' + id); P.api('item_note_save', { kind: 'f', ref: id, content: '' }).catch(() => {}); }
    S.prefs.folders = folders().filter(x => x.id !== id).map(x => x.parent === id ? Object.assign({}, x, { parent }) : x);
    const m = Object.assign({}, S.prefs.inFolder || {});
    Object.keys(m).forEach(k => { if (m[k] === id) { if (parent) m[k] = parent; else delete m[k]; } });
    S.prefs.inFolder = m; savePrefs(); renderSidePlaylists();
    if (route.name === 'folder' && route.arg === id) location.hash = parent ? '#folder/' + parent : '#playlists'; else render();
  }
  async function treeMenu(key) {
    const kind = key[0], id = key.slice(2);
    if (kind === 'f') {
      const r = await choose((folders().find(x => x.id === id) || {}).name || 'Zložka', [['open', '📂 Otvoriť'], ['play', '▶ Prehrať všetko'], ['zip', '⬇ Stiahnuť ako ZIP (so zložkami)'], ['sub', '＋ Nová podzložka'], ['new-pl', '＋ Nový playlist v zložke'], ['upload', '⇪ Nahrať sem hudbu'], ['note', itemNote(key) ? '📝 Upraviť poznámku' : '📝 Pridať poznámku'], ['rename', '✏️ Premenovať'], ['move', '↪ Presunúť do inej zložky'], ['delete', '🗑 Zmazať zložku']]);
      if (r === 'note') { openItemNote(key); return; }
      if (r === 'zip') { zipTree(key); return; }
      if (r === 'open') location.hash = '#folder/' + id;
      else if (r === 'play') { const l = folderTracks(id); if (l.length) playList(l.map(t => t.id), 0, (folders().find(x => x.id === id) || {}).name); else P.toast('Zložka je prázdna', 'warning'); }
      else if (r === 'sub') newFolder(id);
      else if (r === 'new-pl') newPlaylist(id);
      else if (r === 'upload') location.hash = '#upload/grp:' + id;
      else if (r === 'rename') renameFolder(id);
      else if (r === 'move') moveItem(key);
      else if (r === 'delete') deleteFolder(id);
      return;
    }
    const name = kind === 'p' ? (S.playlists.find(x => x.id === +id) || {}).name : (smartLists().find(x => x.id === id) || {}).name;
    const r = await choose(name || 'Playlist', [['open', '📂 Otvoriť'], ['zip', '⬇ Stiahnuť ako ZIP'], ['note', itemNote(key) ? '📝 Upraviť poznámku' : '📝 Pridať poznámku'], ['move', '↪ Presunúť do zložky'], ...(folderOf(key) ? [['root', '⤴ Vybrať zo zložky']] : [])]);
    if (r === 'note') openItemNote(key);
    else if (r === 'zip') zipTree(key);
    else if (r === 'open') location.hash = kind === 'p' ? '#playlist/' + id : '#smart/' + id;
    else if (r === 'move') moveItem(key);
    else if (r === 'root') { setItemFolder(key, ''); P.toast('Presunuté na hlavnú úroveň'); }
  }
  document.addEventListener('click', (e) => {
    const tg = e.target.closest('[data-folder-toggle]');
    if (tg && tg.dataset.folderToggle) {
      e.preventDefault(); e.stopPropagation();
      const id = tg.dataset.folderToggle;
      if (FOLD_OPEN.has(id)) FOLD_OPEN.delete(id); else FOLD_OPEN.add(id);
      saveFoldOpen(); renderSidePlaylists(); if (['playlists', 'folder'].includes(route.name)) render();
      return;
    }
    // klik na názov zložky v menu: otvorí ju a zároveň rozbalí (opätovný klik na otvorenú zložku ju zbalí)
    const fl = e.target.closest('#side-playlists [data-folder-link]');
    if (fl && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !(SEL && SEL.on)) {
      e.preventDefault(); e.stopPropagation();
      const id = fl.dataset.folderLink, here = route.name === 'folder' && route.arg === id;
      if (here && FOLD_OPEN.has(id)) FOLD_OPEN.delete(id); else FOLD_OPEN.add(id);
      saveFoldOpen(); renderSidePlaylists();
      if (!here) location.hash = '#folder/' + encodeURIComponent(id); else if (['playlists', 'folder'].includes(route.name)) render();
      return;
    }
    const tm = e.target.closest('[data-tree-menu]');
    if (tm) { e.preventDefault(); e.stopPropagation(); treeMenu(tm.dataset.treeMenu); }
  }, true);

  /** Playlisty v poradí, ktoré si používateľ nastavil potiahnutím. */
  function orderedPlaylists() {
    const pos = new Map((S.prefs.plOrder || []).map((id, i) => [id, i]));
    return S.playlists.slice().sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e6 + a.id) - (pos.has(b.id) ? pos.get(b.id) : 1e6 + b.id));
  }
  const savePlOrder = (els, attr) => { S.prefs.plOrder = els.map(n => +n.dataset[attr]); savePrefs(); };

  /** Druhý riadok skladby – len údaje, ktoré nie sú v Nastaveniach skryté. */
  function trackSub(t) {
    const f = S.prefs.fields || {}, on = (k) => f[k] !== 'hide';
    return [on('artist') ? `<span class="tf tf-artist">${esc(t.artist || 'Neznámy interpret')}</span>` : '',
      on('album') && t.album ? `<span class="tf tf-album d-md-none">${esc(t.album)}</span>` : '',
      on('genre') && t.genre ? `<span class="tf tf-genre">${esc(t.genre)}</span>` : '',
      on('year') && t.year ? `<span class="tf tf-year">${t.year}</span>` : '',
      on('track') && t.track_no ? `<span class="tf tf-track">č. ${t.track_no}</span>` : '',
      on('rating') && t.rating ? `<span class="tf tf-rating">${starsHtml(t.rating)}</span>` : '',
      on('bpm') && t.bpm ? `<span class="tf tf-bpm">${Math.round(t.bpm)} BPM${t.key ? ' · ' + esc(t.key) : ''}</span>` : '',
      t.book && t.pos ? `<span class="tf tf-pos" title="Uložená pozícia"><i class="bi bi-bookmark-fill"></i> ${fmtTime(t.pos)}</span>` : ''].join('');
  }
  function trackRowHtml(t, i, opts) {
    const cur = current();
    const unsupported = !canPlay(t);
    return `<div class="track-row${cur && cur.id === t.id ? ' playing' : ''}${OFF.has(t.id) ? ' off-saved' : ''}" data-id="${t.id}" data-i="${i}" role="button" tabindex="0">
      ${opts.sortable ? '<span class="tr-drag" data-drag title="Potiahnutím zmeníte poradie" aria-hidden="true"><i class="bi bi-grip-vertical"></i></span>' : ''}
      <div class="tr-num">${opts.numbers ? (opts.numbers === 'track' ? (t.track_no || '–') : i + 1) : ''}<i class="bi bi-play-fill"></i><span class="eq-anim"><span></span><span></span><span></span></span></div>
      <img class="tr-cover" loading="lazy" src="${esc(coverUrl(t))}" alt="">
      <div class="tr-main"><div class="tr-title text-truncate">${esc(t.title)}${t.trim ? ' <i class="bi bi-scissors tr-trim" title="Orezaná – prehráva sa ' + fmtTime(t.trim.s) + ' – ' + fmtTime(t.trim.e || t.duration) + '"></i>' : ''}${unsupported ? ' <span class="badge text-bg-warning" title="Prehliadač tento formát možno neprehrá">' + esc(t.format) + '</span>' : ''}</div>
        <div class="tr-sub">${trackSub(t)}</div></div>
      <div class="tr-album d-none d-md-block"><span class="tf tf-album">${esc(t.album)}</span></div>
      ${OFF.has(t.id) ? '<i class="bi bi-cloud-check-fill tr-off" title="Uložené offline"></i>' : ''}
      ${t.note ? `<button class="btn btn-icon note-btn" data-note-open title="Zobraziť poznámku"><i class="bi bi-journal-text"></i></button>` : ''}
      ${t.foreign ? `<span class="track-owner" title="Skladba používateľa ${esc(t.owner || '')}"><i class="bi bi-person"></i> ${esc(t.owner || '')}</span>` : t.id > 0 ? `<button class="btn btn-icon fav-btn${t.fav ? ' on' : ''}" data-fav aria-label="Obľúbené">${favIcon(t)}</button>` : '<span class="tr-local" title="Zo zariadenia"><i class="bi bi-hdd"></i></span>'}
      <div class="tr-dur">${t.duration ? fmtTime(t.trim ? (t.trim.e || t.duration) - t.trim.s : t.duration) : ''}</div>
      ${opts.reorder ? `<div class="tr-move d-flex flex-column"><button class="btn btn-icon btn-xs" data-move="-1" aria-label="Posunúť hore"><i class="bi bi-chevron-up"></i></button><button class="btn btn-icon btn-xs" data-move="1" aria-label="Posunúť dole"><i class="bi bi-chevron-down"></i></button></div>` : ''}
      <button class="btn btn-icon" data-ctx aria-label="Možnosti"><i class="bi bi-three-dots-vertical"></i></button>
    </div>`;
  }

  /** Vykreslí zoznam skladieb s postupným načítavaním (pri tisíckach skladieb). */
  const ROWCLICK = { id: 0, t: 0 };
  function trackList(container, list, opts = {}) {
    const PAGE = 200;
    listState = { list, opts, shown: 0, container };
    container.innerHTML = list.length ? '<div class="track-list"></div><div class="list-sentinel"></div>' : (opts.empty || '<div class="empty">Žiadne skladby.</div>');
    if (!list.length) return;
    const box = $('.track-list', container);
    const more = () => {
      const st = listState; if (!st || st.container !== container) return;
      const slice = st.list.slice(st.shown, st.shown + PAGE);
      box.insertAdjacentHTML('beforeend', slice.map((t, k) => trackRowHtml(t, st.shown + k, opts)).join(''));
      st.shown += slice.length;
    };
    more();
    const io = new IntersectionObserver((ents) => { if (ents[0].isIntersecting && listState.shown < listState.list.length) more(); }, { rootMargin: '600px' });
    io.observe($('.list-sentinel', container));
    if (opts.sortable && opts.onReorder) {
      box.classList.add('is-sortable');
      sortable(box, { item: '.track-row', handle: '[data-drag]', onDrop: (els) => {
        const st = listState;
        const ids = els.map(r => +r.dataset.id).concat(list.slice(st && st.container === container ? st.shown : els.length).map(t => t.id));
        opts.onReorder(ids);
      } });
    }
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-drag]')) return;
      const row = e.target.closest('.track-row'); if (!row) return;
      const id = +row.dataset.id, i = +row.dataset.i;
      if (e.target.closest('[data-ctx]')) { e.stopPropagation(); openCtx(e.target.closest('[data-ctx]'), id, { playlistId: opts.playlistId, index: opts.indexMap ? opts.indexMap[i] : i }); return; }
      if (e.target.closest('[data-fav]')) { toggleFav(T(id)); return; }
      if (e.target.closest('[data-note-open]')) { openNoteView(T(id)); return; }
      const mv = e.target.closest('[data-move]');
      if (mv) { opts.onMove && opts.onMove(i, +mv.dataset.move); return; }
      // dvojklik = jeden klik: druhý klik do 0,6 s na skladbu, ktorú prvý klik práve spustil, ju nesmie hneď zastaviť
      if (ROWCLICK.id === id && Date.now() - ROWCLICK.t < 600 && current() && current().id === id) return;
      ROWCLICK.id = id; ROWCLICK.t = Date.now();
      if (opts.onPlay) { opts.onPlay(i); return; }
      const cur = current();
      if (cur && cur.id === id && S.context === opts.context) { toggle(); return; }
      playList(list.map(t => t.id), i, opts.context || '');
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('track-row')) e.target.click(); });
  }

  function headerHtml({ title, sub = '', cover = null, actions = '', kicker = '', off = '' }) {
    return `<div class="view-header${cover ? ' with-cover' : ''}">
      ${cover ? `<img class="vh-cover" src="${esc(cover)}" alt="">` : ''}
      <div class="vh-text">${kicker ? `<div class="vh-kicker">${esc(kicker)}</div>` : ''}<h1 class="vh-title">${esc(title)}</h1>${off && offAutoOn(off) ? `<div class="vh-off"><i class="bi bi-cloud-check-fill"></i> Automaticky udržiavané offline</div>` : ''}${sub ? `<div class="vh-sub">${sub}</div>` : ''}
      <div class="vh-actions">${actions}</div></div></div>`;
  }
  const playBtns = (extra = '') => `<button class="btn btn-primary btn-pill" data-action="play-all"><i class="bi bi-play-fill"></i> Prehrať</button>
    <button class="btn btn-outline-secondary btn-pill offline-btn" data-action="offline-list" title="Uložiť do zariadenia na počúvanie bez internetu"><i class="bi bi-cloud-arrow-down"></i> Offline</button>
    <button class="btn btn-outline-secondary btn-pill" data-action="shuffle-all"><i class="bi bi-shuffle"></i> Náhodne</button>${extra}
    <button class="btn btn-outline-secondary btn-pill btn-icon-pill" data-action="bulk-edit" title="Hromadne upraviť údaje a obal skladieb v zozname" aria-label="Hromadná úprava"><i class="bi bi-pencil-square"></i></button>
    <button class="btn btn-outline-secondary btn-pill btn-icon-pill" data-action="zip-list" title="Stiahnuť skladby v zozname ako ZIP (s playlistom .m3u8)" aria-label="Stiahnuť ZIP"><i class="bi bi-file-zip"></i></button>`;
  const summary = (list) => `${list.length} ${plural(list.length, 'skladba', 'skladby', 'skladieb')} · ${fmtLong(list.reduce((a, t) => a + (t.duration || 0), 0))}`;

  function gridHtml(items) {
    return `<div class="card-grid">${items.map(it => `<a class="media-card" href="${esc(it.href)}"${it.drag ? ` data-drag-id="${it.drag}"` : ''}>
      <div class="mc-img${it.round ? ' round' : ''}"><img loading="lazy" src="${esc(it.img)}" alt="" draggable="false">${it.drag ? '<span class="mc-drag" data-drag title="Potiahnutím zmeníte poradie"><i class="bi bi-grip-vertical"></i></span>' : ''}<button class="mc-play" data-play-group="${esc(it.play)}" aria-label="Prehrať"><i class="bi bi-play-fill"></i></button></div>
      <div class="mc-title text-truncate">${esc(it.title)}</div><div class="mc-sub text-truncate">${esc(it.sub)}</div></a>`).join('')}</div>`;
  }

  // ------------------------------------------------------------------ router a pohľady
  const route = { name: '', arg: '' };
  let currentList = [];
  let lastList = (() => { try { return JSON.parse(sessionStorage.getItem('player.lastList')) || { ids: [], title: '' }; } catch (e) { return { ids: [], title: '' }; } })(), prevRouteName = '', LAST_HASH = location.hash;
  const visibleTrackIds = () => currentList.map(t => t.id);
  let viewTitle = '';
  const currentViewTitle = () => viewTitle;

  /** Pohľady so zoznamom skladieb – nad nimi je analyzátor, VU meter a poznámky k hranej skladbe. */
  // výška pripnutej vizualizácie – poznámky sa na užšej obrazovke prilepia hneď pod ňu
  if (window.ResizeObserver) new ResizeObserver(() => { document.documentElement.style.setProperty('--pl-dock-h', ($('#now-dock').offsetHeight || 0) + 'px'); }).observe($('#now-dock'));
  const DOCK_ROUTES = ['library', 'artist', 'album', 'genre', 'favorites', 'recent', 'playlist', 'smart', 'queue', 'notes', 'offline'];

  function parseHash() {
    const h = decodeURIComponent(location.hash.replace(/^#/, ''));
    const [name, ...rest] = h.split('/');
    route.name = name || 'library'; route.arg = rest.join('/');
  }

  function setActiveNav() {
    const map = { artist: 'artists', album: 'albums', genre: 'genres', playlist: 'playlists', smart: 'playlists', folder: 'playlists' };
    const n = map[route.name] || route.name;
    $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === n));
    $$('#side-playlists [data-pl-link]').forEach(a => a.classList.toggle('active', route.name === 'playlist' && a.dataset.plLink === route.arg));
    $$('#side-playlists [data-smart-link]').forEach(a => a.classList.toggle('active', route.name === 'smart' && a.dataset.smartLink === route.arg));
    $$('#side-playlists [data-folder-link]').forEach(a => a.classList.toggle('active', route.name === 'folder' && a.dataset.folderLink === route.arg));
    if (S.loaded) markSource();
  }

  function renderSidePlaylists() {
    const box = $('#side-playlists');
    if (!box) return;
    box.innerHTML = treeHtml('', 'side') || '<div class="small text-body-secondary px-3">Zatiaľ žiadne playlisty</div>';
    box.classList.add('tree', 'tree-side');
    bindTree(box);
    setActiveNav();
    updOffAutoNav();
  }

  /** Kde sa zobrazuje panel poznámok (predošlá / aktuálna / nasledujúca skladba) – podľa Nastavení. */
  const NOTE_LIST_ROUTES = ['folder', 'playlists', 'local', 'albums', 'artists', 'genres', 'search'];
  function updNoteRoute(searching) {
    if (searching === undefined) searching = !!($('#search').value.trim() && !['upload', 'settings', 'queue', 'more', 'visualizer'].includes(route.name));
    const w = S.prefs.noteWhere || 'lists';
    let on;
    if (w === 'off') on = false;
    else if (w === 'all') on = route.name !== 'visualizer';
    else if (w === 'src') on = !!S.src && (location.hash === S.src || (searching && S.src.startsWith('#search:')));
    else on = searching || DOCK_ROUTES.includes(route.name) || NOTE_LIST_ROUTES.includes(route.name) || !!(S.prefs.an.pin && S.prefs.an.list && route.name !== 'visualizer');
    $('.main').classList.toggle('note-route', !!on);
  }
  function render() {
    if (!S.loaded) return;
    const view = $('#view');
    const q = $('#search').value.trim();
    if (currentList.length && prevRouteName !== 'notes') {
      lastList = { ids: currentList.map(t => t.id), title: viewTitle || '', hash: LAST_HASH, kicker: ({ playlist: 'Playlist', folder: 'Zložka', smart: 'Inteligentný playlist', album: 'Album', artist: 'Interpret', genre: 'Žáner', favorites: '', recent: '', library: '' })[prevRouteName] || '' };
      try { sessionStorage.setItem('player.lastList', JSON.stringify(lastList)); } catch (e) { /* ignore */ }
    }
    LAST_HASH = location.hash;
    prevRouteName = route.name;
    currentList = [];
    const searching = q && !['upload', 'settings', 'queue', 'more', 'visualizer'].includes(route.name);
    $('.main').classList.toggle('dock-route', !!searching || DOCK_ROUTES.includes(route.name));
    $('.main').classList.toggle('on-visualizer', route.name === 'visualizer');
    updNoteRoute(!!searching);
    if (window.PlayerAudio) window.PlayerAudio.kick();
    if (document.documentElement.classList.contains('kiosk') && KIOSK_BLOCKED.includes(route.name)) { location.hash = '#library'; return; }
    if (searching) { if (SEL.on) selExit(); renderSearch(view, q); setActiveNav(); updateOfflineBtns(); setOpenList(); renderNote(); return; }
    const fn = VIEWS[route.name] || VIEWS.library;
    fn(view, route.arg);
    setActiveNav();
    updateOfflineBtns();
    if (SEL.on) selApply();
    setOpenList(); renderNote();
  }

  const libEmpty = `<div class="empty"><i class="bi bi-music-note-beamed"></i><h2 class="h5">Vaša knižnica je prázdna</h2>
    <p>Nahrajte svoje skladby a začnite počúvať.</p><a class="btn btn-primary btn-pill" href="#upload"><i class="bi bi-cloud-arrow-up"></i> Nahrať hudbu</a></div>`;

  const VIEWS = {
    library(view) {
      viewTitle = 'Všetky skladby';
      currentList = sortTracks(S.tracks, S.sort);
      const sorts = { custom: 'Vlastné poradie (potiahnutím)', artist: 'Interpret', title: 'Názov', album: 'Album', added: 'Naposledy pridané', plays: 'Najhranejšie', rating: 'Hodnotenie', duration: 'Dĺžka', year: 'Rok', bpm: 'Tempo (BPM)', key: 'Tónina (na mixovanie)' };
      view.innerHTML = headerHtml({ title: 'Skladby', sub: summary(S.tracks), actions: S.tracks.length ? playBtns(`
        <select class="form-select form-select-sm w-auto ms-auto" id="sort" aria-label="Zoradiť">${Object.entries(sorts).map(([k, v]) => `<option value="${k}"${k === S.sort ? ' selected' : ''}>${v}</option>`).join('')}</select>`) : '' })
        + '<div id="list"></div>';
      trackList($('#list', view), currentList, { context: 'Knižnica', empty: libEmpty, sortable: S.sort === 'custom',
        onReorder: (ids) => {
          S.customOrder = ids; currentList = sortTracks(S.tracks, 'custom');
          P.api('order_save', { track_ids: ids }).catch(e => P.toast(e.message, 'danger'));
        } });
      if (S.sort !== 'custom' && S.tracks.length > 1) $('#list', view).insertAdjacentHTML('beforebegin', '<div class="small text-body-secondary mb-2 d-none d-md-block"><i class="bi bi-grip-vertical"></i> Vlastné poradie nastavíte potiahnutím – zvoľte zoradenie „Vlastné poradie“.</div>');
      const sel = $('#sort', view);
      if (sel) sel.addEventListener('change', () => { S.sort = sel.value; saveState(); render(); });
    },
    artists(view) {
      viewTitle = 'Interpreti';
      const list = artists();
      view.innerHTML = headerHtml({ title: 'Interpreti', sub: `${list.length} ${plural(list.length, 'interpret', 'interpreti', 'interpretov')}` })
        + (list.length ? gridHtml(list.map(a => ({ href: '#artist/' + encodeURIComponent(a.name), img: coverUrl(a.cover), title: a.name || 'Neznámy interpret',
          sub: `${a.tracks.length} ${plural(a.tracks.length, 'skladba', 'skladby', 'skladieb')}${a.albums ? ' · ' + a.albums + ' ' + plural(a.albums, 'album', 'albumy', 'albumov') : ''}`, play: 'artist:' + a.name, round: true }))) : libEmpty);
    },
    artist(view, name) {
      const list = sortTracks(S.tracks.filter(t => norm(t.artist) === norm(name)), 'album');
      viewTitle = name || 'Neznámy interpret';
      currentList = list;
      const albs = albums().filter(a => a.tracks.some(t => norm(t.artist) === norm(name)));
      view.innerHTML = headerHtml({ kicker: 'Interpret', title: name || 'Neznámy interpret', sub: summary(list), cover: list[0] ? coverUrl(list.find(t => t.cover) || list[0]) : null, actions: list.length ? playBtns() : '' })
        + (albs.length ? '<h2 class="section-title">Albumy</h2>' + gridHtml(albs.map(a => ({ href: '#album/' + encodeURIComponent(a.key), img: coverUrl(a.cover), title: a.name, sub: a.year || '', play: 'album:' + a.key }))) : '')
        + '<h2 class="section-title">Skladby</h2><div id="list"></div>';
      trackList($('#list', view), list, { context: viewTitle });
    },
    albums(view) {
      viewTitle = 'Albumy';
      const list = albums();
      view.innerHTML = headerHtml({ title: 'Albumy', sub: `${list.length} ${plural(list.length, 'album', 'albumy', 'albumov')}` })
        + (list.length ? gridHtml(list.map(a => ({ href: '#album/' + encodeURIComponent(a.key), img: coverUrl(a.cover), title: a.name, sub: [a.artist, a.year].filter(Boolean).join(' · '), play: 'album:' + a.key })))
          : (S.tracks.length ? '<div class="empty">Skladby nemajú vyplnený album. Doplňte ho cez „Upraviť údaje“.</div>' : libEmpty));
    },
    album(view, key) {
      const a = albums().find(x => x.key === key);
      if (!a) { view.innerHTML = '<div class="empty">Album sa nenašiel.</div>'; return; }
      viewTitle = a.name; currentList = a.tracks;
      view.innerHTML = headerHtml({ kicker: 'Album', title: a.name, cover: coverUrl(a.cover),
        sub: `${a.artist ? `<a href="#artist/${encodeURIComponent(a.artist)}">${esc(a.artist)}</a> · ` : ''}${a.year ? a.year + ' · ' : ''}${summary(a.tracks)}`,
        actions: playBtns(`<button class="btn btn-outline-secondary btn-pill" data-action="add-all-playlist"><i class="bi bi-plus-square"></i> Do playlistu</button>
          <button class="btn btn-outline-secondary btn-pill" data-action="album-cover"><i class="bi bi-image"></i> ${a.cover && a.cover.cover ? 'Zmeniť obal' : 'Nájsť obal'}</button>`) })
        + '<div id="list"></div>';
      trackList($('#list', view), a.tracks, { context: a.name, numbers: 'track' });
    },
    genres(view) {
      viewTitle = 'Žánre';
      const g = [];
      groupBy(S.tracks, t => norm(t.genre)).forEach(list => g.push({ name: list[0].genre, tracks: list, cover: list.find(t => t.cover) || list[0] }));
      g.sort((a, b) => (a.name || '￿').localeCompare(b.name || '￿', 'sk'));
      view.innerHTML = headerHtml({ title: 'Žánre', sub: `${g.length} ${plural(g.length, 'žáner', 'žánre', 'žánrov')}` })
        + (g.length ? gridHtml(g.map(x => ({ href: '#genre/' + encodeURIComponent(x.name), img: coverUrl(x.cover), title: x.name || 'Bez žánru', sub: `${x.tracks.length} ${plural(x.tracks.length, 'skladba', 'skladby', 'skladieb')}`, play: 'genre:' + x.name }))) : libEmpty);
    },
    genre(view, name) {
      const list = sortTracks(S.tracks.filter(t => norm(t.genre) === norm(name)), 'artist');
      viewTitle = name || 'Bez žánru'; currentList = list;
      view.innerHTML = headerHtml({ kicker: 'Žáner', title: viewTitle, sub: summary(list), actions: list.length ? playBtns() : '' }) + '<div id="list"></div>';
      trackList($('#list', view), list, { context: viewTitle });
    },
    favorites(view) {
      const list = sortTracks(S.tracks.filter(t => t.fav), S.sort);
      viewTitle = 'Obľúbené'; currentList = list;
      view.innerHTML = headerHtml({ title: 'Obľúbené', off: 'fav', sub: summary(list), actions: list.length ? playBtns() : '' }) + '<div id="list"></div>';
      trackList($('#list', view), list, { context: 'Obľúbené', empty: '<div class="empty"><i class="bi bi-heart"></i><p>Označte skladby srdiečkom a nájdete ich tu.</p></div>' });
    },
    async recent(view) {
      viewTitle = 'Nedávno hrané';
      view.innerHTML = headerHtml({ title: 'Nedávno hrané' }) + '<div class="text-center py-4"><div class="spinner-border"></div></div>';
      const { history } = await P.api('history');
      if (route.name !== 'recent') return;
      const seen = new Set(); const list = [];
      history.forEach(h => { const id = +h.track_id; if (!seen.has(id) && T(id)) { seen.add(id); list.push(T(id)); } });
      const top = S.tracks.filter(t => t.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, 10);
      currentList = list;
      view.innerHTML = headerHtml({ title: 'Nedávno hrané', off: 'recent', sub: summary(list), actions: list.length ? playBtns(`<button class="btn btn-outline-danger btn-pill ms-auto" data-action="clear-history"><i class="bi bi-trash"></i> Vymazať históriu</button>`) : '' })
        + (top.length ? '<h2 class="section-title">Najhranejšie</h2><div id="top"></div>' : '') + '<h2 class="section-title">História</h2><div id="list"></div>';
      if (top.length) trackList($('#top', view), top, { context: 'Najhranejšie', numbers: true });
      trackList($('#list', view), list, { context: 'Nedávno hrané', empty: '<div class="empty"><i class="bi bi-clock-history"></i><p>Zatiaľ ste nič nepočúvali.</p></div>' });
    },
    playlists(view) {
      viewTitle = 'Playlisty';
      const sps = smartLists();
      view.innerHTML = headerHtml({ title: 'Playlisty', sub: `${S.playlists.length} ${plural(S.playlists.length, 'playlist', 'playlisty', 'playlistov')}${sps.length ? ` · ${sps.length} ${plural(sps.length, 'inteligentný', 'inteligentné', 'inteligentných')}` : ''}`,
        actions: '<button class="btn btn-primary btn-pill" data-action="new-playlist"><i class="bi bi-plus-lg"></i> Nový playlist</button> <button class="btn btn-outline-primary btn-pill" data-action="new-smart"><i class="bi bi-magic"></i> Inteligentný playlist</button> <button class="btn btn-outline-primary btn-pill" data-action="folder-new" data-id=""><i class="bi bi-folder-plus"></i> Nová zložka</button>' + (S.playlists.length || sps.length ? ' <button class="btn btn-outline-secondary btn-pill" data-action="sel-start" title="Označiť viac položiek a presunúť ich do zložky"><i class="bi bi-check2-square"></i> Vybrať</button>' : '') })
        + (S.playlists.length || sps.length || folders().length ? `<div class="tree tree-page tree-root">${treeHtml('', 'page')}</div>
          <p class="small text-body-secondary mt-3"><i class="bi bi-info-circle"></i> Playlisty presuniete do zložky cez <i class="bi bi-check2-square"></i> Vybrať (na mobile aj podržaním prsta na playliste) alebo cez <i class="bi bi-three-dots-vertical"></i>. Poradie zmeníte potiahnutím za <i class="bi bi-grip-vertical"></i>.</p>`
          : '<div class="empty"><i class="bi bi-collection-play"></i><p>Vytvorte si prvý playlist.</p></div>');
      bindTree(view);
    },
    folder(view, id) {
      const f = folders().find(x => x.id === id);
      if (!f) { view.innerHTML = '<div class="empty">Zložka neexistuje.</div>'; return; }
      const list = folderTracks(id), n = folderCount(id);
      viewTitle = f.name; currentList = list;
      FOLD_OPEN.add(id);
      const crumbs = `<nav class="crumbs" aria-label="Cesta"><a class="crumb" href="#playlists"><i class="bi bi-collection-play"></i> Playlisty</a>${folderPath(id).slice(0, -1).map(x => `<i class="bi bi-chevron-right crumb-sep"></i><a class="crumb" href="#folder/${esc(x.id)}"><i class="bi bi-folder2"></i> ${esc(x.name)}</a>`).join('')}<i class="bi bi-chevron-right crumb-sep"></i><span class="crumb crumb-cur"><i class="bi bi-folder2-open"></i> ${esc(f.name)}</span></nav>`;
      const first = list.find(t => t.cover);
      view.innerHTML = headerHtml({ kicker: 'Zložka', title: f.name, cover: first ? coverUrl(first) : null,
        sub: `${crumbs}<div class="mt-1">${n} ${plural(n, 'playlist', 'playlisty', 'playlistov')} · ${summary(list)}</div>`,
        actions: (list.length ? `<button class="btn btn-primary btn-pill" data-action="play-all"><i class="bi bi-play-fill"></i> Prehrať všetko</button>
          <button class="btn btn-outline-secondary btn-pill" data-action="shuffle-all"><i class="bi bi-shuffle"></i> Náhodne</button>` : '')
          + `<button class="btn btn-outline-secondary btn-pill" data-action="folder-new-pl" data-id="${esc(id)}"><i class="bi bi-plus-lg"></i> Playlist</button>
          <button class="btn btn-outline-secondary btn-pill" data-action="folder-new" data-id="${esc(id)}"><i class="bi bi-folder-plus"></i> Podzložka</button>
          ${n || folderChildren(id).fs.length ? '<button class="btn btn-outline-secondary btn-pill" data-action="sel-start" title="Označiť viac položiek a presunúť ich do zložky"><i class="bi bi-check2-square"></i> Vybrať</button>' : ''}
          <a class="btn btn-outline-secondary btn-pill" href="#upload/grp:${esc(id)}" title="Nahrať priečinky ako playlisty do tejto zložky"><i class="bi bi-cloud-arrow-up"></i> Nahrať sem</a>
          ${list.length ? `<button class="btn btn-outline-secondary btn-pill" data-action="zip-tree" data-key="f:${esc(id)}" title="Stiahnuť celú zložku ako ZIP – so všetkými podzložkami a playlistami"><i class="bi bi-file-zip"></i><span class="d-none d-sm-inline"> Stiahnuť</span></button>` : ''}
          ${itemNoteBtn('f:' + id)}
          <button class="btn btn-outline-secondary btn-pill" data-tree-menu="f:${esc(id)}" aria-label="Možnosti zložky"><i class="bi bi-three-dots"></i></button>` })
        + itemNoteBlock('f:' + id) + (n || folderChildren(id).fs.length ? `<div class="tree tree-page tree-root">${treeHtml(id, 'page')}</div>`
          : '<div class="empty"><i class="bi bi-folder2-open"></i><p>Zložka je prázdna. Vytvorte v nej playlist alebo doň presuňte existujúci cez <i class="bi bi-three-dots-vertical"></i> na stránke Playlisty.</p></div>');
      bindTree(view);
    },
    smart(view, id) {
      const sp = smartLists().find(x => x.id === id);
      if (!sp) { view.innerHTML = '<div class="empty">Inteligentný playlist neexistuje.</div>'; return; }
      const list = smartTracks(sp);
      viewTitle = sp.name; currentList = list;
      const first = list.find(t => t.cover) || list[0];
      view.innerHTML = headerHtml({ kicker: 'Inteligentný playlist', title: sp.name, sub: summary(list) + ' · ' + esc(smartDescribe(sp)), cover: first ? coverUrl(first) : DEFAULT_COVER,
        actions: (list.length ? playBtns() : '') + `<button class="btn btn-outline-secondary btn-pill" data-action="smart-edit" data-id="${esc(sp.id)}"><i class="bi bi-sliders"></i> Pravidlá</button>
          ${sp.sort === 'random' ? `<button class="btn btn-outline-secondary btn-pill" data-action="smart-reshuffle" data-id="${esc(sp.id)}" title="Nový náhodný výber"><i class="bi bi-shuffle"></i></button>` : ''}
          <button class="btn btn-outline-secondary btn-pill" data-action="smart-freeze" data-id="${esc(sp.id)}" title="Uložiť aktuálny výber ako bežný playlist"><i class="bi bi-snow"></i> Uložiť ako playlist</button>
          <button class="btn btn-outline-secondary btn-pill" data-action="pl-move" data-key="s:${esc(sp.id)}" title="Presunúť do zložky"><i class="bi bi-folder-symlink"></i></button>
          ${itemNoteBtn('s:' + sp.id)}
          <button class="btn btn-outline-danger btn-pill" data-action="smart-delete" data-id="${esc(sp.id)}" aria-label="Zmazať"><i class="bi bi-trash"></i></button>` })
        + itemNoteBlock('s:' + sp.id) + '<div id="list"></div>';
      trackList($('#list', view), list, { context: sp.name, empty: '<div class="empty"><i class="bi bi-magic"></i><p>Pravidlám zatiaľ nezodpovedá žiadna skladba.</p></div>' });
    },
    playlist(view, id) {
      const pl = S.playlists.find(p => p.id === +id);
      if (!pl) { view.innerHTML = '<div class="empty">Playlist neexistuje.</div>'; return; }
      const list = pl.tracks.map(T).filter(Boolean);
      viewTitle = pl.name; currentList = list;
      const first = list.find(t => t.cover) || list[0];
      const plf = folderOf('p:' + pl.id);
      const plCrumbs = plf ? `<nav class="crumbs" aria-label="Cesta"><a class="crumb" href="#playlists"><i class="bi bi-collection-play"></i> Playlisty</a>${folderPath(plf).map(x => `<i class="bi bi-chevron-right crumb-sep"></i><a class="crumb" href="#folder/${esc(x.id)}"><i class="bi bi-folder2"></i> ${esc(x.name)}</a>`).join('')}</nav><div class="mt-1">` : '';
      const mem = (S.members || {})[pl.id] || [];
      if (pl.shared) {
        view.innerHTML = headerHtml({ kicker: `Spoločný playlist · od ${pl.owner}`, title: pl.name, off: 'p:' + pl.id, sub: plCrumbs + summary(list) + (pl.canEdit ? ' · môžete pridávať skladby' : ' · len na počúvanie') + (plf ? '</div>' : ''), cover: first ? coverUrl(first) : DEFAULT_COVER,
          actions: (list.length ? playBtns().replace(/<button[^>]*data-action="(bulk-edit|zip-list)"[\s\S]*?<\/button>/g, '') : '') + `<div class="dropdown d-inline-block"><button class="btn btn-outline-secondary btn-pill" data-bs-toggle="dropdown" aria-label="Možnosti"><i class="bi bi-three-dots"></i></button>
          <ul class="dropdown-menu shadow"><li><button class="dropdown-item" data-action="pl-queue" data-id="${pl.id}"><i class="bi bi-list-ol"></i> Pridať do fronty</button></li>
          <li><button class="dropdown-item" data-action="off-auto-pl" data-id="${pl.id}"><i class="bi ${((S.prefs.offAuto || {}).pls || []).map(Number).includes(pl.id) ? 'bi-check2-square' : 'bi-cloud-check'}"></i> Automaticky udržiavať offline</button></li>
          <li><button class="dropdown-item" data-action="pl-move" data-key="p:${pl.id}"><i class="bi bi-folder-symlink"></i> Presunúť do zložky</button></li>
          <li><hr class="dropdown-divider"></li>
          <li><button class="dropdown-item text-danger" data-action="pl-leave" data-id="${pl.id}"><i class="bi bi-box-arrow-left"></i> Opustiť spoločný playlist</button></li></ul></div>` })
          + '<div id="list"></div>';
        const ordered = renderPlaylistTree($('#list', view), pl);
        currentList = ordered.map(T).filter(Boolean);
        return;
      }
      view.innerHTML = headerHtml({ kicker: mem.length ? `Spoločný playlist · ${mem.length} ${plural(mem.length, 'člen', 'členovia', 'členov')}` : 'Playlist', title: pl.name, off: 'p:' + pl.id, sub: plCrumbs + summary(list) + (plf ? '</div>' : ''), cover: first ? coverUrl(first) : DEFAULT_COVER,
        actions: (list.length ? playBtns() : '') + `<button class="btn ${mem.length ? 'btn-primary' : 'btn-outline-secondary'} btn-pill" data-action="pl-members" data-id="${pl.id}" title="Spoločný playlist – pozvať ďalších používateľov"><i class="bi bi-people"></i><span class="d-none d-sm-inline"> ${mem.length ? 'Členovia (' + mem.length + ')' : 'Pozvať'}</span></button><button class="btn btn-outline-secondary btn-pill" data-action="plf-new" data-id="${pl.id}" title="Nová zložka na skladby v tomto playliste"><i class="bi bi-folder-plus"></i><span class="d-none d-sm-inline"> Zložka</span></button>
          ${list.length ? '<button class="btn btn-outline-secondary btn-pill" data-action="sel-start" title="Označiť viac položiek a presunúť ich do zložky"><i class="bi bi-check2-square"></i> Vybrať</button>' : ''}
          ${itemNoteBtn('p:' + pl.id)}
          <div class="dropdown d-inline-block"><button class="btn btn-outline-secondary btn-pill" data-bs-toggle="dropdown" aria-label="Možnosti"><i class="bi bi-three-dots"></i></button>
          <ul class="dropdown-menu shadow"><li><button class="dropdown-item" data-action="pl-rename" data-id="${pl.id}"><i class="bi bi-pencil"></i> Premenovať</button></li>
          <li><button class="dropdown-item" data-action="pl-queue" data-id="${pl.id}"><i class="bi bi-list-ol"></i> Pridať do fronty</button></li>
          <li><button class="dropdown-item" data-action="pl-share" data-id="${pl.id}"><i class="bi bi-share"></i> Zdieľať odkazom</button></li>
          <li><button class="dropdown-item" data-action="pl-members" data-id="${pl.id}"><i class="bi bi-people"></i> Spoločný playlist (pozvať ľudí)</button></li>
          <li><a class="dropdown-item" href="#upload/pl:${pl.id}:"><i class="bi bi-cloud-arrow-up"></i> Nahrať sem hudbu</a></li>
          <li><button class="dropdown-item" data-action="off-auto-pl" data-id="${pl.id}"><i class="bi ${((S.prefs.offAuto || {}).pls || []).map(Number).includes(pl.id) ? 'bi-check2-square' : 'bi-cloud-check'}"></i> Automaticky udržiavať offline</button></li>
          <li><button class="dropdown-item" data-action="plf-new" data-id="${pl.id}"><i class="bi bi-folder-plus"></i> Nová zložka pre skladby</button></li>
          <li><button class="dropdown-item" data-action="pl-move" data-key="p:${pl.id}"><i class="bi bi-folder-symlink"></i> Presunúť playlist do zložky</button></li>
          <li><button class="dropdown-item text-danger" data-action="pl-delete" data-id="${pl.id}"><i class="bi bi-trash"></i> Zmazať playlist</button></li></ul></div>` })
        + itemNoteBlock('p:' + pl.id) + '<div id="list"></div>';
      const ordered = renderPlaylistTree($('#list', view), pl);
      currentList = ordered.map(T).filter(Boolean);
    },
    queue(view) {
      viewTitle = 'Fronta';
      const list = S.queue.map(T).filter(Boolean);
      const cur = current();
      const upcoming = S.queue.slice(S.qi + 1).map(T).filter(Boolean);
      view.innerHTML = headerHtml({ title: 'Fronta', sub: S.context ? 'Hrá z: ' + esc(S.context) + ' · ' + summary(list) : summary(list),
        actions: list.length ? `<button class="btn btn-outline-secondary btn-pill" data-action="queue-save"><i class="bi bi-save"></i> Uložiť ako playlist</button>
          <button class="btn btn-outline-danger btn-pill" data-action="queue-clear"><i class="bi bi-x-lg"></i> Vyčistiť</button>` : '' })
        + (cur ? '<h2 class="section-title">Práve hrá</h2><div id="cur"></div>' : '')
        + `<h2 class="section-title">Ďalej v poradí ${upcoming.length ? `<small class="text-body-secondary">(${upcoming.length})</small>` : ''}</h2><div id="list"></div>`;
      if (cur) trackList($('#cur', view), [cur], { onPlay: () => toggle() });
      trackList($('#list', view), upcoming, {
        sortable: true, numbers: true,
        onReorder: (ids) => {
          S.queue = S.queue.slice(0, S.qi + 1).concat(ids);
          if (!S.shuffle) S.orig = S.queue.slice();
          saveState(); render();
        },
        empty: '<div class="empty"><p>Fronta je prázdna. Pridajte skladby cez „Pridať do fronty“.</p></div>',
        onPlay: (i) => switchGuard(S.queue[S.qi + 1 + i], () => playIndex(S.qi + 1 + i)),
        onMove: (i, dir) => moveInQueue(S.qi + 1 + i, dir)
      });
      // odstránenie z fronty cez kontextové menu nie je – pridáme tlačidlo X
      $$('#list .track-row', view).forEach(row => {
        const b = document.createElement('button');
        b.className = 'btn btn-icon'; b.innerHTML = '<i class="bi bi-x-lg"></i>'; b.title = 'Odstrániť z fronty';
        b.addEventListener('click', (e) => { e.stopPropagation(); removeFromQueue(S.qi + 1 + +row.dataset.i); });
        row.insertBefore(b, row.querySelector('[data-ctx]'));
      });
    },
    notes(view) {
      // poradie poznámok: ako hrá fronta / ako v naposledy otvorenom zozname / interpret / názov
      const all = S.tracks.filter(t => t.note);
      const mode = ['play', 'list', 'open', 'artist', 'title'].includes(S.prefs.noteOrder) ? S.prefs.noteOrder : 'play';
      const byOrder = (ids) => { const seen = new Set(), out = []; ids.forEach(id => { const t = T(id); if (t && t.note && !seen.has(id)) { seen.add(id); out.push(t); } }); return out; };
      let list, src = '', head = '';
      if (mode === 'open') {
        // len otvorený zoznam (playlist, zložka, album…): poznámky zoznamu a jeho zložiek, potom poznámky jeho skladieb
        list = lastList.ids.length ? byOrder(lastList.ids) : [];
        const m = (lastList.hash || '').match(/^#(playlist|folder|smart)\/(.+)$/);
        if (m) {
          const k = { playlist: 'p', folder: 'f', smart: 's' }[m[1]] + ':' + decodeURIComponent(m[2]);
          const fid = k[0] === 'f' ? (folders().find(x => x.id === k.slice(2)) || {}).parent : folderOf(k);
          const keys = (fid ? folderPath(fid).map(f => 'f:' + f.id) : []).concat([k]);
          head = keys.filter(x => itemNote(x)).map(x => `<div class="small text-body-secondary mt-2"><i class="bi ${x[0] === 'f' ? 'bi-folder2-open' : 'bi-collection-play'}"></i> ${x[0] === 'f' ? 'Zložka' : 'Playlist'} <b>${esc(itemName(x))}</b></div>` + itemNoteBlock(x)).join('');
        }
        src = lastList.ids.length || lastList.hash ? `len otvorený zoznam${lastList.title ? ': ' + (lastList.kicker ? lastList.kicker + ' ' : '') + '„' + lastList.title + '“' : ''}` : 'najprv otvorte zoznam (playlist, zložku, album…)';
        if (lastList.hash) head = `<a class="btn btn-sm btn-outline-secondary btn-pill mb-2" href="${esc(lastList.hash)}"><i class="bi bi-arrow-left"></i> Späť na ${esc(lastList.title || 'zoznam')}</a>` + head;
      } else if (mode === 'play' && S.queue.length) {
        // od práve hranej skladby ďalej, potom tie, čo už hrali
        const q = S.qi >= 0 ? S.queue.slice(S.qi).concat(S.queue.slice(0, S.qi)) : S.queue;
        list = byOrder(q); src = S.context ? `podľa toho, čo hrá: ${S.context}` : 'podľa poradia vo fronte';
      } else if ((mode === 'play' || mode === 'list') && lastList.ids.length) {
        list = byOrder(lastList.ids); src = `podľa zoznamu ${lastList.title ? '„' + lastList.title + '“' : ''}`.trim();
      }
      if (mode === 'open') { /* bez ostatných skladieb */ } else if (list) { const inList = new Set(list.map(t => t.id)); const rest = sortTracks(all.filter(t => !inList.has(t.id)), 'artist'); list = list.concat(rest); }
      else { list = sortTracks(all, mode === 'title' ? 'title' : 'artist'); src = mode === 'title' ? 'podľa názvu' : 'podľa interpreta'; }
      viewTitle = 'Poznámky'; currentList = list;
      const sel = `<label class="small d-inline-flex align-items-center gap-2 mb-2">Poradie<select class="form-select form-select-sm w-auto" data-pref="noteOrder" data-rerender>
        <option value="play">Podľa toho, čo hrá (inak posledný otvorený zoznam)</option><option value="open">Len to, čo mám otvorené (zložka, playlist, album…)</option><option value="list">Najprv otvorený zoznam, potom ostatné</option><option value="artist">Podľa interpreta</option><option value="title">Podľa názvu</option></select></label>`;
      view.innerHTML = headerHtml({ title: 'Poznámky', sub: `${list.length} ${plural(list.length, 'skladba má', 'skladby majú', 'skladieb má')} poznámky · ${esc(src)}` }) + sel + head + '<div id="list"></div>';
      bindPrefs(view);
      trackList($('#list', view), list, { context: 'Poznámky', empty: '<div class="empty"><i class="bi bi-journal-richtext"></i><p>Ku každej skladbe si môžete písať poznámky s obrázkami – v menu <i class="bi bi-three-dots-vertical"></i> pri skladbe zvoľte „Pridať poznámky“.</p></div>' });
    },
    visualizer(view) { renderVisualizer(view); },
    offline(view) { renderOffline(view); },
    upload(view) { renderUpload(view); },
    local(view, arg) { LOCAL.render(view, arg || ''); },
    settings(view) { renderSettings(view); },
    async stats(view) {
      viewTitle = 'Štatistiky';
      const ranges = [[7, '7 dní'], [30, '30 dní'], [90, '90 dní'], [365, 'Rok'], [0, 'Celé obdobie']];
      const days = ranges.some(r => r[0] === +STATS.days) ? +STATS.days : 30;
      view.innerHTML = headerHtml({ title: 'Štatistiky', sub: 'Čo a kedy počúvate' })
        + `<div class="stats-filter mb-3" role="group" aria-label="Obdobie">${ranges.map(([d, l]) => `<button type="button" class="btn btn-sm btn-pill ${d === days ? 'btn-primary' : 'btn-outline-secondary'}" data-stats-days="${d}">${l}</button>`).join('')}</div>
        <div id="stats-body"><div class="text-center py-5"><div class="spinner-border"></div></div></div>`;
      $$('[data-stats-days]', view).forEach(b => b.onclick = () => { STATS.days = +b.dataset.statsDays; try { localStorage.setItem('player.statsDays', STATS.days); } catch (e) { /* ignore */ } render(); });
      let r;
      try { r = await P.api('stats', undefined, { query: { days } }); } catch (e) { $('#stats-body', view).innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
      if (route.name !== 'stats') return;
      renderStats($('#stats-body', view), r);
    },
    more(view) {
      viewTitle = 'Viac';
      const links = [['#local', 'bi-hdd', 'Zo zariadenia (bez nahrávania)'], ['#artists', 'bi-person-video2', 'Interpreti'], ['#genres', 'bi-tags', 'Žánre'], ['#favorites', 'bi-heart', 'Obľúbené'],
        ['#notes', 'bi-journal-richtext', 'Poznámky'], ['#visualizer', 'bi-soundwave', 'Vizualizácia'], ['#offline', 'bi-cloud-check', 'Offline'],
        ['#recent', 'bi-clock-history', 'Nedávno hrané'], ['#books', 'bi-book', 'Audioknihy'], ['#radio', 'bi-broadcast', 'Internetové rádiá'], ['#remote', 'bi-phone', 'Diaľkové ovládanie'],
        ['#podcasts', 'bi-mic', 'Podcasty'], ['#party', 'bi-balloon-heart', 'Párty pre hostí (QR kód)'], ['#alarm', 'bi-alarm', 'Budík'], ['#stage', 'bi-easel3', 'Režim vystúpenia'], ['#car', 'bi-car-front-fill', 'Režim do auta'],
        ['#stats', 'bi-graph-up', 'Štatistiky'], ['#year', 'bi-calendar3', 'Môj rok v hudbe'], ['#mix', 'bi-speedometer', 'Tempo a mix'], ['#dupes', 'bi-intersect', 'Duplicity'], ['#queue', 'bi-list-ol', 'Fronta'], ['#help', 'bi-question-circle', 'Návod'], ['#settings', 'bi-gear', 'Nastavenia'], [BASE + 'cookies.php', 'bi-cookie', 'Súkromie a cookies']];
      if (USER.is_admin) links.push([BASE + 'admin.php', 'bi-shield-lock', 'Administrácia']);
      view.innerHTML = headerHtml({ title: 'Viac' }) + '<div class="list-group list-group-flush more-list">' +
        links.map(([h, i, l]) => `<a class="list-group-item list-group-item-action" href="${h}"><i class="bi ${i}"></i> ${l}${h === '#favorites' ? offAutoIco('fav') : h === '#recent' ? offAutoIco('recent') : ''}</a>`).join('')
        + '<button type="button" class="list-group-item list-group-item-action" data-action="cmdk"><i class="bi bi-command"></i> Rýchle príkazy a hľadanie</button><button type="button" class="list-group-item list-group-item-action" data-action="tour"><i class="bi bi-signpost-2"></i> Sprievodca aplikáciou</button></div>';
    }
  };

  const DUPES = { strict: true, groups: [] };
  const MIX = { src: 'lib', sort: 'bpm', base: [] };
  // ================================================================== audioknihy (pozícia, záložky, kapitoly)
  const BOOK = { last: 0, id: 0 };
  /** Uloží pozíciu audioknihy (pri pauze, každých 15 s, pri prepnutí skladby). */
  function bookSave(force) {
    const t = T(BOOK.id);
    if (!t || !t.book || t.id < 0 || t.foreign || S.radio) return;
    const p = audio.currentTime || 0, dur = isFinite(audio.duration) && audio.duration ? audio.duration : t.duration;
    const pos = dur && p > dur - 10 ? null : (p > 3 ? Math.round(p) : null);
    if (!force && pos !== null && t.pos && Math.abs(pos - t.pos) < 5) return;
    if ((pos || null) === (t.pos || null)) return;
    extSave([t.id], { pos }, true);
    refreshRows([t.id]);
  }
  function bookLeave() { if (BOOK.id) bookSave(true); }
  audio.addEventListener('timeupdate', () => { if (BOOK.id && Date.now() - BOOK.last > 15000) { BOOK.last = Date.now(); bookSave(false); } });
  audio.addEventListener('pause', () => bookSave(true));
  window.addEventListener('pagehide', () => bookSave(true));

  /** Univerzálne okno (Bootstrap modal) vytvorené z kódu. */
  function htmlModal(id, title, body, opts = {}) {
    let m = document.getElementById(id);
    if (!m) {
      m = document.createElement('div');
      m.className = 'modal fade'; m.id = id; m.tabIndex = -1;
      m.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable ${opts.size || ''} modal-fullscreen-sm-down"><div class="modal-content">
        <div class="modal-header"><h5 class="modal-title"></h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Zavrieť"></button></div>
        <div class="modal-body"></div></div></div>`;
      document.body.appendChild(m);
    }
    $('.modal-title', m).innerHTML = title;
    $('.modal-body', m).innerHTML = body;
    bootstrap.Modal.getOrCreateInstance(m).show();
    return m;
  }
  const marksOf = (t) => (Array.isArray(t.marks) ? t.marks : []).slice().sort((a, b) => a.t - b.t);
  function openMarks(t) {
    const draw = () => {
      const list = marksOf(t), isCur = current() && current().id === t.id;
      return `<p class="small text-body-secondary">Záložky si pamätajú miesto v skladbe. Kapitoly rozdelia dlhú nahrávku (audiokniha, mix, podcast) – v prehrávači sa medzi nimi dá preskakovať.</p>
        <div class="list-group mb-3" id="mk-list">${list.length ? list.map((m, i) => `<div class="list-group-item d-flex align-items-center gap-2" data-i="${i}">
          <button class="btn btn-sm btn-outline-primary" data-mk="go" title="Prehrať od tohto miesta"><i class="bi bi-play-fill"></i> ${fmtTime(m.t)}</button>
          <input class="form-control form-control-sm" data-mk="label" value="${esc(m.l || '')}" placeholder="${m.c ? 'Kapitola' : 'Záložka'}" aria-label="Názov">
          <button class="btn btn-sm ${m.c ? 'btn-secondary' : 'btn-outline-secondary'}" data-mk="chap" title="Kapitola / záložka"><i class="bi ${m.c ? 'bi-list-ol' : 'bi-bookmark'}"></i></button>
          <button class="btn btn-sm btn-outline-danger" data-mk="del" aria-label="Zmazať"><i class="bi bi-x-lg"></i></button></div>`).join('') : '<div class="list-group-item text-body-secondary small">Zatiaľ žiadne záložky.</div>'}</div>
        <div class="d-flex flex-wrap gap-2">
          <button class="btn btn-primary btn-sm" data-mk="add" ${isCur ? '' : 'disabled'}><i class="bi bi-bookmark-plus"></i> Záložka na ${isCur ? fmtTime(audio.currentTime) : 'aktuálnom mieste'}</button>
          <button class="btn btn-outline-primary btn-sm" data-mk="addc" ${isCur ? '' : 'disabled'}><i class="bi bi-list-ol"></i> Kapitola tu</button>
          <button class="btn btn-outline-secondary btn-sm" data-mk="auto" title="Rozdelí nahrávku na rovnaké časti"><i class="bi bi-distribute-horizontal"></i> Kapitoly každých…</button>
          ${list.length ? '<button class="btn btn-outline-danger btn-sm ms-auto" data-mk="clear"><i class="bi bi-trash"></i> Zmazať všetky</button>' : ''}
        </div>
        ${isCur ? '' : '<div class="small text-body-secondary mt-2">Záložku na aktuálnom mieste pridáte, keď skladba hrá.</div>'}
        <div class="form-check form-switch mt-3"><input class="form-check-input" type="checkbox" id="mk-book" ${t.book ? 'checked' : ''}><label class="form-check-label small" for="mk-book">Režim audioknihy – pamätať si, kde som skončil${t.pos ? ` (teraz ${fmtTime(t.pos)})` : ''}</label></div>`;
    };
    const m = htmlModal('modal-marks', `<i class="bi bi-bookmark"></i> Záložky a kapitoly – ${esc(t.title)}`, draw());
    const body = $('.modal-body', m);
    const save = (list) => { extSave([t.id], { marks: list }); body.innerHTML = draw(); renderChapters(); };
    body.onclick = async (e) => {
      const b = e.target.closest('[data-mk]'); if (!b || b.tagName === 'INPUT') return;
      const list = marksOf(t), row = b.closest('[data-i]'), i = row ? +row.dataset.i : -1;
      switch (b.dataset.mk) {
        case 'go': playAt(t, list[i].t); break;
        case 'del': list.splice(i, 1); save(list); break;
        case 'chap': list[i].c = list[i].c ? 0 : 1; save(list); break;
        case 'add': case 'addc': list.push({ t: Math.round(audio.currentTime * 10) / 10, l: '', c: b.dataset.mk === 'addc' ? 1 : 0 }); save(list); break;
        case 'clear': if (await confirmDlg('Zmazať všetky záložky?', 'Záložky a kapitoly tejto skladby sa odstránia.', 'Zmazať')) save([]); break;
        case 'auto': {
          const v = await promptDlg('Kapitola každých … minút', '10', 'Rozdeliť'); if (v === null) break;
          const min = Math.max(1, parseFloat(String(v).replace(',', '.')) || 10), dur = t.duration || audio.duration || 0;
          const auto = []; for (let x = 0, n = 1; x < dur - 30 && n <= 300; x += min * 60, n++) auto.push({ t: x, l: 'Kapitola ' + n, c: 1 });
          save(list.filter(x => !x.c).concat(auto));
          break;
        }
      }
    };
    body.onchange = (e) => {
      if (e.target.id === 'mk-book') { extSave([t.id], { book: e.target.checked }); refreshRows([t.id]); return; }
      if (e.target.dataset.mk === 'label') { const list = marksOf(t), i = +e.target.closest('[data-i]').dataset.i; list[i].l = e.target.value.trim(); extSave([t.id], { marks: list }); renderChapters(); }
    };
  }
  function addMark(t) {
    if (!current() || current().id !== t.id) { P.toast('Záložku na aktuálnom mieste pridáte, keď skladba hrá.', 'warning'); return; }
    const list = marksOf(t); list.push({ t: Math.round(audio.currentTime * 10) / 10, l: '', c: 0 });
    extSave([t.id], { marks: list }); renderChapters();
    P.toast('Záložka pridaná na ' + fmtTime(audio.currentTime));
  }
  /** Spustí skladbu od daného miesta (ak už hrá, len pretočí). */
  function playAt(t, sec) {
    if (current() && current().id === t.id) { audio.currentTime = sec; if (audio.paused) toggle(); return; }
    const i = S.queue.indexOf(t.id);
    if (i >= 0) playIndex(i, true, sec); else { addToQueue([t.id], true); const j = S.queue.indexOf(t.id); if (j >= 0) playIndex(j, true, sec); }
  }
  /** Značky kapitol a záložiek na lište priebehu + tlačidlá predošlá/ďalšia kapitola. */
  function renderChapters() {
    const t = current();
    const list = t ? marksOf(t) : [], dur = audio.duration || (t && t.duration) || 0;
    $$('.pb-marks').forEach(bar => bar.innerHTML = dur && !S.radio ? list.map(m => `<span class="pb-mark${m.c ? ' chap' : ''}" style="left:${(m.t / dur * 100).toFixed(2)}%" title="${esc((m.l || (m.c ? 'Kapitola' : 'Záložka')) + ' · ' + fmtTime(m.t))}"></span>`).join('') : '');
    $$('[data-action="chap-prev"], [data-action="chap-next"]').forEach(b => { b.hidden = !list.length; });
  }
  audio.addEventListener('loadedmetadata', renderChapters);
  function chapStep(dir) {
    const t = current(); if (!t) return;
    const list = marksOf(t), c = audio.currentTime;
    const target = dir > 0 ? list.find(m => m.t > c + 1) : list.slice().reverse().find(m => m.t < c - 3);
    if (target) audio.currentTime = target.t; else if (dir < 0) audio.currentTime = 0;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action="chap-prev"], [data-action="chap-next"]'); if (!b) return;
    chapStep(b.dataset.action === 'chap-next' ? 1 : -1);
  });

  // ================================================================== tempo (BPM) a tónina
  const CAMELOT_MAJ = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];   // C, C#, D, … B
  const CAMELOT_MIN = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];   // Cm, C#m, …
  const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  function keyName(cam) {
    if (!cam) return '';
    let i = CAMELOT_MAJ.indexOf(cam); if (i >= 0) return PITCH_NAMES[i] + ' dur';
    i = CAMELOT_MIN.indexOf(cam); return i >= 0 ? PITCH_NAMES[i] + ' mol' : '';
  }
  function camelotOrd(k) { const m = /^(\d+)([AB])$/.exec(k || ''); return m ? +m[1] * 2 + (m[2] === 'B' ? 1 : 0) : 999; }
  /** Harmonicky kompatibilné tóniny (Camelot): rovnaká, ±1 a paralelná dur/mol. */
  function keyCompat(a, b) {
    const x = /^(\d+)([AB])$/.exec(a || ''), y = /^(\d+)([AB])$/.exec(b || '');
    if (!x || !y) return 0.5;
    const d = Math.min(Math.abs(+x[1] - +y[1]), 12 - Math.abs(+x[1] - +y[1]));
    if (x[2] === y[2]) return d === 0 ? 1 : d === 1 ? 0.9 : d === 2 ? 0.5 : 0.1;
    return d === 0 ? 0.85 : 0.2;
  }
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  /** Analýza: BPM z obálky nástupov (autokorelácia), tónina z chromagramu (profily Krumhansl–Schmuckler). */
  function analyzeBuffer(ab) {
    const rate = ab.sampleRate, ch = ab.numberOfChannels;
    const len = ab.length, start = len > rate * 90 ? Math.floor(len / 2 - rate * 45) : 0, n = Math.min(len - start, rate * 90);
    const mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[start + i] / ch; }
    // --- BPM
    const hop = 256, frames = Math.floor(n / hop), env = new Float32Array(frames);
    let lp = 0;
    for (let f = 0; f < frames; f++) { let e = 0; for (let i = f * hop; i < (f + 1) * hop; i++) { lp += 0.08 * (mono[i] - lp); e += lp * lp + 0.25 * mono[i] * mono[i]; } env[f] = Math.log(1e-6 + e); }
    const onset = new Float32Array(frames);
    for (let f = 1; f < frames; f++) onset[f] = Math.max(0, env[f] - env[f - 1]);
    const fps = rate / hop;
    let best = 0, bestBpm = 0;
    for (let bpm = 60; bpm <= 200; bpm += 0.5) {
      const lag = fps * 60 / bpm, l0 = Math.floor(lag), fr = lag - l0;
      let s = 0;
      for (let f = 0; f + l0 + 1 < frames; f++) s += onset[f] * (onset[f + l0] * (1 - fr) + onset[f + l0 + 1] * fr);
      // preferencia tempa okolo 120 (rieši zdvojené / polovičné tempo)
      const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
      if (s * w > best) { best = s * w; bestBpm = bpm; }
    }
    // --- tónina
    const N = 8192, chroma = new Float64Array(12), re = new Float64Array(N), im = new Float64Array(N);
    const binHz = rate / N;
    for (let off = 0; off + N <= n; off += N) {
      for (let i = 0; i < N; i++) { re[i] = mono[off + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))); im[i] = 0; }
      fft(re, im);
      for (let k = Math.ceil(55 / binHz); k < Math.min(N / 2, 2000 / binHz); k++) {
        const mag = Math.hypot(re[k], im[k]), midi = 69 + 12 * Math.log2(k * binHz / 440);
        chroma[((Math.round(midi) % 12) + 12) % 12] += mag;
      }
    }
    const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    const corr = (a, b) => { const ma = a.reduce((x, y) => x + y, 0) / 12, mb = b.reduce((x, y) => x + y, 0) / 12; let s = 0, sa = 0, sb = 0; for (let i = 0; i < 12; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; } return s / Math.sqrt(sa * sb || 1); };
    let bk = null, bc = -2;
    for (let r = 0; r < 12; r++) {
      const rot = [...Array(12)].map((_, i) => chroma[(i + r) % 12]);
      const cM = corr(rot, MAJ), cm = corr(rot, MIN);
      if (cM > bc) { bc = cM; bk = CAMELOT_MAJ[r]; }
      if (cm > bc) { bc = cm; bk = CAMELOT_MIN[r]; }
    }
    return { bpm: bestBpm ? Math.round(bestBpm * 2) / 2 : null, key: chroma.some(x => x > 0) ? bk : null };
  }
  const BPMQ = { busy: false, stop: false };
  /** Zmeria tempo a tóninu skladieb (v prehliadači, postupne). */
  async function analyzeBpm(tracks, quiet) {
    tracks = tracks.filter(t => t && t.id > 0 && !t.foreign);
    if (!tracks.length) return;
    if (BPMQ.busy) { P.toast('Meranie už beží…', 'secondary'); return; }
    BPMQ.busy = true; BPMQ.stop = false;
    const prog = (i) => { const el = $('#mix-prog'); if (el) el.innerHTML = `<div class="progress" style="height:6px"><div class="progress-bar" style="width:${Math.round(i / tracks.length * 100)}%"></div></div><div class="small text-body-secondary mt-1">Meriam ${i} / ${tracks.length}… <button class="btn btn-link btn-sm p-0" data-action="bpm-stop">Zastaviť</button></div>`; };
    let done = 0, fail = 0;
    if (tracks.length === 1 && !quiet) P.toast('Meriam tempo a tóninu…', 'secondary', 2000);
    for (const [i, t] of tracks.entries()) {
      if (BPMQ.stop) break;
      prog(i);
      try {
        if (!isOn() && !OFF.has(t.id)) { fail++; continue; }
        const raw = await (await fetch(streamUrl(t), { credentials: 'same-origin' })).arrayBuffer();
        const ab = await decodeAtCh(raw, 22050);
        const r = analyzeBuffer(ab);
        await extSave([t.id], { bpm: r.bpm, key: r.key }, true);
        refreshRows([t.id]); done++;
      } catch (e) { fail++; }
    }
    BPMQ.busy = false;
    const el = $('#mix-prog'); if (el) el.innerHTML = '';
    if (tracks.length === 1 && done) { const t = tracks[0]; P.toast(`${t.title}: ${Math.round(t.bpm)} BPM · ${t.key ? t.key + ' (' + keyName(t.key) + ')' : 'tónina neurčená'}`, 'success', 6000); }
    else if (!quiet) P.toast(`Zmerané: ${done}${fail ? `, nepodarilo sa: ${fail}` : ''}`, done ? 'success' : 'warning');
    if (route.name === 'mix') render();
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-action="bpm-stop"]')) BPMQ.stop = true; });
  /** Plynulý mix: od zvolenej skladby vždy najbližšie tempo + harmonicky kompatibilná tónina. */
  function buildMix(list, startId) {
    const pool = list.filter(t => t.bpm);
    if (!pool.length) return [];
    let cur = pool.find(t => t.id === startId) || pool.slice().sort((a, b) => a.bpm - b.bpm)[0];
    const out = [cur], left = new Set(pool.filter(t => t !== cur));
    while (left.size) {
      let best = null, bs = -1e9;
      for (const t of left) {
        const r = Math.max(t.bpm, cur.bpm) / Math.min(t.bpm, cur.bpm);
        const half = Math.min(Math.abs(Math.log2(r)), Math.abs(Math.log2(r) - 1)); // aj polovičné/dvojnásobné tempo
        const sc = keyCompat(cur.key, t.key) * 2 - half * 25 - (t.bpm < cur.bpm ? 0.15 : 0);
        if (sc > bs) { bs = sc; best = t; }
      }
      out.push(best); left.delete(best); cur = best;
    }
    return out;
  }

  // ================================================================== karaoke
  const KARA = { on: false, strength: 1 };
  function setKaraoke(on) {
    if (!Engine || !Engine.supported()) { P.toast('Prehliadač nepodporuje úpravu zvuku (Web Audio).', 'warning'); return; }
    if (CAST.on) { P.toast('Karaoke nefunguje pri prehrávaní cez Chromecast / AirPlay.', 'warning'); return; }
    KARA.on = !!on;
    Engine.karaoke(KARA.on, KARA.strength);
    ensureEq();
    $$('[data-action="karaoke-off"]').forEach(b => { b.hidden = !KARA.on; });
    document.body.classList.toggle('karaoke-on', KARA.on);
  }
  function openKaraoke(t) {
    if (!current() || current().id !== t.id) {
      const i = S.queue.indexOf(t.id);
      if (i >= 0) playIndex(i); else { addToQueue([t.id], true); const j = S.queue.indexOf(t.id); if (j >= 0) playIndex(j); }
    }
    setKaraoke(true);
    NOTE_UI.tab = 'lyr'; NOTE_UI.manual = true;
    openNowPlaying();
    renderNote();
    P.toast(t.lyrics ? 'Karaoke zapnuté – spev je potlačený, text beží v prehrávači' : 'Karaoke zapnuté – skladba zatiaľ nemá text (pridáte ho v menu „Poznámky a text“)', 'secondary', 5000);
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-action="karaoke-off"]')) { setKaraoke(false); P.toast('Karaoke vypnuté'); } });

  // ================================================================== internetové rádiá
  const RADIO = { list: null, loading: false };
  async function loadRadios(force) {
    if (RADIO.list && !force) return RADIO.list;
    try { RADIO.list = (await P.api('radios')).radios || []; } catch (e) { RADIO.list = RADIO.list || []; }
    return RADIO.list;
  }
  function playRadio(r) {
    if (!isOn()) { P.toast('Rádio potrebuje internet.', 'warning'); return; }
    bookLeave();
    if (XF.on) xfadeStop();
    S.radio = r; r.now = '';
    TS.error = false;
    clearTimeout(RRC.timer); RRC.tries = 0; RRC.ok = false; RRC.pausedAt = 0; RRC.still = 0;
    audio.src = `${BASE}radio.php?id=${r.id}&t=${Date.now()}`;
    audio.playbackRate = 1;
    ensureEq();
    audio.play().catch(err => { if (err.name !== 'AbortError') P.toast('Prehrávanie zablokované – ťuknite na ▶', 'warning'); });
    updateNowPlaying(); renderRadioState();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: r.name, artist: 'Internetové rádio', album: r.genre || '' });
    if (route.name === 'radio') render();
    if (/^(https?:\/\/|www\.)/i.test(r.name)) {
      // server doplní názov zo streamu pri prvom prehratí – načítame ho
      setTimeout(async () => {
        const l = await loadRadios(true), x = l.find(y => y.id === r.id);
        if (!x) return;
        if (S.radio && S.radio.id === r.id) { S.radio = x; updateNowPlaying(); if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: x.name, artist: 'Internetové rádio', album: x.genre || '' }); }
        if (route.name === 'radio') render();
      }, 4000);
    }
  }
  /** Zastaví rádio úplne (stream sa odpojí, prehrávač je prázdny). */
  function stopRadio() {
    if (!S.radio) return;
    S.radio = null;
    clearTimeout(RRC.timer); audio.pause(); audio.removeAttribute('src'); audio.load();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    renderRadioState(); updateNowPlaying(); updateButtons(); updateProgress(); topState();
  }
  function radioStep(d) {
    if (S.radio && S.radio.pod) { podStep(d); return; }
    const l = RADIO.list || []; if (!l.length || !S.radio) return;
    const i = l.findIndex(x => x.id === S.radio.id);
    playRadio(l[(i + d + l.length) % l.length]);
  }
  function renderRadioState() {
    $$('.radio-card').forEach(c => c.classList.toggle('playing', !!(S.radio && +c.dataset.radio === S.radio.id)));
    document.body.classList.toggle('radio-mode', !!(S.radio && !S.radio.pod));
    document.body.classList.toggle('pod-mode', !!(S.radio && S.radio.pod));
  }
  // ---- rádio: samo sa znova pripojí (výpadok siete, server ukončil spojenie, zaseknutie, dlhá pauza)
  const RRC = { tries: 0, timer: null, ok: false, pausedAt: 0, lastT: -1, still: 0, wait: false };
  function radioReconnect(why) {
    const r = S.radio; if (!r || r.pod || CAST.on) return;
    clearTimeout(RRC.timer);
    if (!isOn()) { RRC.wait = true; TS.net = true; topState(); return; }
    RRC.tries++;
    if (RRC.tries === 1 && why !== 'resume') P.toast('Rádio sa odpojilo – pripájam znova…', 'secondary', 2500);
    if (RRC.tries === 6) P.toast(`Rádio „${r.name}“ neodpovedá – skúšam ďalej každých 30 s.`, 'warning', 6000);
    const delay = RRC.tries === 1 ? 300 : Math.min(30000, 1000 * Math.pow(2, RRC.tries - 1));
    RRC.timer = setTimeout(() => {
      if (S.radio !== r) return;
      RRC.still = 0; RRC.lastT = -1;
      audio.src = `${BASE}radio.php?id=${r.id}&t=${Date.now()}`;
      audio.play().catch(() => { /* chyba príde cez 'error' */ });
    }, delay);
  }
  audio.addEventListener('playing', () => { if (S.radio && !S.radio.pod) { RRC.ok = true; RRC.wait = false; if (TS.net) { TS.net = false; topState(); } } });
  audio.addEventListener('timeupdate', () => { if (S.radio && !S.radio.pod && RRC.tries && audio.currentTime > 20) RRC.tries = 0; });
  audio.addEventListener('pause', () => { if (S.radio && !S.radio.pod && !audio.ended) RRC.pausedAt = Date.now(); });
  audio.addEventListener('play', () => {
    // po dlhšej pauze by hral starý záznam z vyrovnávacej pamäte (a server medzitým spojenie zavrie) → pripojiť naživo
    if (S.radio && !S.radio.pod && RRC.pausedAt && Date.now() - RRC.pausedAt > 10000) { RRC.pausedAt = 0; RRC.tries = 0; radioReconnect('resume'); }
    else RRC.pausedAt = 0;
  });
  setInterval(() => {
    if (!S.radio || S.radio.pod || audio.paused || CAST.on || !audio.getAttribute('src')) { RRC.still = 0; RRC.lastT = audio.currentTime; return; }
    if (Math.abs(audio.currentTime - RRC.lastT) < 0.05) RRC.still += 3; else RRC.still = 0;
    RRC.lastT = audio.currentTime;
    if (RRC.still >= 15) { RRC.still = 0; radioReconnect('stall'); }
  }, 3000);
  audio.addEventListener('error', () => { if (S.radio && !S.radio.pod && RRC.ok && audio.getAttribute('src')) { radioReconnect('error'); return; } if (S.radio && S.radio.pod && audio.getAttribute('src')) P.toast(`Epizódu „${S.radio.name}“ sa nepodarilo prehrať.`, 'danger', 6000); else if (S.radio && audio.getAttribute('src')) P.toast(`Rádio „${S.radio.name}“ sa nepodarilo prehrať (stanica nevysiela alebo nepodporovaný formát).`, 'danger', 6000); });
  async function radioEdit(r) {
    const url = await promptDlg('Adresa streamu (http(s)://…, aj .pls / .m3u)', r ? r.url : 'https://', 'Ďalej'); if (!url || url === 'https://') return;
    const name = await promptDlg('Názov rádia – nechajte prázdne a zistí sa automaticky zo streamu', r && r.name !== r.url ? r.name : '', 'Uložiť'); if (name === null) return;
    try {
      P.toast('Overujem stream…', 'secondary', 2500);
      const res = await P.api('radio_save', { id: r ? r.id : 0, name: name.trim(), url: url.trim(), genre: r ? r.genre : '', homepage: r ? r.homepage : '' }, { noQueue: true });
      await loadRadios(true); P.toast('Rádio uložené: ' + res.radio.name, 'success'); render();
    } catch (e) { P.toast(e.message, 'danger', 6000); }
  }

  // ================================================================== duplicity
  const cleanTitle = (s) => norm(s).replace(/\s*[([].*?(remaster|live|edit|version|mix|verzia|bonus).*?[)\]]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function findDupes(strict) {
    const groups = new Map();
    S.tracks.forEach(t => { const k = cleanTitle(t.title) + '|' + norm(t.artist).replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); if (!k.startsWith('|')) { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); } });
    const out = [];
    groups.forEach(list => {
      if (list.length < 2) return;
      if (!strict) { out.push(list); return; }
      // prísne: aj podobná dĺžka (±3 s)
      const used = new Set();
      list.forEach(a => {
        if (used.has(a.id)) return;
        const g = list.filter(b => !used.has(b.id) && Math.abs((a.duration || 0) - (b.duration || 0)) <= 3);
        if (g.length > 1) { g.forEach(x => used.add(x.id)); out.push(g); }
      });
    });
    return out;
  }
  /** Ktorú ponechať: najlepšia kvalita (bitrate), potom bez straty, potom najviac prehratí. */
  function dupeBest(g) {
    const q = (t) => (['flac', 'wav', 'alac', 'aiff', 'ape'].includes(t.format) ? 1e6 : 0) + (t.size * 8 / Math.max(1, t.duration)) / 1000;
    return g.slice().sort((a, b) => q(b) - q(a) || b.plays - a.plays || (b.rating || 0) - (a.rating || 0) || a.id - b.id)[0];
  }
  async function mergeGroup(keep, ids) {
    const r = await P.api('tracks_merge', { keep, remove: ids.filter(id => id !== keep) }, { noQueue: true });
    return r.removed || 0;
  }

  // ================================================================== spoločné playlisty
  function openPlShare(pl) {
    const draw = () => {
      const mem = (S.members || {})[pl.id] || [];
      return `<p class="small text-body-secondary">Pozvaní používatelia tejto aplikácie uvidia playlist v menu a môžu ho počúvať. S právom úprav doň môžu pridávať aj vlastné skladby a meniť poradie.</p>
        <div class="list-group mb-3">${mem.length ? mem.map(m => `<div class="list-group-item d-flex align-items-center gap-2"><i class="bi bi-person"></i> <b>${esc(m.username)}</b>
          <span class="badge ${m.canEdit ? 'text-bg-primary' : 'text-bg-secondary'} ms-1">${m.canEdit ? 'môže upravovať' : 'len počúva'}</span>
          <button class="btn btn-sm btn-outline-danger ms-auto" data-un="${m.id}" aria-label="Odobrať"><i class="bi bi-x-lg"></i></button></div>`).join('') : '<div class="list-group-item small text-body-secondary">Zatiaľ s nikým nezdieľané.</div>'}</div>
        <form class="row g-2 align-items-end" id="pls-form">
          <div class="col-12 col-sm-6"><label class="small w-100">Meno používateľa<input class="form-control form-control-sm" name="username" required autocomplete="off"></label></div>
          <div class="col-7 col-sm-4"><div class="form-check"><input class="form-check-input" type="checkbox" name="can_edit" id="pls-edit" checked><label class="form-check-label small" for="pls-edit">Môže upravovať</label></div></div>
          <div class="col-5 col-sm-2"><button class="btn btn-primary btn-sm w-100">Pozvať</button></div>
        </form>`;
    };
    const m = htmlModal('modal-plshare', `<i class="bi bi-people"></i> Spoločný playlist – ${esc(pl.name)}`, draw());
    const body = $('.modal-body', m);
    body.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await P.api('playlist_share', { id: pl.id, username: e.target.username.value.trim(), can_edit: e.target.can_edit.checked }, { noQueue: true });
        S.members = r.members || {}; body.innerHTML = draw(); P.toast('Používateľ pozvaný'); if (route.name === 'playlist') render();
      } catch (err) { P.toast(err.message, 'danger'); }
    };
    body.onclick = async (e) => {
      const b = e.target.closest('[data-un]'); if (!b) return;
      await P.api('playlist_unshare', { id: pl.id, user_id: +b.dataset.un }, { noQueue: true });
      await reloadPlaylists(); body.innerHTML = draw(); if (route.name === 'playlist') render();
    };
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-action="pl-members"], [data-action="pl-leave"]'); if (!b) return;
    const pl = S.playlists.find(p => p.id === +b.dataset.id); if (!pl) return;
    if (b.dataset.action === 'pl-members') { openPlShare(pl); return; }
    if (!await confirmDlg('Opustiť spoločný playlist?', `Playlist „${pl.name}“ od ${pl.owner} zmizne z vášho menu.`, 'Opustiť')) return;
    await P.api('playlist_unshare', { id: pl.id }, { noQueue: true });
    await reloadPlaylists(); location.hash = '#playlists';
  });

  // ================================================================== diaľkové ovládanie
  const REM = { id: '', on: false, timer: 0, busy: false, sel: '', poll: 0, devices: [], lastCmd: 0 };
  try {
    REM.id = localStorage.getItem('player.remote.id') || '';
    if (!/^[a-f0-9]{16}$/.test(REM.id)) { REM.id = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('player.remote.id', REM.id); }
    REM.on = localStorage.getItem('player.remote.on') === '1';
  } catch (e) { /* ignore */ }
  const remName = () => { try { return localStorage.getItem('player.remote.name') || ''; } catch (e) { return ''; } };
  function defaultDevName() {
    const ua = navigator.userAgent;
    const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Prehliadač';
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    return b + (os ? ' · ' + os : '');
  }
  function remState() {
    const t = current();
    const win = S.queue.slice(Math.max(0, S.qi - 3), S.qi + 30).map((id, k) => { const x = T(id); return x ? { i: Math.max(0, S.qi - 3) + k, id, t: x.title, a: x.artist || '' } : null; }).filter(Boolean);
    return {
      id: t ? t.id : 0, title: S.radio ? S.radio.name : t ? t.title : '', artist: S.radio ? 'Internetové rádio' : t ? t.artist || '' : '', album: t ? t.album || '' : '',
      radio: S.radio ? S.radio.id : 0, playing: !audio.paused, pos: +(audio.currentTime || 0).toFixed(1), dur: isFinite(audio.duration) ? +audio.duration.toFixed(1) : (t ? t.duration : 0),
      vol: +audio.volume.toFixed(2), muted: audio.muted, shuffle: !!S.shuffle, repeat: S.repeat, qi: S.qi, queue: win, ctx: S.context || '', karaoke: KARA.on, at: Date.now()
    };
  }
  async function remTick() {
    clearTimeout(REM.timer);
    if (!REM.on || REM.busy) { if (REM.on) REM.timer = setTimeout(remTick, 2000); return; }
    REM.busy = true;
    try {
      if (isOn()) {
        const r = await P.api('remote_sync', { device: REM.id, name: remName() || defaultDevName(), state: remState() }, { noQueue: true });
        for (const c of r.cmds || []) remExec(c);
        if ((r.cmds || []).length) REM.lastCmd = Date.now();
      }
    } catch (e) { /* skúsi znova */ }
    REM.busy = false;
    // po príkaze rýchlejšie (ovládač hneď vidí výsledok), inak každé 2 s
    REM.timer = setTimeout(remTick, Date.now() - REM.lastCmd < 15000 ? 700 : 2000);
  }
  function remExec(c) {
    if (!c || !c.cmd || (c.at && Date.now() / 1000 - c.at > 60)) return;
    const a = c.arg;
    switch (c.cmd) {
      case 'play': if (audio.paused) toggle(); break;
      case 'pause': if (!audio.paused) audio.pause(); break;
      case 'toggle': if (audio.paused) toggle(); else audio.pause(); break;
      case 'next': next(false, true); break;
      case 'prev': prev(true); break;
      case 'seek': if (isFinite(+a)) audio.currentTime = Math.max(0, +a); break;
      case 'vol': if (isFinite(+a)) { audio.volume = Math.max(0, Math.min(1, +a)); audio.muted = false; } break;
      case 'mute': audio.muted = !audio.muted; break;
      case 'shuffle': setShuffle(!S.shuffle); break;
      case 'repeat': cycleRepeat(); break;
      case 'playIdx': if (+a >= 0 && +a < S.queue.length) playIndex(+a); break;
      case 'playIds': if (Array.isArray(a) && a.length) playList(a.filter(id => S.byId.has(id)), 0, 'Z diaľkového ovládania', true); break;
      case 'radio': loadRadios().then(l => { const r = l.find(x => x.id === +a); if (r) playRadio(r); }); break;
    }
  }
  function setRemoteOn(on) {
    REM.on = !!on;
    try { localStorage.setItem('player.remote.on', on ? '1' : '0'); } catch (e) { /* ignore */ }
    if (on) remTick(); else { clearTimeout(REM.timer); P.api('remote_off', { device: REM.id }, { noQueue: true }).catch(() => {}); }
  }
  if (REM.on) setTimeout(remTick, 1500);
  async function remSend(cmd, arg) {
    if (!REM.sel) return;
    try { await P.api('remote_cmd', { device: REM.sel, cmd, arg }, { noQueue: true }); setTimeout(remPoll, 350); setTimeout(remPoll, 1200); }
    catch (e) { P.toast(e.message, 'danger'); }
  }
  async function remPoll() {
    clearTimeout(REM.poll);
    if (route.name !== 'remote' || document.hidden) return;
    try { REM.devices = ((await P.api('remote_devices', undefined, { noQueue: true })).devices || []).filter(d => d.id !== REM.id); } catch (e) { /* ignore */ }
    if (route.name !== 'remote') return;
    if (!REM.sel && REM.devices.length === 1) REM.sel = REM.devices[0].id;
    drawRemote();
    REM.poll = setTimeout(remPoll, 1500);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && route.name === 'remote') remPoll(); });
  function drawRemote() {
    const box = $('#remote-ctl'); if (!box) return;
    const list = REM.devices;
    const devs = $('#remote-devs');
    if (devs) devs.innerHTML = list.length ? list.map(d => `<button class="btn btn-sm btn-pill ${d.id === REM.sel ? 'btn-primary' : 'btn-outline-secondary'}" data-rem-dev="${d.id}"><i class="bi bi-pc-display"></i> ${esc(d.name || 'Prehrávač')}</button>`).join(' ')
      : '<div class="text-body-secondary small">Žiadny prehrávač nie je pripojený. Na počítači otvorte prehrávač, choďte sem (Diaľkové ovládanie) a zapnite „Povoliť ovládanie“.</div>';
    const d = list.find(x => x.id === REM.sel);
    if (!d) { box.innerHTML = ''; return; }
    const s = d.state || {};
    const focus = document.activeElement && document.activeElement.closest('#remote-ctl') ? document.activeElement.id : '';
    if (focus === 'rem-seek' || focus === 'rem-vol') { $('#rem-title').textContent = s.title || 'Nič nehrá'; return; }
    box.innerHTML = `<div class="remote-now">
        ${s.id ? `<img class="remote-cover" src="${esc(BASE + 'cover.php?id=' + s.id)}" alt="">` : '<div class="remote-cover d-flex align-items-center justify-content-center"><i class="bi bi-' + (s.radio ? 'broadcast' : 'music-note-beamed') + ' fs-1"></i></div>'}
        <div class="remote-meta"><div class="remote-title" id="rem-title">${esc(s.title || 'Nič nehrá')}</div><div class="text-body-secondary">${esc([s.artist, s.ctx].filter(Boolean).join(' · '))}</div></div></div>
      <div class="d-flex align-items-center gap-2 mt-3 small"><span>${fmtTime(s.pos || 0)}</span><input type="range" class="form-range flex-grow-1" id="rem-seek" min="0" max="${Math.max(1, Math.round(s.dur || 0))}" value="${Math.round(s.pos || 0)}" ${s.radio || !s.dur ? 'disabled' : ''} aria-label="Pozícia"><span>${fmtTime(s.dur || 0)}</span></div>
      <div class="remote-btns">
        <button class="btn btn-icon${s.shuffle ? ' text-primary' : ''}" data-rem="shuffle" aria-label="Náhodne"><i class="bi bi-shuffle"></i></button>
        <button class="btn btn-icon fs-3" data-rem="prev" aria-label="Predošlá"><i class="bi bi-skip-start-fill"></i></button>
        <button class="btn btn-primary rounded-circle remote-play" data-rem="toggle" aria-label="${s.playing ? 'Pozastaviť' : 'Prehrať'}"><i class="bi ${s.playing ? 'bi-pause-fill' : 'bi-play-fill'}"></i></button>
        <button class="btn btn-icon fs-3" data-rem="next" aria-label="Ďalšia"><i class="bi bi-skip-end-fill"></i></button>
        <button class="btn btn-icon${s.repeat && s.repeat !== 'off' ? ' text-primary' : ''}" data-rem="repeat" aria-label="Opakovať"><i class="bi ${s.repeat === 'one' ? 'bi-repeat-1' : 'bi-repeat'}"></i></button>
      </div>
      <div class="d-flex align-items-center gap-2 mt-2"><button class="btn btn-icon" data-rem="mute" aria-label="Stlmiť"><i class="bi ${s.muted ? 'bi-volume-mute' : 'bi-volume-up'}"></i></button><input type="range" class="form-range" id="rem-vol" min="0" max="100" value="${Math.round((s.vol ?? 1) * 100)}" aria-label="Hlasitosť"></div>
      ${(s.queue || []).length ? `<h3 class="h6 mt-3">Fronta</h3><div class="list-group remote-queue">${s.queue.map(q => `<button class="list-group-item list-group-item-action d-flex gap-2${q.i === s.qi ? ' active' : ''}" data-rem-idx="${q.i}"><span class="text-truncate"><b>${esc(q.t)}</b> <span class="small ${q.i === s.qi ? '' : 'text-body-secondary'}">${esc(q.a)}</span></span></button>`).join('')}</div>` : ''}`;
  }
  document.addEventListener('click', (e) => {
    const dv = e.target.closest('[data-rem-dev]'); if (dv) { REM.sel = dv.dataset.remDev; drawRemote(); return; }
    const b = e.target.closest('[data-rem]'); if (b) { remSend(b.dataset.rem); return; }
    const q = e.target.closest('[data-rem-idx]'); if (q) { remSend('playIdx', +q.dataset.remIdx); return; }
    const pt = e.target.closest('[data-rem-play]'); if (pt) { remSend('playIds', [+pt.dataset.remPlay]); P.toast('Odoslané do prehrávača'); return; }
    const pr = e.target.closest('[data-rem-radio]'); if (pr) { remSend('radio', +pr.dataset.remRadio); return; }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'rem-seek') remSend('seek', +e.target.value);
    if (e.target.id === 'rem-vol') remSend('vol', +e.target.value / 100);
  });

  // ================================================================== nové stránky
  Object.assign(VIEWS, {
    async radio(view) {
      viewTitle = 'Rádiá';
      view.innerHTML = headerHtml({ title: 'Internetové rádiá', sub: 'Stanice hrajú cez prehrávač – s ekvalizérom, analyzátorom aj diaľkovým ovládaním',
        actions: `<button class="btn btn-primary btn-pill" data-action="radio-add"><i class="bi bi-plus-lg"></i> Pridať adresu</button>${S.radio ? '<button class="btn btn-outline-secondary btn-pill" data-action="radio-stop"><i class="bi bi-stop-fill"></i> Zastaviť</button>' : ''}` })
        + `<div id="radio-list"><div class="text-center py-4"><div class="spinner-border"></div></div></div>
        <h2 class="section-title mt-4">Nájsť stanicu</h2>
        <form class="d-flex flex-wrap gap-2 mb-2" id="radio-search"><input class="form-control" style="max-width:320px" name="q" placeholder="Názov, napr. Expres, Rock, Jazz…" aria-label="Hľadať rádio">
          <select class="form-select w-auto" name="country" data-native aria-label="Krajina"><option value="">Všetky krajiny</option><option value="SK">Slovensko</option><option value="CZ">Česko</option><option value="AT">Rakúsko</option><option value="DE">Nemecko</option><option value="HU">Maďarsko</option><option value="PL">Poľsko</option><option value="GB">Veľká Británia</option><option value="US">USA</option></select>
          <button class="btn btn-outline-primary"><i class="bi bi-search"></i> Hľadať</button></form>
        <div class="small text-body-secondary mb-2">Katalóg: radio-browser.info (verejná databáza staníc).</div>
        <div id="radio-results"></div><div id="radio-now"></div>`;
      const list = await loadRadios();
      if (route.name !== 'radio') return;
      $('#radio-list', view).innerHTML = list.length ? `<div class="radio-grid">${list.map(r => `<div class="radio-card${S.radio && S.radio.id === r.id ? ' playing' : ''}" data-radio="${r.id}">
          <button class="radio-play" data-radio-play="${r.id}" aria-label="Prehrať ${esc(r.name)}"><i class="bi bi-broadcast"></i><i class="bi bi-play-fill rp-ico"></i></button>
          <div class="radio-meta"><div class="fw-semibold text-truncate">${esc(r.name)}</div><div class="small text-body-secondary text-truncate">${esc(r.genre || r.url.replace(/^https?:\/\//, ''))}</div></div>
          <div class="dropdown"><button class="btn btn-icon" data-bs-toggle="dropdown" aria-label="Možnosti"><i class="bi bi-three-dots-vertical"></i></button><ul class="dropdown-menu dropdown-menu-end shadow">
            <li><button class="dropdown-item" data-radio-edit="${r.id}"><i class="bi bi-pencil"></i> Upraviť</button></li>
            ${r.homepage ? `<li><a class="dropdown-item" href="${esc(r.homepage)}" target="_blank" rel="noopener"><i class="bi bi-box-arrow-up-right"></i> Web stanice</a></li>` : ''}
            <li><button class="dropdown-item text-danger" data-radio-del="${r.id}"><i class="bi bi-trash"></i> Odstrániť</button></li></ul></div></div>`).join('')}</div>`
        : '<div class="empty"><i class="bi bi-broadcast"></i><p>Zatiaľ nemáte žiadne rádio. Nájdite stanicu nižšie alebo pridajte adresu streamu.</p></div>';
      drawRadioNow();
      $('#radio-search', view).onsubmit = async (e) => {
        e.preventDefault();
        const out = $('#radio-results', view); out.innerHTML = '<div class="spinner-border spinner-border-sm"></div>';
        try {
          const r = await P.api('radio_search', undefined, { query: { q: e.target.q.value.trim(), country: e.target.country.value }, noQueue: true });
          RADIO.found = r.stations || [];
          out.innerHTML = RADIO.found.length ? `<div class="list-group">${RADIO.found.map((s, i) => `<div class="list-group-item d-flex align-items-center gap-2"><div class="flex-grow-1 overflow-hidden"><div class="fw-semibold text-truncate">${esc(s.name)}</div>
            <div class="small text-body-secondary text-truncate">${esc([s.country, s.codec, s.bitrate ? s.bitrate + ' kb/s' : '', s.genre].filter(Boolean).join(' · '))}</div></div>
            <button class="btn btn-sm btn-outline-primary" data-radio-found="${i}"><i class="bi bi-plus-lg"></i> Pridať</button></div>`).join('')}</div>` : '<div class="text-body-secondary small">Nič sa nenašlo.</div>';
        } catch (err) { out.innerHTML = `<div class="alert alert-warning small">${esc(err.message)}</div>`; }
      };
    },
    books(view) {
      viewTitle = 'Audioknihy';
      const list = S.tracks.filter(t => t.book).sort((a, b) => (b.pos ? 1 : 0) - (a.pos ? 1 : 0) || a.title.localeCompare(b.title, 'sk'));
      currentList = list;
      view.innerHTML = headerHtml({ title: 'Audioknihy a dlhé nahrávky', sub: list.length ? summary(list) : 'Skladby v režime audioknihy si pamätajú, kde ste skončili', actions: list.length ? playBtns() : '' })
        + '<div id="list"></div>';
      trackList($('#list', view), list, { context: 'Audioknihy', empty: '<div class="empty"><i class="bi bi-book"></i><p>V menu skladby (⋯) zvoľte „Audiokniha a záložky“ → „Režim audioknihy“. Prehrávač si potom pamätá pozíciu a môžete pridávať záložky a kapitoly.</p></div>' });
      $$('#list .track-row', view).forEach(row => {
        const t = T(+row.dataset.id); if (!t) return;
        const dur = t.duration || 0, p = t.pos || 0;
        if (dur) row.insertAdjacentHTML('beforeend', `<div class="book-prog" title="Vypočuté ${fmtTime(p)} z ${fmtTime(dur)}"><span style="width:${Math.min(100, p / dur * 100).toFixed(1)}%"></span></div>`);
      });
    },
    dupes(view, arg) {
      viewTitle = 'Duplicity';
      const strict = DUPES.strict;
      let groups = findDupes(strict);
      if (arg) { const id = +arg; groups = groups.filter(g => g.some(t => t.id === id)); }
      const plCount = (id) => S.playlists.filter(p => !p.shared && p.tracks.includes(id)).length;
      view.innerHTML = headerHtml({ title: arg ? 'Duplicity skladby' : 'Duplicitné skladby', sub: groups.length ? `${groups.length} ${plural(groups.length, 'skupina', 'skupiny', 'skupín')} · ${groups.reduce((a, g) => a + g.length - 1, 0)} navyše` : 'Žiadne duplicity',
        actions: `<div class="form-check form-switch d-inline-block me-2"><input class="form-check-input" type="checkbox" id="dupe-strict" ${strict ? 'checked' : ''}><label class="form-check-label small" for="dupe-strict">Aj rovnaká dĺžka (±3 s)</label></div>`
          + (groups.length > 1 ? '<button class="btn btn-primary btn-pill" data-action="dupes-all"><i class="bi bi-intersect"></i> Zlúčiť všetky podľa návrhu</button>' : '') + (arg ? ' <a class="btn btn-outline-secondary btn-pill" href="#dupes">Všetky duplicity</a>' : '') })
        + `<p class="small text-body-secondary">Zlúčením ostane vybraná skladba (<i class="bi bi-star-fill text-warning"></i> návrh: najlepšia kvalita). Playlisty, obľúbené, história, počet prehratí, poznámky, text piesne aj hodnotenie sa prenesú na ňu, ostatné kópie sa zmažú aj so súbormi.</p>`
        + (groups.length ? groups.map((g, gi) => { const best = dupeBest(g); return `<div class="card mb-3 dupe-group" data-g="${gi}"><div class="card-body">
          <div class="d-flex align-items-center gap-2 mb-2"><b class="text-truncate">${esc(g[0].title)}</b><span class="text-body-secondary small text-truncate">${esc(g[0].artist || '')}</span>
          <button class="btn btn-sm btn-primary ms-auto" data-dupe-merge="${gi}"><i class="bi bi-intersect"></i> Zlúčiť</button></div>
          ${g.map(t => `<label class="dupe-row"><input class="form-check-input" type="radio" name="keep-${gi}" value="${t.id}" ${t === best ? 'checked' : ''}>
            <span class="dupe-info"><span class="text-truncate">${t === best ? '<i class="bi bi-star-fill text-warning" title="Návrh"></i> ' : ''}${esc(t.album || 'bez albumu')}</span>
            <span class="small text-body-secondary">${esc(t.format.toUpperCase())} · ${Math.round(t.size * 8 / Math.max(1, t.duration) / 1000)} kb/s · ${fmtTime(t.duration)} · ${fmtBytes(t.size)} · ${t.plays}× · ${plCount(t.id)} pl.${t.rating ? ' · ' + starsHtml(t.rating) : ''}</span></span>
            <button type="button" class="btn btn-icon" data-dupe-play="${t.id}" aria-label="Prehrať"><i class="bi bi-play-fill"></i></button></label>`).join('')}
          </div></div>`; }).join('') : '<div class="empty"><i class="bi bi-check2-circle"></i><p>Žiadne duplicitné skladby sa nenašli.</p></div>');
      DUPES.groups = groups;
      $('#dupe-strict', view).onchange = (e) => { DUPES.strict = e.target.checked; render(); };
    },
    mix(view) {
      viewTitle = 'Tempo a mix';
      const src = MIX.src || 'lib';
      const pls = S.playlists.filter(p => p.tracks.length);
      const base = src === 'lib' ? S.tracks : src.startsWith('p:') ? ((S.playlists.find(p => p.id === +src.slice(2)) || { tracks: [] }).tracks.map(T).filter(Boolean)) : S.tracks;
      const measured = base.filter(t => t.bpm), missing = base.filter(t => !t.bpm && !t.foreign);
      const sorted = sortTracks(measured, MIX.sort || 'bpm');
      currentList = sorted;
      view.innerHTML = headerHtml({ title: 'Tempo, tónina a plynulý mix', sub: `${measured.length} z ${base.length} skladieb zmeraných`,
        actions: `<select class="form-select form-select-sm w-auto" id="mix-src" data-native aria-label="Zdroj"><option value="lib">Celá knižnica</option>${pls.map(p => `<option value="p:${p.id}"${src === 'p:' + p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
          ${missing.length ? `<button class="btn btn-outline-primary btn-pill" data-action="mix-measure"><i class="bi bi-speedometer"></i> Zmerať ${missing.length}</button>` : ''}
          ${measured.length > 1 ? '<button class="btn btn-primary btn-pill" data-action="mix-play"><i class="bi bi-shuffle"></i> Plynulý mix</button>' : ''}` })
        + `<div id="mix-prog" class="mb-2"></div>
        <p class="small text-body-secondary">Tempo a tónina sa merajú v prehliadači (nič sa neposiela von). „Plynulý mix“ zoradí skladby tak, aby nasledovali podobné tempá a harmonicky príbuzné tóniny (Camelot), a pri prechode ich prelína${S.prefs.xfade ? ` (${S.prefs.xfade} s)` : ' – zapnite si prelínanie'}. Tóniny: číslo = poloha na kruhu, A = mol, B = dur.</p>
        <div class="d-flex gap-2 align-items-center mb-2 small">Zoradiť: <select class="form-select form-select-sm w-auto" id="mix-sort" data-native><option value="bpm">Tempo</option><option value="key"${MIX.sort === 'key' ? ' selected' : ''}>Tónina</option></select></div>
        <div id="list"></div>`;
      trackList($('#list', view), sorted, { context: 'Tempo a mix', empty: '<div class="empty"><i class="bi bi-speedometer"></i><p>Zatiaľ nie sú zmerané žiadne skladby. Kliknite na „Zmerať“.</p></div>' });
      $$('#list .track-row', view).forEach(row => {
        const t = T(+row.dataset.id); if (!t || !t.bpm) return;
        const d = row.querySelector('.tr-dur');
        if (d) d.insertAdjacentHTML('beforebegin', `<span class="tr-bpm" title="${esc(keyName(t.key) || 'tónina neurčená')}"><b>${Math.round(t.bpm)}</b> BPM${t.key ? ` · <span class="key-chip">${esc(t.key)}</span>` : ''}</span>`);
      });
      $('#mix-src', view).onchange = (e) => { MIX.src = e.target.value; render(); };
      $('#mix-sort', view).onchange = (e) => { MIX.sort = e.target.value; render(); };
      MIX.base = base;
    },
    async year(view, arg) {
      const y = +arg || new Date().getFullYear();
      viewTitle = 'Rok ' + y;
      view.innerHTML = headerHtml({ title: 'Váš rok v hudbe ' + y, sub: 'Čo ste počúvali najviac' }) + '<div id="year-body"><div class="text-center py-5"><div class="spinner-border"></div></div></div>';
      let r;
      try { r = await P.api('year_recap', undefined, { query: { year: y } }); } catch (e) { $('#year-body', view).innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
      if (route.name !== 'year') return;
      renderYear($('#year-body', view), r);
    },
    remote(view) {
      viewTitle = 'Diaľkové ovládanie';
      view.innerHTML = headerHtml({ title: 'Diaľkové ovládanie', sub: 'Hudba hrá na jednom zariadení (napr. počítač), druhé (napr. mobil) ju ovláda' })
        + `<div class="row g-3"><div class="col-lg-7"><div class="card"><div class="card-body">
          <h2 class="h5"><i class="bi bi-phone"></i> Ovládať prehrávač</h2>
          <div id="remote-devs" class="d-flex flex-wrap gap-2 mb-3"><div class="spinner-border spinner-border-sm"></div></div>
          <div id="remote-ctl"></div>
          <h3 class="h6 mt-3">Pustiť skladbu na prehrávači</h3>
          <input class="form-control form-control-sm" id="rem-q" placeholder="Hľadať v knižnici…" autocomplete="off" aria-label="Hľadať skladbu">
          <div class="list-group mt-2" id="rem-results"></div>
        </div></div></div>
        <div class="col-lg-5"><div class="card"><div class="card-body">
          <h2 class="h5"><i class="bi bi-pc-display"></i> Toto zariadenie ako prehrávač</h2>
          <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="rem-on" ${REM.on ? 'checked' : ''}><label class="form-check-label" for="rem-on">Povoliť ovládanie z iných zariadení</label></div>
          <label class="small w-100 mt-2">Názov zariadenia<input class="form-control form-control-sm" id="rem-name" value="${esc(remName())}" placeholder="${esc(defaultDevName())}"></label>
          <p class="small text-body-secondary mt-2 mb-0">Ovládať ho môžete len vy – z iného zariadenia prihláseného do rovnakého účtu. Nechajte túto stránku (alebo prehrávač) otvorenú; stav sa posiela každé 2 sekundy.</p>
        </div></div></div></div>`;
      $('#rem-on', view).onchange = (e) => { setRemoteOn(e.target.checked); P.toast(e.target.checked ? 'Toto zariadenie sa dá ovládať z iných' : 'Ovládanie vypnuté'); };
      $('#rem-name', view).onchange = (e) => { try { localStorage.setItem('player.remote.name', e.target.value.trim()); } catch (er) { /* ignore */ } };
      $('#rem-q', view).oninput = (e) => {
        const q = norm(e.target.value.trim());
        $('#rem-results', view).innerHTML = q.length < 2 ? '' : S.tracks.filter(t => norm(t.title + ' ' + t.artist + ' ' + t.album).includes(q)).slice(0, 25)
          .map(t => `<button class="list-group-item list-group-item-action d-flex align-items-center gap-2" data-rem-play="${t.id}"><i class="bi bi-play-circle"></i><span class="text-truncate"><b>${esc(t.title)}</b> <span class="small text-body-secondary">${esc(t.artist || '')}</span></span></button>`).join('');
      };
      remPoll();
    },
  });
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-action]'), act = a && a.dataset.action;
    if (act === 'radio-add') { radioEdit(null); return; }
    if (act === 'radio-stop') { stopRadio(); render(); return; }
    if (act === 'mix-measure') { analyzeBpm(MIX.base.filter(t => !t.bpm)); return; }
    if (act === 'mix-play') {
      const mix = buildMix(MIX.base, current() && current().bpm ? current().id : 0);
      if (!mix.length) return;
      playList(mix.map(t => t.id), 0, 'Plynulý mix');
      if (!S.prefs.xfade) { setPref('xfade', 6); P.toast('Plynulý mix – zapnuté prelínanie 6 s (zmeníte v Nastaveniach)', 'secondary', 5000); }
      return;
    }
    if (act === 'dupes-all') {
      const gs = DUPES.groups; if (!gs.length) return;
      if (!await confirmDlg('Zlúčiť všetky duplicity?', `${gs.length} skupín – v každej ostane navrhnutá skladba, ostatné sa zmažú (aj súbory).`, 'Zlúčiť')) return;
      let n = 0; for (const g of gs) { try { n += await mergeGroup(dupeBest(g).id, g.map(t => t.id)); } catch (er) { /* ďalšia */ } }
      await reloadTracks(); await reloadPlaylists(); render(); P.toast(`Zlúčené – odstránených kópií: ${n}`, 'success');
      return;
    }
    const mg = e.target.closest('[data-dupe-merge]');
    if (mg) {
      const gi = +mg.dataset.dupeMerge, g = DUPES.groups[gi]; if (!g) return;
      const keep = +($(`input[name="keep-${gi}"]:checked`) || {}).value;
      if (!keep || !await confirmDlg('Zlúčiť skladby?', `Ostane 1 skladba, ${g.length - 1} ${plural(g.length - 1, 'kópia sa zmaže', 'kópie sa zmažú', 'kópií sa zmaže')} aj so súbormi.`, 'Zlúčiť')) return;
      try { const n = await mergeGroup(keep, g.map(t => t.id)); await reloadTracks(); await reloadPlaylists(); render(); P.toast(`Zlúčené (${n})`, 'success'); } catch (er) { P.toast(er.message, 'danger'); }
      return;
    }
    const dp = e.target.closest('[data-dupe-play]'); if (dp) { e.preventDefault(); playList([+dp.dataset.dupePlay], 0, 'Duplicity'); return; }
    const rp = e.target.closest('[data-radio-play]');
    if (rp) { const r = (RADIO.list || []).find(x => x.id === +rp.dataset.radioPlay); if (r) { if (S.radio && S.radio.id === r.id) toggle(); else playRadio(r); } return; }
    const re = e.target.closest('[data-radio-edit]'); if (re) { radioEdit((RADIO.list || []).find(x => x.id === +re.dataset.radioEdit)); return; }
    const rd = e.target.closest('[data-radio-del]');
    if (rd) { const r = (RADIO.list || []).find(x => x.id === +rd.dataset.radioDel); if (r && await confirmDlg('Odstrániť rádio?', r.name, 'Odstrániť')) { if (S.radio && S.radio.id === r.id) stopRadio(); await P.api('radio_delete', { id: r.id }, { noQueue: true }); await loadRadios(true); render(); } return; }
    const rf = e.target.closest('[data-radio-found]');
    if (rf) {
      const s = (RADIO.found || [])[+rf.dataset.radioFound]; if (!s) return;
      rf.disabled = true;
      try { await P.api('radio_save', { name: s.name, url: s.url, genre: s.genre, homepage: s.homepage }, { noQueue: true }); await loadRadios(true); P.toast('Pridané: ' + s.name, 'success'); render(); }
      catch (er) { rf.disabled = false; P.toast(er.message, 'danger', 6000); }
    }
  });

  // ------------------------------------------------------------------ ročný prehľad
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Máj', 'Jún', 'Júl', 'Aug', 'Sep', 'Okt', 'Nov', 'Dec'];
  function renderYear(box, r) {
    const tt = r.totals || {};
    const years = (r.years || []).length > 1 ? `<div class="stats-filter mb-3">${r.years.map(y => `<a class="btn btn-sm btn-pill ${y === r.year ? 'btn-primary' : 'btn-outline-secondary'}" href="#year/${y}">${y}</a>`).join('')}</div>` : '';
    if (!tt.plays) { box.innerHTML = years + `<div class="empty"><i class="bi bi-calendar3"></i><p>V roku ${r.year} zatiaľ nie je nič vypočuté.</p></div>`; return; }
    const hours = Math.round(tt.secs / 3600), topT = (r.topTracks || []).map(x => ({ ...x, t: T(x.id) })).filter(x => x.t);
    const tile = (v, l, ico) => `<div class="year-tile"><i class="bi ${ico}"></i><div class="year-num">${v}</div><div class="small text-body-secondary">${l}</div></div>`;
    const bestMonth = r.months.reduce((b, m, i) => m.s > r.months[b].s ? i : b, 0);
    const top1 = topT[0], art1 = (r.topArtists || [])[0];
    box.innerHTML = years + `<div class="year-hero">
        <div class="year-big">${hours >= 1 ? hours.toLocaleString('sk-SK') + ' h' : Math.round(tt.secs / 60) + ' min'}</div>
        <div>hudby za rok ${r.year} – to je ${tt.plays.toLocaleString('sk-SK')} prehratí${tt.days ? ` počas ${tt.days} ${plural(tt.days, 'dňa', 'dní', 'dní')}` : ''}.</div>
        ${top1 ? `<div class="mt-2">Skladba roka: <b>${esc(top1.t.title)}</b>${top1.t.artist ? ' – ' + esc(top1.t.artist) : ''} (${top1.c}×)</div>` : ''}
        ${art1 ? `<div>Interpret roka: <b>${esc(art1.k)}</b> (${art1.c}× · ${fmtHours(art1.s)})</div>` : ''}
      </div>
      <div class="year-tiles">${tile(tt.tracks, 'rôznych skladieb', 'bi-music-note')}${tile(tt.artists, 'interpretov', 'bi-person')}${tile(tt.streak, 'dní v kuse (najdlhšia séria)', 'bi-fire')}${tile(tt.added, 'nových skladieb v knižnici', 'bi-cloud-arrow-up')}
        ${r.busiestDay ? tile(new Date(r.busiestDay.d).toLocaleDateString('sk-SK', { day: 'numeric', month: 'long' }), `najhudobnejší deň (${fmtHours(r.busiestDay.s)})`, 'bi-calendar-heart') : ''}
        ${r.topHour !== null ? tile(r.topHour + ':00', 'najčastejšia hodina', 'bi-clock') : ''}${tile(MONTHS[bestMonth], 'najsilnejší mesiac', 'bi-graph-up-arrow')}</div>
      <div class="card stats-card mt-3"><div class="card-body"><h2 class="h6">Hodiny po mesiacoch</h2>${barChart(r.months.map((m, i) => ({ v: Math.round(m.s / 360) / 10, label: MONTHS[i], tip: `${MONTHS[i]}: ${fmtHours(m.s)} · ${m.c} prehratí` })), { height: 170, unit: ' h', width: 640 })}</div></div>
      <div class="row g-3 mt-1">
        <div class="col-lg-6"><div class="card stats-card h-100"><div class="card-body"><h2 class="h6">Top skladby</h2><ol class="year-list">${topT.map(x => `<li><a href="#" data-year-play="${x.id}"><b>${esc(x.t.title)}</b></a> <span class="text-body-secondary small">${esc(x.t.artist || '')} · ${x.c}×</span></li>`).join('')}</ol>
          ${topT.length ? '<button class="btn btn-sm btn-outline-primary btn-pill" data-action="year-play"><i class="bi bi-play-fill"></i> Prehrať top skladby</button> <button class="btn btn-sm btn-outline-secondary btn-pill" data-action="year-save"><i class="bi bi-save"></i> Uložiť ako playlist</button>' : ''}</div></div></div>
        <div class="col-lg-6"><div class="card stats-card h-100"><div class="card-body"><h2 class="h6">Top interpreti</h2><ol class="year-list">${(r.topArtists || []).map(x => `<li><a href="#artist/${encodeURIComponent(x.k)}"><b>${esc(x.k)}</b></a> <span class="text-body-secondary small">${x.c}× · ${fmtHours(x.s)}</span></li>`).join('')}</ol></div></div></div>
        <div class="col-lg-6"><div class="card stats-card h-100"><div class="card-body"><h2 class="h6">Top albumy</h2><ol class="year-list">${(r.topAlbums || []).map(x => `<li>${esc(x.k)} <span class="text-body-secondary small">${x.c}×</span></li>`).join('')}</ol></div></div></div>
        <div class="col-lg-6"><div class="card stats-card h-100"><div class="card-body"><h2 class="h6">Žánre</h2><ol class="year-list">${(r.topGenres || []).map(x => `<li>${esc(x.k)} <span class="text-body-secondary small">${x.c}× · ${fmtHours(x.s)}</span></li>`).join('') || '<li class="text-body-secondary">Skladby nemajú vyplnený žáner.</li>'}</ol></div></div></div>
      </div>
      ${r.first ? `<p class="small text-body-secondary mt-3">Prvá skladba roka: ${esc(r.first.title)} – ${esc(r.first.artist || '')} (${new Date(r.first.at.replace(' ', 'T')).toLocaleString('sk-SK')})</p>` : ''}`;
    bindChartTips(box);
    YEAR.top = topT.map(x => x.id); YEAR.y = r.year;
  }
  const YEAR = { top: [], y: 0 };
  document.addEventListener('click', async (e) => {
    const yp = e.target.closest('[data-year-play]'); if (yp) { e.preventDefault(); playList(YEAR.top, YEAR.top.indexOf(+yp.dataset.yearPlay), 'Top ' + YEAR.y); return; }
    const a = e.target.closest('[data-action="year-play"], [data-action="year-save"]'); if (!a) return;
    if (a.dataset.action === 'year-play') { playList(YEAR.top, 0, 'Top ' + YEAR.y); return; }
    await P.api('playlist_create', { name: 'Top ' + YEAR.y, track_ids: YEAR.top }); await reloadPlaylists(); P.toast(`Playlist „Top ${YEAR.y}“ vytvorený`, 'success');
  });

  // ------------------------------------------------------------------ štatistiky počúvania
  const STATS = { days: 30 };
  try { STATS.days = +(localStorage.getItem('player.statsDays') ?? 30); } catch (e) { /* ignore */ }
  const fmtHours = (sec) => sec >= 3600 ? (sec / 3600).toFixed(sec >= 36000 ? 0 : 1).replace('.', ',') + ' h' : Math.round(sec / 60) + ' min';
  const DOW = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'];
  /** Stĺpcový graf (jedna séria): tenké stĺpce so zaobleným vrchom, nenápadná mriežka, popis pri prejdení myšou. */
  function barChart(items, { height = 160, labelEvery = 1, unit = '', width = 600 } = {}) {
    const W = Math.max(200, width), H = height, pad = { l: 30, r: 6, t: 10, b: 22 };
    const max = Math.max(1, ...items.map(x => x.v));
    const nice = max <= 4 ? max : Math.ceil(max / 4) * 4;
    const n = items.length, cw = (W - pad.l - pad.r) / n, bw = Math.max(2, cw - 2);
    const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / nice);
    const base = y(0);
    const bar = (x, top, w) => { const h = base - top; if (h <= 0) return ''; const rr = Math.min(4, w / 2, h); return `M${x},${base}V${top + rr}Q${x},${top} ${x + rr},${top}H${x + w - rr}Q${x + w},${top} ${x + w},${top + rr}V${base}Z`; };
    const ticks = [0, nice / 2, nice].filter((v, i, a) => a.indexOf(v) === i);
    return `<div class="chart-wrap"><svg class="bar-chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Graf">
      ${ticks.map(v => `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`).join('')}
      ${items.map((it, i) => { const x = pad.l + i * cw + (cw - bw) / 2; return `<path class="bar" d="${bar(x, y(it.v), bw)}"/>`
        + `<rect class="hit" x="${pad.l + i * cw}" y="${pad.t}" width="${cw}" height="${H - pad.t - pad.b}" data-tip="${esc(it.tip || (it.label + ': ' + it.v + unit))}"/>`
        + (i % labelEvery === 0 ? `<text class="axis" x="${pad.l + i * cw + cw / 2}" y="${H - 6}" text-anchor="middle">${esc(it.label)}</text>` : ''); }).join('')}
    </svg><div class="chart-tip" hidden></div></div>`;
  }
  function bindChartTips(root) {
    $$('.chart-wrap', root).forEach(w => {
      const tip = $('.chart-tip', w);
      const show = (e) => {
        const h = e.target.closest('.hit'); if (!h) { tip.hidden = true; $$('.hit.on', w).forEach(x => x.classList.remove('on')); return; }
        $$('.hit.on', w).forEach(x => x.classList.remove('on')); h.classList.add('on');
        tip.textContent = h.dataset.tip; tip.hidden = false;
        const r = w.getBoundingClientRect(), hr = h.getBoundingClientRect();
        tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, hr.left - r.left + hr.width / 2 - tip.offsetWidth / 2)) + 'px';
      };
      w.addEventListener('pointermove', show); w.addEventListener('pointerdown', show);
      w.addEventListener('pointerleave', () => { tip.hidden = true; $$('.hit.on', w).forEach(x => x.classList.remove('on')); });
    });
  }
  function rankList(rows, label, opts = {}) {
    if (!rows.length) return '<div class="small text-body-secondary">Zatiaľ nič.</div>';
    const max = Math.max(...rows.map(r => +r.c));
    return '<ol class="rank-list">' + rows.map((r, i) => `<li${opts.play ? ` data-rank-play="${esc(opts.play(r))}"` : ''}>
      <span class="rk-no">${i + 1}</span><span class="rk-main">${opts.html ? opts.html(r) : esc(label(r))}<span class="rk-bar" style="width:${Math.max(3, r.c / max * 100)}%"></span></span>
      <span class="rk-val">${r.c}×</span></li>`).join('') + '</ol>';
  }
  function renderStats(box, r) {
    const T0 = r.totals;
    if (!T0.plays) { box.innerHTML = '<div class="empty"><i class="bi bi-graph-up"></i><p>V tomto období ste ešte nič nepočúvali. Skladba sa započíta po 30 sekundách hrania.</p></div>'; return; }
    // dni bez počúvania doplníme nulou
    const map = new Map(r.perDay.map(d => [d.d, d]));
    const span = Math.min(r.span || 30, 365);
    const daysArr = [];
    for (let i = span - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000); const k = d.toISOString().slice(0, 10); const x = map.get(k); daysArr.push({ k, d, c: x ? x.c : 0, s: x ? x.s : 0 }); }
    let daily = daysArr.map(x => ({ label: x.d.getDate() + '.', v: x.c, tip: `${x.d.toLocaleDateString('sk-SK', { weekday: 'short', day: 'numeric', month: 'numeric' })}: ${x.c}× · ${fmtHours(x.s)}` }));
    let dailyTitle = 'Prehratia po dňoch';
    if (span > 92) {
      // pri dlhom období po týždňoch
      const weeks = [];
      for (let i = 0; i < daysArr.length; i += 7) { const ch = daysArr.slice(i, i + 7); weeks.push({ label: ch[0].d.getDate() + '.' + (ch[0].d.getMonth() + 1) + '.', v: ch.reduce((a, b) => a + b.c, 0), tip: `Týždeň od ${ch[0].d.toLocaleDateString('sk-SK')}: ${ch.reduce((a, b) => a + b.c, 0)}× · ${fmtHours(ch.reduce((a, b) => a + b.s, 0))}` }); }
      daily = weeks; dailyTitle = 'Prehratia po týždňoch';
    }
    const hours = Array.from({ length: 24 }, (_, h) => ({ label: String(h), v: +(r.perHour[h] || 0), tip: `${h}:00 – ${h}:59: ${r.perHour[h] || 0}×` }));
    const dows = DOW.map((l, i) => ({ label: l, v: +(r.perDow[i] || 0) }));
    const peakH = hours.reduce((a, b) => b.v > a.v ? b : a, hours[0]);
    const tiles = [['Prehratí', T0.plays], ['Čas počúvania', fmtHours(T0.secs)], ['Rôznych skladieb', T0.tracks], ['Interpretov', T0.artists], ['Dní s hudbou', T0.days], ['Najčastejšie o', peakH.v ? peakH.label + ':00' : '–']];
    const trackHtml = (x) => { const t = T(+x.k); return t ? `<span class="text-truncate d-block">${esc(t.title)}${t.artist ? `<small class="text-body-secondary"> · ${esc(t.artist)}</small>` : ''}</span>` : '<span class="text-body-secondary">(zmazaná skladba)</span>'; };
    box.innerHTML = `<div class="stat-tiles">${tiles.map(([l, v]) => `<div class="stat-tile"><div class="v">${esc(String(v))}</div><div class="l">${l}</div></div>`).join('')}</div>
      <div class="card mt-3"><div class="card-body"><h2 class="h6">${dailyTitle}</h2><div class="chart-slot" data-chart="daily"></div>
        <details class="small mt-1"><summary class="text-body-secondary">Zobraziť ako tabuľku</summary><table class="table table-sm mt-2"><thead><tr><th>Obdobie</th><th class="text-end">Prehratí</th></tr></thead><tbody>${daily.filter(x => x.v).map(x => `<tr><td>${esc(x.tip.split(':')[0])}</td><td class="text-end">${x.v}</td></tr>`).join('')}</tbody></table></details></div></div>
      <div class="row g-3 mt-0">
        <div class="col-lg-8"><div class="card h-100"><div class="card-body"><h2 class="h6">Počas dňa</h2><div class="chart-slot" data-chart="hours"></div></div></div></div>
        <div class="col-lg-4"><div class="card h-100"><div class="card-body"><h2 class="h6">Dni v týždni</h2><div class="chart-slot" data-chart="dows"></div></div></div></div>
      </div>
      <div class="row g-3 mt-0">
        <div class="col-lg-6"><div class="card h-100"><div class="card-body"><h2 class="h6"><i class="bi bi-music-note"></i> Top skladby</h2>${rankList(r.topTracks, null, { html: trackHtml, play: (x) => 'track:' + x.k })}</div></div></div>
        <div class="col-lg-6"><div class="card h-100"><div class="card-body"><h2 class="h6"><i class="bi bi-person-video2"></i> Top interpreti</h2>${rankList(r.topArtists, (x) => x.k || 'Neznámy interpret', { play: (x) => 'artist:' + x.k })}</div></div></div>
        <div class="col-lg-6"><div class="card h-100"><div class="card-body"><h2 class="h6"><i class="bi bi-disc"></i> Top albumy</h2>${rankList(r.topAlbums.filter(x => !String(x.k).startsWith(' · ')), (x) => String(x.k).replace(/ · $/, ''))}</div></div></div>
        <div class="col-lg-6"><div class="card h-100"><div class="card-body"><h2 class="h6"><i class="bi bi-tags"></i> Top žánre</h2>${rankList(r.topGenres.filter(x => x.k), (x) => x.k)}</div></div></div>
      </div>`;
    const charts = {
      daily: (w) => barChart(daily, { width: w, labelEvery: Math.ceil(daily.length / Math.max(4, Math.floor(w / 60))), unit: '×' }),
      hours: (w) => barChart(hours, { width: w, height: 130, labelEvery: w < 400 ? 6 : 3, unit: '×' }),
      dows: (w) => barChart(dows, { width: w, height: 130, unit: '×' })
    };
    const draw = () => { $$('.chart-slot', box).forEach(sl => { sl.innerHTML = charts[sl.dataset.chart](sl.clientWidth); }); bindChartTips(box); };
    draw();
    if (window.ResizeObserver) { let last = box.clientWidth; const ro = new ResizeObserver(() => { if (!box.isConnected) { ro.disconnect(); return; } if (Math.abs(box.clientWidth - last) > 20) { last = box.clientWidth; draw(); } }); ro.observe(box); }
    $$('[data-rank-play]', box).forEach(li => li.addEventListener('click', () => {
      const [type, ...rest] = li.dataset.rankPlay.split(':'); const val = rest.join(':');
      if (type === 'track') { const t = T(+val); if (t) switchGuard(t.id, () => playList([t.id], 0, 'Štatistiky', true)); }
      else location.hash = '#artist/' + encodeURIComponent(val);
    }));
  }

  function renderSearch(view, q) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const match = (t) => { const h = norm([t.title, t.artist, t.album, t.genre, t.year].join(' ')); return words.every(w => h.includes(w)); };
    const list = sortTracks(S.tracks.filter(match), 'artist');
    const arts = artists().filter(a => words.every(w => norm(a.name).includes(w))).slice(0, 12);
    const albs = albums().filter(a => words.every(w => norm(a.name + ' ' + a.artist).includes(w))).slice(0, 12);
    viewTitle = 'Hľadanie: ' + q; currentList = list;
    view.innerHTML = headerHtml({ kicker: 'Výsledky hľadania', title: q, sub: summary(list), actions: list.length ? playBtns() : '' })
      + (arts.length ? '<h2 class="section-title">Interpreti</h2>' + gridHtml(arts.map(a => ({ href: '#artist/' + encodeURIComponent(a.name), img: coverUrl(a.cover), title: a.name || 'Neznámy interpret', sub: a.tracks.length + ' skl.', play: 'artist:' + a.name, round: true }))) : '')
      + (albs.length ? '<h2 class="section-title">Albumy</h2>' + gridHtml(albs.map(a => ({ href: '#album/' + encodeURIComponent(a.key), img: coverUrl(a.cover), title: a.name, sub: a.artist, play: 'album:' + a.key }))) : '')
      + '<h2 class="section-title">Skladby</h2><div id="list"></div>';
    trackList($('#list', view), list, { context: 'Hľadanie', empty: '<div class="empty">Nič sa nenašlo.</div>' });
  }

  function groupTracks(spec) {
    const i = spec.indexOf(':'); const type = spec.slice(0, i), val = spec.slice(i + 1);
    if (type === 'artist') return [sortTracks(S.tracks.filter(t => norm(t.artist) === norm(val)), 'album'), val || 'Neznámy interpret'];
    if (type === 'album') { const a = albums().find(x => x.key === val); return [a ? a.tracks : [], a ? a.name : '']; }
    if (type === 'genre') return [sortTracks(S.tracks.filter(t => norm(t.genre) === norm(val)), 'artist'), val];
    if (type === 'playlist') { const p = S.playlists.find(x => x.id === +val); return [p ? p.tracks.map(T).filter(Boolean) : [], p ? p.name : '']; }
    if (type === 'folder') { const f = folders().find(x => x.id === val); return [f ? folderTracks(val) : [], f ? f.name : '']; }
    if (type === 'smart') { const sp = smartLists().find(x => x.id === val); return [sp ? smartTracks(sp) : [], sp ? sp.name : '']; }
    return [[], ''];
  }

  // ------------------------------------------------------------------ farby a vizualizácia
  const ACCENTS = [['violet', 'Fialová', '#7c5cff'], ['blue', 'Modrá', '#3b82f6'], ['teal', 'Tyrkysová', '#14b8a6'], ['green', 'Zelená', '#22c55e'],
    ['orange', 'Oranžová', '#f97316'], ['red', 'Červená', '#ef4444'], ['pink', 'Ružová', '#ec4899'], ['gold', 'Zlatá', '#eab308']];
  const schemeOptions = () => Object.entries(window.PlayerAudio ? window.PlayerAudio.SCHEMES : {}).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('');
  const AN_PRESETS = {
    'Klasické stĺpce': { style: 'bars', bars: 48, colors: 'accent', smooth: 0.75, peaks: true, gap: 2, scale: 'log' },
    'Retro LED': { style: 'led', bars: 32, colors: 'classic', smooth: 0.6, peaks: true, gap: 3, scale: 'log' },
    'Zrkadlo neón': { style: 'mirror', bars: 64, colors: 'neon', smooth: 0.8, peaks: false, gap: 2, scale: 'log' },
    'Ohnivý kruh': { style: 'circle', bars: 96, colors: 'fire', smooth: 0.7, peaks: false, gap: 0, scale: 'log' },
    'Hladká vlna': { style: 'area', bars: 96, colors: 'ice', smooth: 0.85, peaks: false, gap: 0, scale: 'log' },
    'Osciloskop': { style: 'wave', bars: 64, colors: 'rainbow', smooth: 0.5, peaks: false, gap: 0, scale: 'linear' },
    'Dúha hustá': { style: 'bars', bars: 128, colors: 'rainbow', smooth: 0.7, peaks: true, gap: 1, scale: 'log' }
  };

  function renderVisualizer(view) {
    viewTitle = 'Vizualizácia';
    const t = current();
    const supported = Engine && Engine.supported();
    view.innerHTML = headerHtml({ title: 'Vizualizácia', sub: t ? esc(t.title) + (t.artist ? ' – ' + esc(t.artist) : '') : 'Spustite skladbu a uvidíte analyzátor v akcii',
      actions: `<button class="btn btn-primary btn-pill" data-action="toggle"><i class="bi bi-play-fill"></i> Prehrať / pauza</button>
        <button class="btn btn-outline-secondary btn-pill" id="vis-full"><i class="bi bi-arrows-fullscreen"></i> Celá obrazovka</button>` }) + `
      ${supported ? '' : '<div class="alert alert-warning">Tento prehliadač nepodporuje Web Audio, analyzátor nebude fungovať.</div>'}
      <div class="vis-stage" id="vis-stage">
        <canvas class="vis-big" data-vis="spec"></canvas>
        <canvas class="vis-vu-big vis-vu" data-vis="vu" data-orient="v"></canvas>
      </div>
      <div class="row g-3 mt-1">
        <div class="col-lg-8"><div class="card"><div class="card-body">
          <h2 class="h5"><i class="bi bi-bar-chart-steps"></i> Grafický analyzátor</h2>
          <div class="mb-3 d-flex flex-wrap gap-2">${Object.keys(AN_PRESETS).map(n => `<button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-an-preset="${esc(n)}">${esc(n)}</button>`).join('')}</div>
          <div class="row g-3">
            <div class="col-sm-6"><label class="small w-100">Štýl<select class="form-select" data-pref="an.style">
              <option value="bars">Stĺpce</option><option value="led">LED segmenty</option><option value="mirror">Zrkadlové stĺpce</option>
              <option value="line">Krivka</option><option value="area">Vyplnená vlna</option><option value="circle">Kruh</option><option value="wave">Osciloskop</option></select></label></div>
            <div class="col-sm-6"><label class="small w-100">Farby<select class="form-select" data-pref="an.colors">${schemeOptions()}</select></label></div>
            <div class="col-sm-6"><label class="small w-100">Počet pásiem: <b id="o-bars"></b><input type="range" class="form-range" min="8" max="160" step="4" data-pref="an.bars" data-out="#o-bars"></label></div>
            <div class="col-sm-6"><label class="small w-100">Citlivosť: <b id="o-sens"></b><input type="range" class="form-range" min="0" max="100" step="1" data-pref="an.sens" data-out="#o-sens"></label></div>
            <div class="col-sm-6"><label class="small w-100">Plynulosť: <b id="o-smooth"></b><input type="range" class="form-range" min="0" max="0.95" step="0.05" data-pref="an.smooth" data-out="#o-smooth" data-fmt="pct"></label></div>
            <div class="col-sm-6"><label class="small w-100">Medzera medzi stĺpcami: <b id="o-gap"></b><input type="range" class="form-range" min="0" max="8" step="1" data-pref="an.gap" data-out="#o-gap"></label></div>
            <div class="col-sm-6"><label class="small w-100">Frekvenčná stupnica<select class="form-select" data-pref="an.scale"><option value="log">Logaritmická (ako ucho)</option><option value="linear">Lineárna</option></select></label></div>
            <div class="col-sm-6 d-flex flex-column justify-content-end gap-1">
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="an-peaks" data-pref="an.peaks"><label class="form-check-label" for="an-peaks">Padajúce špičky</label></div>
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="an-list" data-pref="an.list"><label class="form-check-label" for="an-list">Zobraziť nad zoznamom skladieb</label></div>
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="an-np" data-pref="an.np"><label class="form-check-label" for="an-np">Zobraziť aj v prehrávači</label></div>
            </div>
          </div>
        </div></div></div>
        <div class="col-lg-4"><div class="card h-100"><div class="card-body">
          <h2 class="h5"><i class="bi bi-speedometer"></i> VU meter</h2>
          <label class="small w-100 mb-2">Štýl<select class="form-select" data-pref="vu"><option value="off">Vypnutý</option><option value="led">LED</option><option value="bar">Plynulý pás</option><option value="needle">Ručičkový (analógový)</option></select></label>
          <label class="small w-100 mb-2">Farby<select class="form-select" data-pref="vuColors">${schemeOptions()}</select></label>
          <p class="small text-body-secondary mb-0">VU meter ukazuje hlasitosť ľavého (L) a pravého (P) kanála. Zvislý VU meter je vedľa analyzátora nad zoznamom skladieb a malý aj v spodnej lište prehrávača.</p>
          <p class="small text-body-secondary mt-2 mb-0">Na iPhone môže zapnutý analyzátor alebo VU meter obmedziť prehrávanie pri zamknutej obrazovke.</p>
        </div></div></div>
      </div>`;
    bindPrefs(view);
    $$('[data-an-preset]', view).forEach(b => b.addEventListener('click', () => {
      Object.assign(S.prefs.an, AN_PRESETS[b.dataset.anPreset]);
      savePrefs(); applyPrefs(); renderVisualizer(view);
    }));
    $('#vis-full', view).addEventListener('click', () => {
      const st = $('#vis-stage', view);
      if (document.fullscreenElement) document.exitFullscreen();
      else if (st.requestFullscreen) st.requestFullscreen().catch(() => P.toast('Celá obrazovka nie je dostupná'));
      else P.toast('Celá obrazovka nie je v tomto prehliadači dostupná');
    });
    ensureEq();
    if (window.PlayerAudio) window.PlayerAudio.kick();
  }

  // ------------------------------------------------------------------ poznámky ku skladbám
  const NOTE = { track: null, dirty: false, timer: null, saving: null };
  const noteEd = $('#note-editor');
  const noteStatus = (txt) => { $('#note-status').textContent = txt; };
  /** Poznámky k hranej a k nasledujúcej skladbe – zobrazia sa hneď pod analyzátorom (alebo vpravo) a v celoobrazovkovom prehrávači. */
  const noteCache = new Map(); // id -> HTML (prázdny reťazec = bez poznámky)
  const notePending = new Map();
  let npShowNote = true;
  let dockNoteCollapsed = false;
  try { dockNoteCollapsed = localStorage.getItem('player.dockNote') === '0'; } catch (e) { /* ignore */ }
  const NOTE_UI = { tab: 'cur', manual: false, trackId: 0, nearEnd: false, lastId: 0 };
  function loadNote(id) {
    if (id < 0) return Promise.resolve('');
    if (noteCache.has(id)) return Promise.resolve(noteCache.get(id));
    if (notePending.has(id)) return notePending.get(id);
    const pr = P.api('note_get', undefined, { query: { id } })
      .then(({ note }) => { noteCache.set(id, note.content || ''); return note.content || ''; })
      .catch(() => '')
      .finally(() => notePending.delete(id));
    notePending.set(id, pr);
    return pr;
  }
  /**
   * Ktorá skladba bude hrať ako ďalšia (bez zmeny fronty). Zohľadní aj „Po tejto skladbe“ a „Keď dohrá fronta“ –
   * pokračovanie (knižnica, podobné, náhodné…) sa vyberie vopred, aby bolo vidieť poznámku nasledujúcej skladby.
   */
  function peekNext() {
    if (!S.queue.length || S.qi < 0 || S.repeat === 'one' || S.sleepEndOfTrack) return null;
    const act = afterThisAction();
    if (act === 'stop' || act === 'repeat') return null;
    if (act !== 'next' && END_ACTIONS[act]) { const ids = plannedMore(act); return ids.length ? T(ids[0]) : null; }
    if (S.qi + 1 < S.queue.length) return T(S.queue[S.qi + 1]);
    if (S.repeat === 'all') return T(S.queue[0]);
    const e = S.prefs.endAction;
    if (e === 'stop' || !S.tracks.length) return null;
    if (e === 'repeat') return T(S.queue[0]);
    const ids = plannedMore(e); return ids.length ? T(ids[0]) : null;
  }
  /** Skladba, ktorá hrala pred aktuálnou (vo fronte, inak podľa histórie tohto prehrávania). */
  function peekPrev() {
    if (S.qi > 0 && S.queue[S.qi - 1]) return T(S.queue[S.qi - 1]);
    return NOTE_UI.lastId && (!current() || NOTE_UI.lastId !== current().id) ? T(NOTE_UI.lastId) : null;
  }
  function refreshNotes() {
    const t = current(), n = peekNext();
    if (t && NOTE_UI.trackId && t.id !== NOTE_UI.trackId) NOTE_UI.lastId = NOTE_UI.trackId;
    const pv = peekPrev();
    if (pv && pv.note && !noteCache.has(pv.id)) loadNote(pv.id).then(renderNote);
    if (t && t.id !== NOTE_UI.trackId) { NOTE_UI.trackId = t.id; NOTE_UI.manual = false; NOTE_UI.nearEnd = false; npShowNote = true; }
    const want = [t, n].filter(x => x && x.note && !noteCache.has(x.id));
    if (want.length) Promise.all(want.map(x => loadNote(x.id))).then(renderNote);
    if (t && t.lyrics && S.prefs.lyricsAuto && !lyrCache.has(t.id)) loadLyrics(t.id).then(renderNote);
    renderNote();
  }
  function noteAheadCheck() {
    const sec = +S.prefs.noteAhead || 0;
    const near = !!(sec && audio.duration && isFinite(audio.duration) && audio.duration - audio.currentTime <= sec);
    if (near !== NOTE_UI.nearEnd) { NOTE_UI.nearEnd = near; renderNote(); }
  }
  const NOTE_TRIED = new Set();
  function renderNote() {
    if (!S.loaded) return;
    // panel podľa otvoreného zoznamu: jeho poznámka a – ak v ňom hrá hudba – predošlá, hraná a ďalšia skladba v poradí zoznamu
    const byOpen = (S.prefs.notePanel || 'open') === 'open' && OPEN.on;
    let t = current(), n, pv;
    const openIdx = byOpen && t ? OPEN.ids.indexOf(t.id) : -1;
    if (byOpen && openIdx >= 0) {
      const i = openIdx;
      { n = i + 1 < OPEN.ids.length ? T(OPEN.ids[i + 1]) : null; pv = i > 0 ? T(OPEN.ids[i - 1]) : null; }
      const need = [pv, t, n].filter(x => x && x.note && !noteCache.has(x.id) && !NOTE_TRIED.has(x.id));
      if (need.length) { need.forEach(x => NOTE_TRIED.add(x.id)); Promise.all(need.map(x => loadNote(x.id))).then(renderNote); }
    } else if (byOpen) {
      // v otvorenom zozname nič nehrá – ukážeme poznámky jeho skladieb (v poradí zoznamu)
      t = null; n = null; pv = null;
    } else {
      const n0 = peekNext(), p0 = peekPrev();
      n = n0 && (!t || n0.id !== t.id) ? n0 : null; pv = p0 && (!t || p0.id !== t.id) ? p0 : null;
    }
    const listKeys = byOpen ? srcNoteKeys(OPEN.key) : (current() ? srcNoteKeys() : []);
    // otvorený zoznam bez hranej skladby: poznámky jeho skladieb
    let openTracks = [];
    // len pri konkrétnom zozname (playlist, zložka, album…), nie pri celej knižnici či obľúbených
    if (byOpen && openIdx < 0 && S.prefs.noteAuto && ['playlist', 'folder', 'smart', 'album', 'artist', 'genre'].includes(route.name)) {
      const seen = new Set();
      openTracks = OPEN.ids.map((id, i) => [T(id), i]).filter(([x]) => x && x.note && !seen.has(x.id) && seen.add(x.id)).slice(0, 40);
      const need = openTracks.map(([x]) => x).filter(x => !noteCache.has(x.id) && !NOTE_TRIED.has(x.id));
      if (need.length) { need.forEach(x => NOTE_TRIED.add(x.id)); Promise.all(need.map(x => loadNote(x.id))).then(renderNote); }
    }
    const openHtml = openTracks.map(([x, i]) => { const h = noteCache.get(x.id) || ''; return h ? `<section class="note-sec note-sec-track" data-note-sec="t${x.id}">
        <div class="note-sec-head"><span class="note-sec-label">${i + 1}.</span><span class="note-sec-title text-truncate"><b>${esc(x.title)}</b>${x.artist ? `<span class="text-body-secondary"> · ${esc(x.artist)}</span>` : ''}</span>
          <button type="button" class="btn btn-icon btn-sm note-sec-edit" data-note-edit="${x.id}" title="Upraviť poznámku" aria-label="Upraviť poznámku"><i class="bi bi-pencil"></i></button></div>
        <div class="note-sec-body">${h}</div></section>` : ''; }).join('');
    const noteOf = (x) => x && x.note ? noteCache.get(x.id) || '' : '';
    const curHtml = S.prefs.noteAuto ? noteOf(t) : '';
    const nextHtml = S.prefs.noteNext ? noteOf(n) : '';
    const prevHtml = S.prefs.noteNext ? noteOf(pv) : '';
    const lyr = t && t.lyrics && S.prefs.lyricsAuto ? lyrCache.get(t.id) : null;
    if (t && t.lyrics && S.prefs.lyricsAuto && !lyrCache.has(t.id) && !NOTE_TRIED.has('l' + t.id)) { NOTE_TRIED.add('l' + t.id); loadLyrics(t.id).then(renderNote); }
    const lyrHtml = lyr && lyr.lines.length ? lyricsHtml(lyr) : '';
    const has = !!(curHtml || nextHtml || prevHtml || lyrHtml || listKeys.length || openHtml);
    // poznámky predchádzajúcej, hranej a nasledujúcej skladby sú pod sebou – všetko naraz, prehľadne
    const sec = (k, label, icon, x, html) => {
      if (!x && (k !== 'next' || !t)) return '';
      const head = x ? `<b>${esc(x.title)}</b>${x.artist ? `<span class="text-body-secondary"> · ${esc(x.artist)}</span>` : ''}` : '<span class="text-body-secondary">—</span>';
      const bodyHtml = !x ? (byOpen ? '<div class="note-empty text-body-secondary">Toto je posledná skladba v tomto zozname.</div>' : `<div class="note-empty text-body-secondary">Po tejto skladbe už nič nehrá (koniec fronty: ${esc(END_ACTIONS[S.prefs.endAction] || '')}).</div>`)
        : html || `<div class="note-empty text-body-secondary">Bez poznámky · <button type="button" class="btn btn-sm btn-link p-0 align-baseline" data-note-edit="${x.id}">pridať</button></div>`;
      return `<section class="note-sec note-sec-${k}${html ? '' : ' is-empty'}" data-note-sec="${k}">
        <div class="note-sec-head"><span class="note-sec-label"><i class="bi ${icon}"></i> ${label}</span><span class="note-sec-title text-truncate">${head}</span>
          ${x && html ? `<button type="button" class="btn btn-icon btn-sm note-sec-edit" data-note-edit="${x.id}" title="Upraviť poznámku" aria-label="Upraviť poznámku"><i class="bi bi-pencil"></i></button>` : ''}</div>
        <div class="note-sec-body">${bodyHtml}</div></section>`;
    };
    const lks = listKeys, listHtml = lks.length ? 'x' : '';
    const listSec = lks.map(lk => `<section class="note-sec note-sec-list" data-note-sec="list"><div class="note-sec-head"><span class="note-sec-label"><i class="bi ${lk[0] === 'f' ? 'bi-folder2-open' : lk[0] === 's' ? 'bi-magic' : 'bi-collection-play'}"></i> ${lk[0] === 'f' ? 'Zložka' : 'Playlist'}</span><span class="note-sec-title text-truncate"><b>${esc(itemName(lk))}</b></span>
        <button type="button" class="btn btn-icon btn-sm note-sec-edit" data-item-note="${esc(lk)}" title="Upraviť poznámku" aria-label="Upraviť poznámku"><i class="bi bi-pencil"></i></button></div><div class="note-sec-body">${itemNote(lk)}</div></section>`).join('');
    const notesAny = !!(curHtml || nextHtml || prevHtml || listHtml || openHtml);
    const notesHtml = listSec + openHtml + (S.prefs.noteNext ? sec('prev', 'Predtým', 'bi-skip-start-fill', pv, prevHtml) : '')
      + (S.prefs.noteAuto ? sec('cur', 'Teraz', 'bi-play-fill', t, curHtml) : '')
      + (S.prefs.noteNext ? sec('next', 'Nasleduje', 'bi-skip-end-fill', n, nextHtml) : '');
    let tab = NOTE_UI.manual ? NOTE_UI.tab : (notesAny ? 'notes' : 'lyr');
    if (tab === 'lyr' && !lyrHtml) tab = 'notes';
    if (tab === 'notes' && !notesAny && lyrHtml) tab = 'lyr';
    NOTE_UI.tab = tab;
    const focus = tab === 'notes' ? (NOTE_UI.nearEnd && nextHtml ? 'next' : 'cur') : '';
    const html = tab === 'lyr' ? lyrHtml : notesHtml;
    const box = $('#dock-note'), body = $('#dock-note-body');
    box.hidden = !has;
    box.classList.toggle('collapsed', dockNoteCollapsed);
    box.classList.toggle('is-next', has && focus === 'next');
    $('.main').classList.toggle('with-note', has && !dockNoteCollapsed);
    const tabsHtml = has && lyrHtml && notesAny ? `<button type="button" class="note-tab${tab === 'notes' ? ' active' : ''}" data-note-tab="notes"><span><i class="bi bi-journal-text"></i> Poznámky</span></button>`
      + `<button type="button" class="note-tab${tab === 'lyr' ? ' active' : ''}" data-note-tab="lyr"><span><i class="bi bi-music-note-list"></i> Text piesne${lyr.synced ? ' <i class="bi bi-stopwatch"></i>' : ''}</span></button>` : '';
    const tabsBox = $('#note-tabs');
    if (tabsBox.dataset.html !== tabsHtml) { tabsBox.innerHTML = tabsHtml; tabsBox.dataset.html = tabsHtml; }
    const key = has ? tab + ':' + (t ? t.id : 0) + ':' + html.length + ':' + html.slice(0, 200) : '';
    if (body.dataset.key !== key) {
      body.innerHTML = has ? html : '';
      body.scrollTop = 0;
      $('#np-note-body').innerHTML = has ? html : '';
      body.dataset.key = key;
      LYR.lastIdx = -2; lyricsTick(true);
    }
    [body, $('#np-note-body')].forEach(bx => bx.querySelectorAll('[data-note-sec]').forEach(el => el.classList.toggle('focus', el.dataset.noteSec === focus)));
    if (focus && body.dataset.focus !== focus + key) {
      body.dataset.focus = focus + key;
      const el = body.querySelector(`[data-note-sec="${focus}"]`);
      if (el && body.scrollHeight > body.clientHeight) body.scrollTop = Math.max(0, el.offsetTop - 4);
    }
    box.dataset.track = t ? t.id : '';
    box.dataset.tab = tab;
    box.classList.toggle('is-lyrics', has && tab === 'lyr');
    $('#dock-note-title').textContent = has && tab === 'lyr' ? 'Text piesne' : 'Poznámky';
    $('#np-note-btn').hidden = !has;
    $('#now-playing').classList.toggle('show-note', has && npShowNote);
    $('#np-note-btn').classList.toggle('active', has && npShowNote);
  }
  [$('#dock-note-body'), $('#np-note-body')].forEach(bx => bx.addEventListener('click', (e) => {
    const x = e.target.closest('[data-note-edit]'); if (!x) return;
    const nt = T(+x.dataset.noteEdit); if (nt) openNotes(nt);
  }));
  $('#note-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-note-tab]'); if (!b) return;
    NOTE_UI.tab = b.dataset.noteTab; NOTE_UI.manual = true; renderNote();
  });
  audio.addEventListener('timeupdate', noteAheadCheck);

  // ------------------------------------------------------------------ editor: úprava skladby (v prehliadači)
  /**
   * Skladba sa dekóduje do pamäte a všetky úpravy (strih, hlasitosť, efekty) sa robia priamo v prehliadači – server
   * nepotrebuje ffmpeg. Výsledok sa zakóduje do MP3 (lamejs) a nahrá ako náhrada súboru alebo nová skladba, prípadne stiahne.
   * Kým nie je nič upravené, dá sa uložiť aj „orezanie bez úpravy súboru“ (prehrávač len preskočí začiatok a koniec).
   */
  const ED_RATE = 44100, ED_UNDO = 8;
  const TRIM = { t: null, buf: null, peaks: null, pps: 200, dur: 0, s: 0, e: 0, fi: 0, fo: 0, cur: 0, v0: 0, v1: 0, drag: null,
    undo: [], redo: [], ac: null, src: null, gain: null, playing: false, loop: false, raf: 0, t0: 0, from: 0, to: 0, busy: false, token: 0 };
  const trimModal = () => bootstrap.Modal.getOrCreateInstance('#modal-trim');
  const fmtTrim = (x) => { x = Math.max(0, x || 0); const m = Math.floor(x / 60), s = x - m * 60; return m + ':' + s.toFixed(1).padStart(4, '0'); };
  const edited = () => TRIM.undo.length > 0;
  function parseTrim(v) {
    v = String(v || '').trim().replace(',', '.'); if (!v) return NaN;
    const p = v.split(':').map(Number); if (p.some(isNaN)) return NaN;
    return p.reduce((a, b) => a * 60 + b, 0);
  }
  const KBPS_KEY = 'player.trimKbps';
  async function openTrim(t) {
    if (!t || t.id < 0) return;
    if (!isOn() && !OFF.has(t.id)) { P.toast('Bez internetu sa dá upraviť len skladba uložená offline.', 'warning'); return; }
    const my = ++TRIM.token;
    trimStop();
    Object.assign(TRIM, { t, buf: null, peaks: null, dur: t.duration || 0, cur: 0, drag: null, undo: [], redo: [] });
    const tr = t.trim;
    TRIM.s = tr ? tr.s : 0; TRIM.e = tr && tr.e ? tr.e : TRIM.dur; TRIM.fi = tr ? tr.fi : 0; TRIM.fo = tr ? tr.fo : 0;
    TRIM.v0 = 0; TRIM.v1 = TRIM.dur || 1;
    $('#trim-sub').textContent = [t.title, t.artist].filter(Boolean).join(' · ');
    $('#trim-clear').hidden = !tr;
    $('#trim-soft').open = !!tr;
    $('#trim-kbps').value = (() => { try { return localStorage.getItem(KBPS_KEY) || ''; } catch (e) { return ''; } })() || String(defaultKbps(t));
    $('#trim-msg').hidden = false;
    $('#trim-msg').innerHTML = '<div class="spinner-border spinner-border-sm"></div> Načítavam zvukovú stopu…';
    $('#trim-help').innerHTML = 'Kliknutím do vlny nastavíte kurzor, ťahaním značiek [ ] výber. Úpravy sa robia v prehliadači a ukážu sa hneď – uložia sa až tlačidlom <b>Uložiť do knižnice</b> (výsledok je MP3). '
      + 'Klávesy: <kbd>medzerník</kbd> prehrať, <kbd>I</kbd>/<kbd>O</kbd> začiatok/koniec výberu, <kbd>A</kbd> všetko, <kbd>Delete</kbd> vystrihnúť, <kbd>Ctrl+Z</kbd>/<kbd>Ctrl+Y</kbd> späť/znova.';
    trimModal().show();
    trimUi();
    try {
      const raw = await (await fetch(streamUrl(t), { credentials: 'same-origin' })).arrayBuffer();
      if (my !== TRIM.token) return;
      $('#trim-msg').innerHTML = '<div class="spinner-border spinner-border-sm"></div> Dekódujem…';
      const ab = await decodeAtCh(raw, ED_RATE);
      if (my !== TRIM.token) return;
      setBuf(ab, true);
      if (!tr || !tr.e) TRIM.e = TRIM.dur;
      $('#trim-msg').hidden = true;
      if (TRIM.dur > 20 * 60) P.toast('Dlhá nahrávka – úpravy môžu chvíľu trvať.', 'warning', 5000);
    } catch (e) {
      if (my !== TRIM.token) return;
      $('#trim-msg').innerHTML = '<i class="bi bi-exclamation-triangle"></i> Zvukovú stopu sa nepodarilo načítať (' + esc(e.message || 'formát') + '). Orezanie bez úpravy súboru sa dá nastaviť ručne.';
    }
    trimUi();
  }
  function defaultKbps(t) {
    if (['flac', 'wav', 'aiff', 'ape', 'alac'].includes(t.format)) return 320;
    const k = Math.round((t.size * 8 / 1000) / Math.max(1, t.duration) / 64) * 64;
    return [128, 192, 256, 320].reduce((a, b) => Math.abs(b - k) < Math.abs(a - k) ? b : a, 192);
  }
  async function decodeAtCh(buf, rate) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    try { if (OAC) return await new OAC(2, 1, rate).decodeAudioData(buf.slice(0)); } catch (e) { /* skúsime bežný kontext */ }
    const AC = window.AudioContext || window.webkitAudioContext; const ac = new AC();
    try { return await new Promise((res, rej) => { const p = ac.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); }); } finally { ac.close && ac.close(); }
  }
  function mkBuf(len, ch, rate) {
    len = Math.max(1, Math.round(len));
    try { return new AudioBuffer({ length: len, numberOfChannels: ch, sampleRate: rate }); } catch (e) { /* starší Safari */ }
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    return new OAC(ch, 1, rate).createBuffer(ch, len, rate);
  }
  /** Nová pracovná stopa: prepočíta vlnu (špičky ~200 bodov za sekundu) a dĺžku. */
  function setBuf(ab, first) {
    TRIM.buf = ab; TRIM.dur = ab.length / ab.sampleRate;
    const step = Math.max(1, Math.floor(ab.sampleRate / TRIM.pps)), n = Math.ceil(ab.length / step), pk = new Float32Array(n);
    for (let c = 0; c < ab.numberOfChannels; c++) {
      const d = ab.getChannelData(c);
      for (let i = 0; i < n; i++) { let m = pk[i]; const a = i * step, b = Math.min(d.length, a + step); for (let k = a; k < b; k += 2) { const v = d[k] < 0 ? -d[k] : d[k]; if (v > m) m = v; } pk[i] = m; }
    }
    TRIM.peaks = pk; TRIM.peakStep = step / ab.sampleRate;
    if (first) { TRIM.v0 = 0; TRIM.v1 = TRIM.dur; }
    else { const span = Math.min(TRIM.dur, TRIM.v1 - TRIM.v0); TRIM.v0 = Math.max(0, Math.min(TRIM.dur - span, TRIM.v0)); TRIM.v1 = TRIM.v0 + span; }
  }
  function trimClamp() {
    const D = TRIM.dur || Math.max(TRIM.e, TRIM.s + 1);
    TRIM.s = Math.max(0, Math.min(TRIM.s, D - 0.05));
    TRIM.e = Math.max(TRIM.s + 0.05, Math.min(TRIM.e || D, D));
    const half = (TRIM.e - TRIM.s) / 2;
    TRIM.fi = Math.max(0, Math.min(+TRIM.fi || 0, 30, half));
    TRIM.fo = Math.max(0, Math.min(+TRIM.fo || 0, 30, half));
    TRIM.cur = Math.max(0, Math.min(TRIM.cur, D));
  }
  function trimUi(skipInputs) {
    trimClamp();
    if (skipInputs !== 's') $('#trim-s').value = fmtTrim(TRIM.s);
    if (skipInputs !== 'e') $('#trim-e').value = fmtTrim(TRIM.e);
    if (skipInputs !== 'f') { $('#trim-fi').value = TRIM.fi; $('#trim-fo').value = TRIM.fo; }
    $('#trim-len').textContent = fmtTrim(TRIM.e - TRIM.s);
    $('#trim-total').textContent = fmtTrim(TRIM.dur) + (edited() && TRIM.t && TRIM.t.duration ? ` (pôvodne ${fmtTrim(TRIM.t.duration)})` : '');
    $('#trim-cur').textContent = fmtTrim(TRIM.cur);
    const zoomed = TRIM.dur && (TRIM.v1 - TRIM.v0) < TRIM.dur - 0.01;
    $('#trim-scroll').hidden = !zoomed;
    if (zoomed) $('#trim-scroll').value = Math.round(TRIM.v0 / Math.max(0.001, TRIM.dur - (TRIM.v1 - TRIM.v0)) * 1000);
    $('#trim-view-a').textContent = fmtTime(TRIM.v0); $('#trim-view-b').textContent = fmtTime(TRIM.v1);
    $('#trim-undo').disabled = !TRIM.undo.length; $('#trim-redo').disabled = !TRIM.redo.length;
    $('#trim-dirty').hidden = !edited();
    const ready = !!TRIM.buf && !TRIM.busy;
    $$('#modal-trim [data-op], #modal-trim [data-trim="dl"], #trim-cut-btn').forEach(b => { b.disabled = !ready; });
    // mono nahrávka – zlúčenie a výmena kanálov nemajú zmysel
    if (ready && TRIM.buf.numberOfChannels < 2) $$('#modal-trim [data-op="mono"], #modal-trim [data-op="swap"], #modal-trim [data-op="vocal"]').forEach(b => { b.disabled = true; });
    // orezanie bez úpravy súboru platí len pre pôvodný súbor
    $('#trim-save').disabled = edited() || TRIM.busy;
    $('#trim-soft-help').innerHTML = edited() ? '<span class="text-warning">Skladba je upravená – uložte ju tlačidlom „Uložiť do knižnice“, alebo vráťte úpravy (Späť).</span>'
      : 'Súbor ostane celý, prehrávač len začne na začiatku výberu a skončí na jeho konci. Dá sa kedykoľvek zrušiť a funguje aj offline.';
    $('#trim-loop').classList.toggle('active', TRIM.loop); $('#trim-loop').setAttribute('aria-pressed', TRIM.loop);
    trimDraw();
  }
  const trimX = (tm, w) => (tm - TRIM.v0) / Math.max(0.001, TRIM.v1 - TRIM.v0) * w;
  function trimDraw() {
    const cv = $('#trim-cv'), box = $('#trim-wave');
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--pl-accent').trim() || '#7c5cff';
    const mid = h / 2, pk = TRIM.peaks;
    const soft = !edited();
    if (pk) {
      const span = TRIM.v1 - TRIM.v0, ps = TRIM.peakStep;
      for (let x = 0; x < w; x++) {
        const t0 = TRIM.v0 + span * x / w, t1 = TRIM.v0 + span * (x + 1) / w;
        const a = Math.floor(t0 / ps), b = Math.min(pk.length, Math.max(a + 1, Math.ceil(t1 / ps)));
        let mx = 0; for (let i = a; i < b; i++) if (pk[i] > mx) mx = pk[i];
        const inSel = t1 > TRIM.s && t0 < TRIM.e;
        let env = 1;
        if (soft && inSel && TRIM.fi > 0 && t0 < TRIM.s + TRIM.fi) env = Math.max(0, (t0 - TRIM.s) / TRIM.fi);
        if (soft && inSel && TRIM.fo > 0 && t0 > TRIM.e - TRIM.fo) env = Math.min(env, Math.max(0, (TRIM.e - t0) / TRIM.fo));
        const hh = Math.max(1, Math.min(1, mx) * (mid - 4));
        g.fillStyle = inSel ? accent : 'rgba(128,128,128,.45)';
        g.globalAlpha = inSel ? 0.35 + 0.65 * env : 1;
        g.fillRect(x, mid - hh, 1, hh * 2);
      }
      g.globalAlpha = 1;
      // značky ±1 = plná hlasitosť (pomoc pri normalizácii / hlasitosti)
      g.fillStyle = 'rgba(128,128,128,.25)'; g.fillRect(0, 4, w, 1); g.fillRect(0, h - 5, w, 1);
    } else { g.fillStyle = 'rgba(128,128,128,.35)'; g.fillRect(0, mid - 1, w, 2); }
    if (soft && (TRIM.fi || TRIM.fo)) {
      g.strokeStyle = accent; g.lineWidth = 1.5; g.beginPath();
      g.moveTo(trimX(TRIM.s, w), h - 2); g.lineTo(trimX(TRIM.s + TRIM.fi, w), 2); g.lineTo(trimX(TRIM.e - TRIM.fo, w), 2); g.lineTo(trimX(TRIM.e, w), h - 2); g.stroke();
    }
    const xs = trimX(TRIM.s, w), xe = trimX(TRIM.e, w);
    const pos = (el, x) => { el.style.left = x + 'px'; el.hidden = x < -20 || x > w + 20; };
    pos($('#trim-h-s'), xs); pos($('#trim-h-e'), xe);
    $('#trim-shade-l').style.width = Math.max(0, Math.min(w, xs)) + 'px';
    $('#trim-shade-r').style.left = Math.max(0, Math.min(w, xe)) + 'px';
    pos($('#trim-ph'), trimX(TRIM.cur, w));
  }
  function trimTimeAt(clientX) {
    const r = $('#trim-wave').getBoundingClientRect();
    return TRIM.v0 + (clientX - r.left) / r.width * (TRIM.v1 - TRIM.v0);
  }
  $('#trim-wave').addEventListener('pointerdown', (e) => {
    if (!TRIM.t) return;
    const h = e.target.closest('[data-h]'), r = $('#trim-wave').getBoundingClientRect();
    let which = h ? h.dataset.h : null;
    if (!which) {
      const xs = trimX(TRIM.s, r.width), xe = trimX(TRIM.e, r.width), x = e.clientX - r.left, tol = e.pointerType === 'touch' ? 22 : 10;
      if (Math.abs(x - xs) <= tol && Math.abs(x - xs) <= Math.abs(x - xe)) which = 's'; else if (Math.abs(x - xe) <= tol) which = 'e';
    }
    // Shift + ťahanie = nový výber
    TRIM.drag = which || (e.shiftKey ? 'sel' : 'cur'); TRIM.dragFrom = trimTimeAt(e.clientX);
    $('#trim-wave').setPointerCapture(e.pointerId);
    trimMove(e);
    e.preventDefault();
  });
  function trimMove(e) {
    if (!TRIM.drag) return;
    const tm = Math.max(0, Math.min(TRIM.dur || 1e9, trimTimeAt(e.clientX)));
    if (TRIM.drag === 's') TRIM.s = Math.min(tm, TRIM.e - 0.05);
    else if (TRIM.drag === 'e') TRIM.e = Math.max(tm, TRIM.s + 0.05);
    else if (TRIM.drag === 'sel') { TRIM.s = Math.min(TRIM.dragFrom, tm); TRIM.e = Math.max(TRIM.dragFrom, tm, TRIM.s + 0.05); }
    else { TRIM.cur = tm; if (TRIM.playing) trimPlay(TRIM.cur, TRIM.to > TRIM.cur ? TRIM.to : TRIM.dur); }
    trimUi();
  }
  $('#trim-wave').addEventListener('pointermove', trimMove);
  ['pointerup', 'pointercancel'].forEach(ev => $('#trim-wave').addEventListener(ev, () => { TRIM.drag = null; }));
  $('#trim-wave').addEventListener('wheel', (e) => {
    if (!TRIM.dur || !(e.ctrlKey || e.metaKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) trimZoom(e.deltaY < 0 ? 2 : 0.5, trimTimeAt(e.clientX));
    else trimPan((e.deltaX / $('#trim-wave').clientWidth) * (TRIM.v1 - TRIM.v0));
  }, { passive: false });
  function trimZoom(k, at) {
    const D = TRIM.dur; if (!D) return;
    if (k === 0) { TRIM.v0 = 0; TRIM.v1 = D; trimUi(); return; }
    const span = Math.max(0.5, Math.min(D, (TRIM.v1 - TRIM.v0) / k));
    const c = at ?? TRIM.cur;
    TRIM.v0 = Math.max(0, Math.min(D - span, c - span / 2)); TRIM.v1 = TRIM.v0 + span;
    trimUi();
  }
  function trimPan(d) {
    const span = TRIM.v1 - TRIM.v0;
    TRIM.v0 = Math.max(0, Math.min(TRIM.dur - span, TRIM.v0 + d)); TRIM.v1 = TRIM.v0 + span; trimUi();
  }
  $('#trim-scroll').addEventListener('input', (e) => {
    const span = TRIM.v1 - TRIM.v0;
    TRIM.v0 = (TRIM.dur - span) * (+e.target.value / 1000); TRIM.v1 = TRIM.v0 + span; trimUi();
  });
  ['s', 'e'].forEach(k => $('#trim-' + k).addEventListener('change', (e) => { const v = parseTrim(e.target.value); if (!isNaN(v)) TRIM[k] = v; trimUi(); }));
  ['fi', 'fo'].forEach(k => $('#trim-' + k).addEventListener('input', (e) => { TRIM[k] = Math.max(0, +e.target.value || 0); trimUi('f'); }));
  $('#trim-kbps').addEventListener('change', (e) => { try { localStorage.setItem(KBPS_KEY, e.target.value); } catch (er) { /* ignore */ } });
  window.addEventListener('resize', () => { if (TRIM.t && $('#modal-trim').classList.contains('show')) trimDraw(); });
  $('#modal-trim').addEventListener('shown.bs.modal', () => trimDraw());
  $('#modal-trim').addEventListener('hide.bs.modal', (e) => {
    if (edited() && !TRIM.closing) {
      e.preventDefault();
      confirmDlg('Zahodiť úpravy?', 'Skladba má neuložené úpravy. Po zatvorení sa stratia.', 'Zahodiť').then(ok => { if (ok) { TRIM.closing = true; trimModal().hide(); } });
    }
  });
  $('#modal-trim').addEventListener('hidden.bs.modal', () => { trimStop(); TRIM.token++; TRIM.buf = null; TRIM.peaks = null; TRIM.undo = []; TRIM.redo = []; TRIM.t = null; TRIM.closing = false; });

  // ---------- náhľad (prehráva pracovnú stopu, teda aj s úpravami)
  function trimStop() {
    TRIM.playing = false; cancelAnimationFrame(TRIM.raf);
    if (TRIM.src) { try { TRIM.src.onended = null; TRIM.src.stop(); } catch (e) { /* ignore */ } TRIM.src = null; }
    const b = $('#modal-trim [data-trim="play"]');
    if (b) b.innerHTML = '<i class="bi bi-play-fill"></i> <span>Prehrať výber</span>';
  }
  function trimPlay(from, to) {
    if (!TRIM.buf) return;
    trimStop();
    if (!audio.paused) audio.pause();
    if (!TRIM.ac) { const AC = window.AudioContext || window.webkitAudioContext; TRIM.ac = new AC(); TRIM.gain = TRIM.ac.createGain(); TRIM.gain.connect(TRIM.ac.destination); }
    const ac = TRIM.ac; ac.resume();
    to = Math.min(to ?? TRIM.e, TRIM.dur); from = Math.max(0, Math.min(from, to - 0.02));
    const src = ac.createBufferSource(); src.buffer = TRIM.buf; src.connect(TRIM.gain);
    TRIM.loop = !!TRIM.loop;
    if (TRIM.loop) { src.loop = true; src.loopStart = TRIM.s; src.loopEnd = TRIM.e; src.start(0, from); }
    else src.start(0, from, to - from);
    src.onended = () => { if (TRIM.src === src) { TRIM.cur = TRIM.to; trimStop(); trimUi(); } };
    Object.assign(TRIM, { src, playing: true, t0: ac.currentTime, from, to });
    // orezanie bez úpravy súboru – náhľad prechodov
    const g = TRIM.gain.gain, now = ac.currentTime; g.cancelScheduledValues(now); g.setValueAtTime(1, now);
    if (!edited() && !TRIM.loop && (TRIM.fi || TRIM.fo)) {
      const env = (c) => { let v = 1; if (TRIM.fi && c < TRIM.s + TRIM.fi) v = Math.max(0, (c - TRIM.s) / TRIM.fi); if (TRIM.fo && c > TRIM.e - TRIM.fo) v = Math.min(v, Math.max(0, (TRIM.e - c) / TRIM.fo)); return v; };
      g.setValueAtTime(env(from), now);
      if (TRIM.fi && from < TRIM.s + TRIM.fi) g.linearRampToValueAtTime(1, now + TRIM.s + TRIM.fi - from);
      if (TRIM.fo && to > TRIM.e - TRIM.fo) { const fs = Math.max(from, TRIM.e - TRIM.fo); g.setValueAtTime(env(fs), now + fs - from); g.linearRampToValueAtTime(env(to), now + to - from); }
    }
    $('#modal-trim [data-trim="play"]').innerHTML = '<i class="bi bi-stop-fill"></i> <span>Zastaviť</span>';
    const tick = () => {
      if (!TRIM.playing) return;
      let p = TRIM.from + (ac.currentTime - TRIM.t0);
      if (TRIM.loop && p > TRIM.e) p = TRIM.s + ((p - TRIM.s) % Math.max(0.05, TRIM.e - TRIM.s));
      TRIM.cur = Math.min(p, TRIM.dur);
      if (TRIM.cur > TRIM.v1 || TRIM.cur < TRIM.v0) { const span = TRIM.v1 - TRIM.v0; TRIM.v0 = Math.max(0, Math.min(TRIM.dur - span, TRIM.cur - span * 0.1)); TRIM.v1 = TRIM.v0 + span; trimUi(); }
      else { $('#trim-cur').textContent = fmtTrim(TRIM.cur); trimDraw(); }
      TRIM.raf = requestAnimationFrame(tick);
    };
    TRIM.raf = requestAnimationFrame(tick);
  }

  // ---------- úpravy (každá vytvorí novú pracovnú stopu, stará ide do „Späť“)
  const secToI = (b, t) => Math.max(0, Math.min(b.length, Math.round(t * b.sampleRate)));
  function selRange(b) { const a = secToI(b, TRIM.s), z = secToI(b, TRIM.e); return z - a < 2 ? [0, b.length] : [a, z]; }
  function copyRange(b, a, z, extraFront = 0, extraBack = 0) {
    const out = mkBuf(z - a + extraFront + extraBack, b.numberOfChannels, b.sampleRate);
    for (let c = 0; c < b.numberOfChannels; c++) out.getChannelData(c).set(b.getChannelData(c).subarray(a, z), extraFront);
    return out;
  }
  function mapRange(b, fn, all) {
    const out = copyRange(b, 0, b.length), [a, z] = all ? [0, b.length] : selRange(b);
    for (let c = 0; c < out.numberOfChannels; c++) { const d = out.getChannelData(c); for (let i = a; i < z; i++) d[i] = fn(d[i], i - a, z - a, c, i); }
    return out;
  }
  const OPS = {
    keep(b) { const [a, z] = selRange(b); TRIM.after = { s: 0, e: 1e9, cur: 0 }; return copyRange(b, a, z); },
    cut(b) {
      const [a, z] = selRange(b); if (a === 0 && z === b.length) throw new Error('Výber je celá skladba – nie je čo ponechať.');
      const xf = Math.min(Math.round(b.sampleRate * 0.012), a, b.length - z); // krátke prelínanie v mieste strihu, aby nepraskalo
      const out = mkBuf(b.length - (z - a), b.numberOfChannels, b.sampleRate);
      for (let c = 0; c < b.numberOfChannels; c++) {
        const d = b.getChannelData(c), o = out.getChannelData(c);
        o.set(d.subarray(0, a)); o.set(d.subarray(z), a);
        for (let k = 0; k < xf; k++) { const w = k / xf; o[a - xf + k] = d[a - xf + k] * (1 - w) + d[z - xf + k] * w; }
      }
      TRIM.after = { s: a / b.sampleRate, e: a / b.sampleRate + 0.05, cur: a / b.sampleRate, keepSel: false };
      return out;
    },
    mute(b) { const r = Math.round(b.sampleRate * 0.005); return mapRange(b, (v, i, n) => i < r ? v * (1 - i / r) : i > n - r ? v * (1 - (n - i) / r) : 0); },
    async 'silence-in'(b) {
      const v = await promptDlg('Vložiť ticho na kurzor – dĺžka v sekundách', '2', 'Vložiť'); if (v === null) return null;
      const sec = Math.max(0.05, Math.min(60, parseFloat(String(v).replace(',', '.')) || 0));
      const at = secToI(b, TRIM.cur), n = Math.round(sec * b.sampleRate);
      const out = mkBuf(b.length + n, b.numberOfChannels, b.sampleRate);
      for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c), o = out.getChannelData(c); o.set(d.subarray(0, at)); o.set(d.subarray(at), at + n); }
      TRIM.after = { s: at / b.sampleRate, e: at / b.sampleRate + sec, cur: at / b.sampleRate };
      return out;
    },
    'trim-silence'(b) {
      const thr = Math.pow(10, -45 / 20), win = Math.round(b.sampleRate * 0.02);
      const loud = (i) => { for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let k = i; k < Math.min(b.length, i + win); k += 2) if ((d[k] < 0 ? -d[k] : d[k]) > thr) return true; } return false; };
      let a = 0; while (a < b.length && !loud(a)) a += win;
      let z = b.length - win; while (z > a && !loud(z)) z -= win;
      if (a >= b.length) throw new Error('Skladba je celá tichá.');
      a = Math.max(0, a - Math.round(b.sampleRate * 0.05)); z = Math.min(b.length, z + win + Math.round(b.sampleRate * 0.2));
      if (a === 0 && z >= b.length) throw new Error('Na začiatku ani na konci nie je ticho.');
      P.toast(`Odstránené ticho: ${(a / b.sampleRate).toFixed(1)} s na začiatku, ${((b.length - z) / b.sampleRate).toFixed(1)} s na konci`);
      TRIM.after = { s: 0, e: 1e9, cur: 0 };
      return copyRange(b, a, z);
    },
    async gain(b) {
      const v = await promptDlg('Hlasitosť výberu v dB (napr. 3 = hlasnejšie, −6 = tichšie)', '3', 'Použiť'); if (v === null) return null;
      const db = Math.max(-40, Math.min(24, parseFloat(String(v).replace(',', '.').replace('−', '-')) || 0)); if (!db) return null;
      const k = Math.pow(10, db / 20); let clip = 0;
      const out = mapRange(b, (x) => { const y = x * k; if (y > 1 || y < -1) { clip++; return y > 0 ? 1 : -1; } return y; });
      if (clip > b.sampleRate * 0.01) P.toast('Pozor: zvuk na niektorých miestach skresľuje (prekročená plná hlasitosť). Skúste Normalizovať.', 'warning', 6000);
      return out;
    },
    normalize(b) {
      const [a, z] = selRange(b); let m = 0;
      for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = a; i < z; i++) { const v = d[i] < 0 ? -d[i] : d[i]; if (v > m) m = v; } }
      if (m < 1e-4) throw new Error('Výber je tichý.');
      const k = Math.pow(10, -1 / 20) / m;
      P.toast(`Normalizované: ${(20 * Math.log10(k)).toFixed(1)} dB`);
      return mapRange(b, (x) => x * k);
    },
    'fade-in'(b) { return mapRange(b, (x, i, n) => x * (i / n)); },
    'fade-out'(b) { return mapRange(b, (x, i, n) => x * (1 - i / n)); },
    async speed(b) {
      const v = await promptDlg('Rýchlosť celej skladby (napr. 1,1 = o 10 % rýchlejšie, 0,9 = pomalšie). Mení sa aj výška tónu.', '1.05', 'Použiť'); if (v === null) return null;
      const r = Math.max(0.5, Math.min(2, parseFloat(String(v).replace(',', '.')) || 1)); if (r === 1) return null;
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const ctx = new OAC(b.numberOfChannels, Math.ceil(b.length / r), b.sampleRate);
      const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = r; s.connect(ctx.destination); s.start();
      TRIM.after = { s: TRIM.s / r, e: TRIM.e / r, cur: TRIM.cur / r };
      return ctx.startRendering();
    },
    async eq(b) {
      if (!EQ.on) throw new Error('Ekvalizér je vypnutý – zapnite ho a nastavte (tlačidlo ekvalizéra hore), potom použite.');
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const ctx = new OAC(b.numberOfChannels, b.length, b.sampleRate);
      const s = ctx.createBufferSource(); s.buffer = b;
      const pre = ctx.createGain(); pre.gain.value = Math.pow(10, eqPreamp() / 20);
      let node = s; node.connect(pre); node = pre;
      EQ.bands.forEach(bd => {
        if (!bd || !bd.on) return;
        const f = ctx.createBiquadFilter(); f.type = bd.t; f.frequency.value = Math.min(20000, Math.max(20, bd.f)); f.Q.value = Math.min(18, Math.max(0.1, bd.q));
        f.gain.value = EQ_GAIN_TYPES.includes(bd.t) ? bd.g : 0; node.connect(f); node = f;
      });
      node.connect(ctx.destination); s.start();
      const out = await ctx.startRendering();
      P.toast(`Použitý ekvalizér „${EQ.preset || 'vlastný'}“. Pri počúvaní ho môžete vypnúť, aby sa nepoužil dvakrát.`, 'success', 6000);
      return out;
    },
    mono(b) {
      if (b.numberOfChannels < 2) throw new Error('Skladba už je mono.');
      const out = mkBuf(b.length, 2, b.sampleRate), l = b.getChannelData(0), r = b.getChannelData(1), o0 = out.getChannelData(0), o1 = out.getChannelData(1);
      for (let i = 0; i < b.length; i++) { const m = (l[i] + r[i]) / 2; o0[i] = m; o1[i] = m; }
      return out;
    },
    swap(b) {
      if (b.numberOfChannels < 2) throw new Error('Skladba je mono.');
      const out = mkBuf(b.length, 2, b.sampleRate); out.getChannelData(0).set(b.getChannelData(1)); out.getChannelData(1).set(b.getChannelData(0));
      return out;
    },
    /** Potlačenie spevu (karaoke): spev býva v strede (rovnaký v oboch kanáloch) – odčíta sa L−R, basy ostanú. */
    async vocal(b) {
      if (b.numberOfChannels < 2) throw new Error('Potlačiť spev sa dá len pri stereo skladbe.');
      const n = b.length, l = b.getChannelData(0), r = b.getChannelData(1);
      const mid = mkBuf(n, 1, b.sampleRate), side = mkBuf(n, 1, b.sampleRate), md = mid.getChannelData(0), sd = side.getChannelData(0);
      for (let i = 0; i < n; i++) { md[i] = (l[i] + r[i]) / 2; sd[i] = (l[i] - r[i]); }
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const ctx = new OAC(2, n, b.sampleRate);
      const sm = ctx.createBufferSource(); sm.buffer = mid;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160; lp.Q.value = 0.7;
      sm.connect(lp); lp.connect(ctx.destination);
      const ss = ctx.createBufferSource(); ss.buffer = side;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 160; hp.Q.value = 0.7;
      ss.connect(hp); hp.connect(ctx.destination);
      sm.start(); ss.start();
      const out = await ctx.startRendering();
      // výber: mimo výberu ostane pôvodný zvuk
      const [a, z] = selRange(b);
      if (a > 0 || z < n) for (let c = 0; c < 2; c++) { const o = out.getChannelData(c), d = b.getChannelData(c); o.set(d.subarray(0, a), 0); o.set(d.subarray(z), z); }
      P.toast('Spev potlačený (funguje pri štúdiových nahrávkach so spevom v strede).', 'success', 5000);
      return out;
    },
    reverse(b) { const out = copyRange(b, 0, b.length), [a, z] = selRange(b); for (let c = 0; c < out.numberOfChannels; c++) out.getChannelData(c).subarray(a, z).reverse(); return out; },
  };
  async function trimOp(name) {
    if (!TRIM.buf || TRIM.busy) return;
    if (name === 'split') { trimSplit(); return; }
    trimStop();
    TRIM.busy = true; TRIM.after = null; trimUi();
    const msg = $('#trim-msg');
    const slow = setTimeout(() => { msg.hidden = false; msg.innerHTML = '<div class="spinner-border spinner-border-sm"></div> Upravujem…'; }, 150);
    try {
      await new Promise(r => setTimeout(r, 0));
      const out = await OPS[name](TRIM.buf);
      if (!out) return;
      TRIM.undo.push({ buf: TRIM.buf, s: TRIM.s, e: TRIM.e, cur: TRIM.cur }); if (TRIM.undo.length > ED_UNDO) TRIM.undo.shift();
      TRIM.redo = [];
      setBuf(out);
      const a = TRIM.after;
      if (a) { TRIM.s = a.s; TRIM.e = Math.min(a.e, TRIM.dur); TRIM.cur = a.cur; }
      else TRIM.e = Math.min(TRIM.e, TRIM.dur);
      if (TRIM.e - TRIM.s < 0.06) { TRIM.s = 0; TRIM.e = TRIM.dur; }
    } catch (e) { P.toast(e.message || 'Úprava sa nepodarila.', 'warning', 5000); }
    finally { clearTimeout(slow); msg.hidden = true; TRIM.busy = false; trimUi(); }
  }
  function trimHistory(from, to) {
    if (!from.length || TRIM.busy) return;
    trimStop();
    to.push({ buf: TRIM.buf, s: TRIM.s, e: TRIM.e, cur: TRIM.cur });
    const st = from.pop(); setBuf(st.buf); Object.assign(TRIM, { s: st.s, e: st.e, cur: st.cur });
    trimUi();
  }

  // ---------- kódovanie a uloženie
  function loadLame() {
    if (window.lamejs) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = BASE + 'assets/vendor/lamejs/lame.min.js';
      s.onload = () => res(); s.onerror = () => rej(new Error('Kodér MP3 sa nepodarilo načítať.'));
      document.head.appendChild(s);
    });
  }
  /** Pracovná stopa (prípadne len jej časť a s prechodmi pre orezanie bez úpravy súboru) → MP3. */
  async function encodeMp3(b, a, z, progress) {
    await loadLame();
    const chs = Math.min(2, b.numberOfChannels), kbps = +$('#trim-kbps').value || 192;
    const enc = new lamejs.Mp3Encoder(chs, b.sampleRate, kbps);
    const src = [...Array(chs)].map((_, c) => b.getChannelData(c)), n = z - a, out = [], block = 1152 * 20;
    for (let i = 0; i < n; i += block) {
      const len = Math.min(block, n - i);
      const pcm = src.map(d => { const o = new Int16Array(len); for (let k = 0; k < len; k++) { const v = Math.max(-1, Math.min(1, d[a + i + k])); o[k] = v < 0 ? v * 0x8000 : v * 0x7fff; } return o; });
      const mp3 = chs === 2 ? enc.encodeBuffer(pcm[0], pcm[1]) : enc.encodeBuffer(pcm[0]);
      if (mp3.length) out.push(mp3);
      if ((i / block) % 8 === 0) { progress(Math.round(i / n * 100)); await new Promise(r => setTimeout(r, 0)); }
    }
    const end = enc.flush(); if (end.length) out.push(end);
    return new Blob(out, { type: 'audio/mpeg' });
  }
  function encodeWav(b) {
    const ch = b.numberOfChannels, n = b.length, rate = b.sampleRate, bytes = n * ch * 2;
    const v = new DataView(new ArrayBuffer(44 + bytes)); let o = 0;
    const str = (s) => { for (let i = 0; i < s.length; i++) v.setUint8(o++, s.charCodeAt(i)); };
    str('RIFF'); v.setUint32(o, 36 + bytes, true); o += 4; str('WAVE'); str('fmt '); v.setUint32(o, 16, true); o += 4; v.setUint16(o, 1, true); o += 2; v.setUint16(o, ch, true); o += 2;
    v.setUint32(o, rate, true); o += 4; v.setUint32(o, rate * ch * 2, true); o += 4; v.setUint16(o, ch * 2, true); o += 2; v.setUint16(o, 16, true); o += 2; str('data'); v.setUint32(o, bytes, true); o += 4;
    const d = [...Array(ch)].map((_, c) => b.getChannelData(c));
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, d[c][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
    return new Blob([v], { type: 'audio/wav' });
  }
  function trimProgress(label) {
    const msg = $('#trim-msg');
    return (p) => { msg.hidden = false; msg.innerHTML = `<div class="spinner-border spinner-border-sm"></div> ${esc(label)} ${p}%`; };
  }
  async function trimBusy(fn) {
    if (TRIM.busy) return; trimStop(); TRIM.busy = true; trimUi();
    $$('#modal-trim [data-bs-toggle="dropdown"]').forEach(d => { const i = bootstrap.Dropdown.getInstance(d); if (i) i.hide(); });
    const btns = $$('#modal-trim .modal-footer button, #modal-trim .modal-header button'); btns.forEach(b => { b.disabled = true; });
    try { return await fn(); }
    catch (e) { const m = $('#trim-msg'); m.hidden = false; m.innerHTML = `<i class="bi bi-exclamation-triangle"></i> ${esc(e.message || 'Nepodarilo sa.')} <button type="button" class="btn btn-sm btn-link" data-trim="msg-close">OK</button>`; }
    finally { TRIM.busy = false; btns.forEach(b => { b.disabled = false; }); trimUi(); }
  }
  function trimApplyTrack(track) {
    const t = T(track.id);
    if (t) Object.assign(t, track); else { S.tracks.push(track); S.byId.set(track.id, track); }
    return t || track;
  }
  async function uploadEdited(blob, mode, title, dur) {
    const fd = new FormData();
    fd.append('id', TRIM.t.id); fd.append('mode', mode); fd.append('duration', dur.toFixed(2));
    if (title) fd.append('title', title);
    fd.append('file', blob, 'edit.mp3');
    return P.api('trim_upload', fd);
  }
  async function trimSave(mode) {
    const t = TRIM.t; if (!t || !TRIM.buf) return;
    if (!isOn()) { P.toast('Uloženie do knižnice potrebuje internet. Offline môžete skladbu stiahnuť alebo použiť orezanie bez úpravy súboru.', 'warning', 6000); return; }
    const b = TRIM.buf;
    // bez úprav = uloží sa výber (ako pri jednoduchom orezaní); po úpravách celá upravená skladba
    const [a, z] = edited() ? [0, b.length] : selRange(b);
    const len = (z - a) / b.sampleRate;
    const ok = await confirmDlg(mode === 'copy' ? 'Uložiť ako novú skladbu?' : 'Natrvalo nahradiť súbor?',
      (mode === 'copy' ? `Vznikne nová skladba „${t.title} (upravené)“ (${fmtTrim(len)}). Pôvodná ostane.` : `Súbor „${t.title}“ sa nahradí upravenou verziou (${fmtTrim(len)}). Pôvodný sa nedá vrátiť. Playlisty a poznámky ostanú.`)
      + ' Výsledok bude MP3 ' + $('#trim-kbps').value + ' kb/s.', mode === 'copy' ? 'Uložiť' : 'Nahradiť', mode !== 'copy');
    if (!ok) return;
    await trimBusy(async () => {
      const blob = await encodeMp3(b, a, z, trimProgress('Kódujem MP3…'));
      trimProgress('Nahrávam na server…')(100);
      const r = await uploadEdited(blob, mode, mode === 'copy' ? t.title + ' (upravené)' : '', len);
      const nt = trimApplyTrack(r.track);
      if (mode !== 'copy') {
        if (OFF.has(t.id)) { await OFF.remove([t.id]); OFF.save([nt]); }
        if (S.prefs.rg) RG.enqueue(t.id);
        if (current() && current().id === t.id) playIndex(S.qi, !audio.paused, 0);
      } else if (S.prefs.rg) RG.enqueue(nt.id);
      TRIM.undo = []; TRIM.closing = true; trimModal().hide(); render();
      P.toast(mode === 'copy' ? 'Upravená skladba pridaná do knižnice' : 'Súbor skladby nahradený', 'success');
    });
  }
  async function trimSplit() {
    const t = TRIM.t, b = TRIM.buf; if (!t || !b) return;
    if (!isOn()) { P.toast('Rozdelenie potrebuje internet (časti sa nahrajú na server).', 'warning'); return; }
    const at = secToI(b, TRIM.cur);
    if (at < b.sampleRate * 0.5 || b.length - at < b.sampleRate * 0.5) { P.toast('Kliknite do vlny na miesto, kde sa má skladba rozdeliť (aspoň 0,5 s od začiatku a konca).', 'warning', 5000); return; }
    if (!await confirmDlg('Rozdeliť skladbu?', `Vzniknú dve nové skladby: „${t.title} (1. časť)“ (${fmtTrim(at / b.sampleRate)}) a „${t.title} (2. časť)“ (${fmtTrim((b.length - at) / b.sampleRate)}). Pôvodná skladba ostane.`, 'Rozdeliť', false)) return;
    await trimBusy(async () => {
      const parts = [[0, at, '1. časť'], [at, b.length, '2. časť']];
      for (const [i, [a, z, lbl]] of parts.entries()) {
        const blob = await encodeMp3(b, a, z, (p) => trimProgress(`Kódujem ${i + 1}. časť…`)(p));
        const r = await uploadEdited(blob, 'copy', `${t.title} (${lbl})`, (z - a) / b.sampleRate);
        trimApplyTrack(r.track); if (S.prefs.rg) RG.enqueue(r.track.id);
      }
      TRIM.undo = []; TRIM.closing = true; trimModal().hide(); render();
      P.toast('Skladba rozdelená na dve nové skladby', 'success');
    });
  }
  async function trimDownload(fmt) {
    const t = TRIM.t, b = TRIM.buf; if (!t || !b) return;
    await trimBusy(async () => {
      const [a, z] = edited() ? [0, b.length] : selRange(b);
      const blob = fmt === 'wav' ? encodeWav(a === 0 && z === b.length ? b : copyRange(b, a, z)) : await encodeMp3(b, a, z, trimProgress('Kódujem MP3…'));
      const url = URL.createObjectURL(blob), el = document.createElement('a');
      el.href = url; el.download = ((t.artist ? t.artist + ' - ' : '') + t.title).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) + (edited() ? ' (upravené)' : '') + '.' + fmt;
      document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      $('#trim-msg').hidden = true;
    });
  }
  /** Orezanie bez úpravy súboru (uloží len začiatok, koniec a prechody). */
  async function trimSaveSoft(clear) {
    const t = TRIM.t; if (!t) return;
    const data = clear ? { id: t.id, clear: 1 } : { id: t.id, start: +TRIM.s.toFixed(3), end: +TRIM.e.toFixed(3), fade_in: TRIM.fi, fade_out: TRIM.fo };
    const r = await P.api('trim_save', data);
    if (r.track) trimApplyTrack(r.track);
    else {
      const full = TRIM.s < 0.01 && TRIM.e >= TRIM.dur - 0.05 && !TRIM.fi && !TRIM.fo;
      t.trim = clear || full ? null : { s: TRIM.s, e: TRIM.e >= TRIM.dur - 0.05 ? null : TRIM.e, fi: TRIM.fi, fo: TRIM.fo };
    }
    TRIM.closing = true; trimModal().hide();
    render();
    P.toast(clear ? 'Orezanie zrušené – skladba hrá celá' : (r.queued ? 'Orezanie uložené, na server sa odošle po pripojení' : 'Orezanie uložené'));
  }
  $('#modal-trim').addEventListener('click', async (e) => {
    const op = e.target.closest('[data-op]'); if (op && TRIM.t) { trimOp(op.dataset.op); return; }
    const b = e.target.closest('[data-trim]'); if (!b || !TRIM.t) return;
    switch (b.dataset.trim) {
      case 'play':
        if (TRIM.playing) { trimStop(); break; }
        trimPlay(TRIM.cur >= TRIM.s && TRIM.cur < TRIM.e - 0.2 ? TRIM.cur : TRIM.s, TRIM.e); break;
      case 'play-cur': trimPlay(TRIM.cur, TRIM.dur); break;
      case 'loop': TRIM.loop = !TRIM.loop; if (TRIM.playing) trimPlay(TRIM.cur, TRIM.e); trimUi(); break;
      case 'nudge': TRIM[b.dataset.k] += +b.dataset.d; trimUi(); break;
      case 'set': TRIM[b.dataset.k] = TRIM.cur; trimUi(); break;
      case 'all': TRIM.s = 0; TRIM.e = TRIM.dur; trimUi(); break;
      case 'zoom-in': trimZoom(2, TRIM.cur); break;
      case 'zoom-out': trimZoom(0.5, (TRIM.v0 + TRIM.v1) / 2); break;
      case 'zoom-sel': { const pad = (TRIM.e - TRIM.s) * 0.05; TRIM.v0 = Math.max(0, TRIM.s - pad); TRIM.v1 = Math.min(TRIM.dur, Math.max(TRIM.v0 + 0.5, TRIM.e + pad)); trimUi(); break; }
      case 'zoom-fit': trimZoom(0); break;
      case 'undo': trimHistory(TRIM.undo, TRIM.redo); break;
      case 'redo': trimHistory(TRIM.redo, TRIM.undo); break;
      case 'save': try { await trimSaveSoft(false); } catch (err) { P.toast(err.message, 'danger'); } break;
      case 'clear': try { await trimSaveSoft(true); } catch (err) { P.toast(err.message, 'danger'); } break;
      case 'cut': trimSave(b.dataset.mode); break;
      case 'dl': trimDownload(b.dataset.fmt); break;
      case 'msg-close': $('#trim-msg').hidden = true; break;
    }
  });
  // klávesy v editore (majú prednosť pred skratkami prehrávača)
  $('#modal-trim').addEventListener('keydown', (e) => {
    if (!TRIM.t || e.target.matches('input, select, textarea') || $('#modal-dialog.show')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    let done = true;
    if (k === ' ') { if (TRIM.playing) trimStop(); else trimPlay(TRIM.cur >= TRIM.s && TRIM.cur < TRIM.e - 0.2 ? TRIM.cur : TRIM.s, TRIM.e); }
    else if (mod && k === 'z' && !e.shiftKey) trimHistory(TRIM.undo, TRIM.redo);
    else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) trimHistory(TRIM.redo, TRIM.undo);
    else if (mod) done = false;
    else if (k === 'i') { TRIM.s = TRIM.cur; trimUi(); }
    else if (k === 'o') { TRIM.e = TRIM.cur; trimUi(); }
    else if (k === 'a') { TRIM.s = 0; TRIM.e = TRIM.dur; trimUi(); }
    else if (k === 'delete' || k === 'backspace') trimOp('cut');
    else if (k === 'arrowleft' || k === 'arrowright') { TRIM.cur += (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 5 : 0.5); trimUi(); }
    else if (k === 'home') { TRIM.cur = 0; trimUi(); }
    else if (k === 'end') { TRIM.cur = TRIM.dur; trimUi(); }
    else if (k === '+' || k === '=') trimZoom(2, TRIM.cur);
    else if (k === '-') trimZoom(0.5, TRIM.cur);
    else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // ------------------------------------------------------------------ texty piesní (.lrc – synchronizované s hudbou)
  const lyrCache = new Map(); // id -> { synced, lines: [{ t, text }], raw }
  const LYR = { lastIdx: -2, userScrollAt: 0 };
  /** Rozparsuje .lrc: [mm:ss.xx]text, viac časov na riadok, [offset:±ms]; inak obyčajný text. */
  function parseLrc(raw) {
    raw = String(raw || '');
    let offset = 0;
    const om = /\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw); if (om) offset = +om[1] / 1000;
    const timed = [], plain = [];
    raw.split('\n').forEach(line => {
      const re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
      const times = []; let m, last = 0;
      while ((m = re.exec(line)) && m.index === last) { times.push(+m[1] * 60 + +m[2] + (m[3] ? +('0.' + m[3].padEnd(3, '0')) : 0)); last = re.lastIndex; }
      const text = line.slice(last).replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').trim();
      if (times.length) times.forEach(tm => timed.push({ t: Math.max(0, tm - offset), text }));
      else if (!/^\[[a-z]+:.*\]$/i.test(line.trim())) plain.push({ t: null, text: line.trim() });
    });
    if (timed.length) { timed.sort((a, b) => a.t - b.t); return { synced: true, lines: timed, raw }; }
    while (plain.length && !plain[0].text) plain.shift();
    while (plain.length && !plain[plain.length - 1].text) plain.pop();
    return { synced: false, lines: plain, raw };
  }
  function lyricsHtml(l) {
    return `<div class="lyr${l.synced ? ' lyr-synced' : ''}">` + l.lines.map((x, i) =>
      `<p class="lyr-line${x.text ? '' : ' lyr-gap'}" data-i="${i}"${x.t !== null ? ` data-t="${x.t.toFixed(2)}"` : ''}>${x.text ? esc(x.text) : '♪'}</p>`).join('') + '</div>';
  }
  function loadLyrics(id) {
    return P.api('lyrics_get', undefined, { query: { id } })
      .then(({ lyrics }) => { const l = parseLrc(lyrics); lyrCache.set(id, l); return l; })
      .catch(() => { lyrCache.set(id, { synced: false, lines: [], raw: '' }); return null; });
  }
  /** Zvýrazní práve spievaný riadok a posunie text tak, aby bol v strede. */
  function lyricsTick(force) {
    const t = current(); if (!t) return;
    const l = lyrCache.get(t.id);
    if (!l || !l.synced || NOTE_UI.tab !== 'lyr') return;
    const now = audio.currentTime + 0.2;
    let idx = -1;
    for (let i = 0; i < l.lines.length; i++) { if (l.lines[i].t <= now) idx = i; else break; }
    if (idx === LYR.lastIdx && !force) return;
    LYR.lastIdx = idx;
    ['#dock-note-body', '#np-note-body'].forEach(sel => {
      const box = $(sel); if (!box) return;
      $$('.lyr-line', box).forEach(p => {
        const i = +p.dataset.i;
        p.classList.toggle('active', i === idx); p.classList.toggle('past', i < idx);
      });
      const act = box.querySelector('.lyr-line.active');
      if (act && Date.now() - LYR.userScrollAt > 4000) {
        const sc = box.scrollHeight > box.clientHeight ? box : box.closest('.np-note') || box;
        const top = act.offsetTop - sc.clientHeight / 2 + act.offsetHeight / 2;
        sc.scrollTo({ top: Math.max(0, top - (sc === box ? 0 : 0)), behavior: force ? 'auto' : 'smooth' });
      }
    });
  }
  audio.addEventListener('timeupdate', () => lyricsTick(false));
  audio.addEventListener('seeked', () => lyricsTick(true));
  ['#dock-note-body', '#np-note-body'].forEach(sel => {
    const box = $(sel); if (!box) return;
    ['wheel', 'touchmove'].forEach(ev => box.addEventListener(ev, () => { LYR.userScrollAt = Date.now(); }, { passive: true }));
    // ťuknutie na riadok = skok na toto miesto skladby
    box.addEventListener('click', (e) => {
      const p = e.target.closest('.lyr-line[data-t]'); if (!p) return;
      const tm = +p.dataset.t;
      guard('seek', () => { audio.currentTime = tm; LYR.userScrollAt = 0; lyricsTick(true); });
    });
  });

  // editor textu
  let lyrTrack = null;
  const LS = { on: false, lines: [], i: 0 };
  const lyrModal = () => bootstrap.Modal.getOrCreateInstance('#modal-lyrics');
  async function openLyrics(t) {
    if (!t) return;
    lyrTrack = t;
    $('#lyr-sub').textContent = [t.title, t.artist].filter(Boolean).join(' · ');
    $('#lyr-text').value = '';
    syncMode(false);
    lyrModal().show();
    if (t.lyrics) { const l = lyrCache.get(t.id) || await loadLyrics(t.id); if (lyrTrack === t && l) $('#lyr-text').value = l.raw || ''; }
  }
  const fmtLrcTime = (x) => { const m = Math.floor(x / 60), sec = x - m * 60; return `[${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}]`; };
  function syncMode(on) {
    LS.on = on;
    $('#lyr-sync').hidden = !on;
    $('#lyr-text').classList.toggle('d-none', on);
    if (!on) return;
    LS.lines = parseLrc($('#lyr-text').value.replace(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, '')).lines.map(x => ({ t: null, text: x.text }));
    LS.i = 0;
    if (!current() || current().id !== lyrTrack.id) { const i = S.queue.indexOf(lyrTrack.id); if (i >= 0) playIndex(i); else playList([lyrTrack.id], 0, 'Text piesne', true); }
    else if (audio.paused) audio.play().catch(() => {});
    syncShow();
  }
  function syncShow() {
    const L = LS.lines;
    $('#lyr-sync-prev').textContent = LS.i > 0 ? (L[LS.i - 1].text || '♪') : '';
    $('#lyr-sync-line').textContent = LS.i < L.length ? (L[LS.i].text || '♪ (pauza)') : '✔ Všetky riadky majú čas. Kliknite Hotovo.';
    $('#lyr-sync-next').textContent = LS.i + 1 < L.length ? (L[LS.i + 1].text || '♪') : '';
  }
  function syncWrite() {
    $('#lyr-text').value = LS.lines.map(x => (x.t !== null ? fmtLrcTime(x.t) : '') + x.text).join('\n');
  }
  $('#modal-lyrics').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-lyr]'); if (!b || !lyrTrack) return;
    const t = lyrTrack;
    switch (b.dataset.lyr) {
      case 'import': $('#lyr-file').click(); break;
      case 'strip': $('#lyr-text').value = parseLrc($('#lyr-text').value).lines.map(x => x.text).join('\n'); break;
      case 'sync':
        if (!$('#lyr-text').value.trim()) { P.toast('Najprv vložte text piesne.', 'warning'); return; }
        syncMode(true); break;
      case 'mark':
        if (LS.i < LS.lines.length) { LS.lines[LS.i].t = audio.currentTime; LS.i++; syncWrite(); syncShow(); }
        break;
      case 'undo': if (LS.i > 0) { LS.i--; LS.lines[LS.i].t = null; syncWrite(); syncShow(); audio.currentTime = Math.max(0, (LS.i > 0 ? LS.lines[LS.i - 1].t : 0) || 0); } break;
      case 'restart': LS.lines.forEach(x => { x.t = null; }); LS.i = 0; syncWrite(); syncShow(); audio.currentTime = 0; if (audio.paused) audio.play().catch(() => {}); break;
      case 'sync-done': syncWrite(); syncMode(false); break;
      case 'delete':
        if (!await confirmDlg('Odstrániť text piesne?', '', 'Odstrániť')) return;
        $('#lyr-text').value = ''; // pokračuje uložením
      // falls through
      case 'save': {
        if (LS.on) syncWrite();
        const raw = $('#lyr-text').value;
        try {
          const r = await P.api('lyrics_save', { id: t.id, lyrics: raw });
          const nt = r && r.track ? r.track : null;
          t.lyrics = nt ? nt.lyrics : (raw.trim() ? (parseLrc(raw).synced ? 'sync' : 'text') : null);
          lyrCache.set(t.id, parseLrc(raw));
          lyrModal().hide();
          P.toast(raw.trim() ? 'Text piesne uložený' : 'Text piesne odstránený', 'success');
          if (current() && current().id === t.id && raw.trim()) { NOTE_UI.tab = 'lyr'; NOTE_UI.manual = true; }
          renderNote(); render();
        } catch (err) { P.toast(err.message, 'danger'); }
        break;
      }
    }
  });
  $('#lyr-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 300000) { P.toast('Súbor je príliš veľký.', 'warning'); return; }
    $('#lyr-text').value = (await f.text()).replace(/^\uFEFF/, '');
  });
  document.addEventListener('keydown', (e) => {
    if (LS.on && e.key === 'Enter' && $('#modal-lyrics').classList.contains('show')) { e.preventDefault(); $('#modal-lyrics [data-lyr="mark"]').click(); }
  });
  $('#modal-lyrics').addEventListener('hidden.bs.modal', () => { LS.on = false; });

  /** Náhľad poznámky bez prehrávania (ikona poznámky v zozname skladieb). */
  let nvTrack = null;
  async function openNoteView(t) {
    if (!t) return;
    nvTrack = t;
    $('#nv-title').textContent = t.title;
    $('#nv-sub').textContent = [t.artist, t.album].filter(Boolean).join(' · ');
    $('#nv-body').innerHTML = '<div class="text-center py-4"><div class="spinner-border"></div></div>';
    bootstrap.Modal.getOrCreateInstance('#modal-note-view').show();
    const html = await loadNote(t.id);
    if (nvTrack !== t) return;
    $('#nv-body').innerHTML = html || '<p class="text-body-secondary">Poznámka je prázdna alebo nie je dostupná offline.</p>';
  }
  $('#modal-note-view').addEventListener('click', (e) => {
    const b = e.target.closest('[data-action^="nv-"]'); if (!b || !nvTrack) return;
    e.stopPropagation();
    const t = nvTrack;
    bootstrap.Modal.getOrCreateInstance('#modal-note-view').hide();
    if (b.dataset.action === 'nv-edit') setTimeout(() => openNotes(t), 250);
    else if (b.dataset.action === 'nv-queue') { addToQueue([t.id], true); P.toast('Zaradené ako ďalšia skladba'); }
    else if (b.dataset.action === 'nv-play') {
      const i = currentList.findIndex(x => x.id === t.id);
      if (i >= 0) playList(currentList.map(x => x.id), i, viewTitle); else playList([t.id], 0, '');
    }
  });

  /** Poznámka k playlistu / zložke – rovnaký editor ako pri skladbách. */
  function openItemNote(key) {
    const name = itemName(key); if (!name) return;
    NOTE.track = null; NOTE.item = key; NOTE.dirty = false;
    $('#note-title').textContent = name;
    $('#note-sub').textContent = 'Poznámka k ' + (ITEM_KIND[key[0]] || 'zoznamu');
    const [list] = groupTracks({ p: 'playlist', f: 'folder', s: 'smart' }[key[0]] + ':' + key.slice(2));
    const ct = (list || []).find(x => x.cover);
    $('#note-cover').src = ct ? coverUrl(ct) : DEFAULT_COVER;
    noteEd.innerHTML = itemNote(key);
    noteStatus(itemNote(key) ? 'Poznámka k ' + (ITEM_KIND[key[0]] || 'zoznamu') : 'Nová poznámka');
    bootstrap.Modal.getOrCreateInstance('#modal-notes').show();
  }
  async function openNotes(t) {
    if (!t) return;
    NOTE.item = ''; NOTE.track = t; NOTE.dirty = false;
    $('#note-title').textContent = t.title;
    $('#note-sub').textContent = [t.artist, t.album].filter(Boolean).join(' · ');
    $('#note-cover').src = coverUrl(t);
    noteEd.innerHTML = ''; noteStatus('Načítavam…');
    bootstrap.Modal.getOrCreateInstance('#modal-notes').show();
    // poznámka upravená bez internetu ešte čaká na odoslanie – server (cache) by vrátil starú verziu
    const pend = (OFF.pendingItems ? OFF.pendingItems() : []).filter(x => x.action === 'note_save' && +(x.data || {}).id === t.id).pop();
    if (pend) { noteEd.innerHTML = pend.data.content || ''; noteStatus('Uložené v zariadení – odošle sa po pripojení'); return; }
    try {
      const { note } = await P.api('note_get', undefined, { query: { id: t.id } });
      noteEd.innerHTML = note.content || '';
      noteStatus(note.updated_at ? 'Naposledy upravené ' + note.updated_at : 'Nová poznámka');
    } catch (e) { noteStatus(e.message); }
  }
  async function saveNote() {
    if (NOTE.item && NOTE.dirty) {
      clearTimeout(NOTE.timer); NOTE.dirty = false; noteStatus('Ukladám…');
      const key = NOTE.item, html = noteEd.innerHTML;
      NOTE.saving = P.api('item_note_save', { kind: key[0], ref: key.slice(2), content: html }).then(r => {
        const has = r.queued ? !!(noteEd.textContent.trim() || noteEd.querySelector('img')) : r.has;
        if (has) S.itemNotes.set(key, r.content || html); else S.itemNotes.delete(key);
        refreshNotes();
        noteStatus((r.queued ? 'Uložené v zariadení – odošle sa po pripojení · ' : 'Uložené ') + new Date().toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' }));
      }).catch(e => { NOTE.dirty = true; noteStatus('Chyba: ' + e.message); });
      return NOTE.saving;
    }
    if (!NOTE.track || !NOTE.dirty) return NOTE.saving;
    clearTimeout(NOTE.timer);
    NOTE.dirty = false;
    noteStatus('Ukladám…');
    const t = NOTE.track;
    NOTE.saving = P.api('note_save', { id: t.id, content: noteEd.innerHTML }).then(r => {
      t.note = r.queued ? !!(noteEd.textContent.trim() || noteEd.querySelector('img')) : r.has;
      noteCache.set(t.id, t.note ? (r.content || noteEd.innerHTML) : '');
      if (!r.queued) { clearTimeout(NOTE.allTimer); NOTE.allTimer = setTimeout(() => P.api('notes_all').catch(() => {}), 3000); } // obnoví offline kópiu
      refreshNotes();
      noteStatus('Uložené ' + new Date().toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' }));
    }).catch(e => { NOTE.dirty = true; noteStatus('Chyba: ' + e.message); });
    return NOTE.saving;
  }
  function noteChanged() {
    NOTE.dirty = true; noteStatus('Neuložené zmeny…');
    clearTimeout(NOTE.timer); NOTE.timer = setTimeout(saveNote, 1500);
  }
  noteEd.addEventListener('input', noteChanged);
  $('#modal-notes').addEventListener('hide.bs.modal', () => { saveNote(); });
  async function uploadNoteImages(files) {
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      noteStatus('Nahrávam obrázok…');
      try {
        const fd = new FormData(); fd.append('image', f, f.name || 'obrazok.png');
        const { url } = await P.api('note_image', fd);
        noteEd.focus();
        document.execCommand('insertHTML', false, `<p><img src="${esc(url)}" alt=""></p><p><br></p>`);
        noteChanged();
      } catch (e) { P.toast(e.message, 'danger'); noteStatus(''); }
    }
  }
  // farba textu a zvýraznenia v poznámkach (farby čitateľné vo svetlej aj tmavej téme)
  const NOTE_FC = [['#e5484d', 'Červená'], ['#f76b15', 'Oranžová'], ['#d4a106', 'Žltá'], ['#30a46c', 'Zelená'], ['#12a594', 'Tyrkysová'], ['#0090ff', 'Modrá'], ['#8e4ec6', 'Fialová'], ['#d6409f', 'Ružová'], ['#8b8d98', 'Sivá']];
  const NOTE_BG = [['rgba(250, 204, 21, 0.35)', 'Žlté'], ['rgba(34, 197, 94, 0.3)', 'Zelené'], ['rgba(59, 130, 246, 0.3)', 'Modré'], ['rgba(236, 72, 153, 0.3)', 'Ružové'], ['rgba(249, 115, 22, 0.32)', 'Oranžové'], ['rgba(148, 163, 184, 0.35)', 'Sivé']];
  const noteColors = document.createElement('div');
  noteColors.className = 'note-colors shadow'; noteColors.id = 'note-colors'; noteColors.hidden = true;
  noteColors.innerHTML = `<div class="nc-label">Farba textu</div><div class="nc-row">${NOTE_FC.map(([c, n]) => `<button type="button" class="nc-sw" data-fc="${c}" title="${n}" style="background:${c}"></button>`).join('')}
      <label class="nc-sw nc-custom" title="Vlastná farba"><i class="bi bi-eyedropper"></i><input type="color" id="nc-custom" value="#e5484d"></label>
      <button type="button" class="nc-sw nc-none" data-fc="" title="Predvolená farba"><i class="bi bi-slash-circle"></i></button></div>
    <div class="nc-label">Zvýraznenie</div><div class="nc-row">${NOTE_BG.map(([c, n]) => `<button type="button" class="nc-sw" data-bg="${c}" title="${n}" style="background:${c}"></button>`).join('')}
      <button type="button" class="nc-sw nc-none" data-bg="" title="Bez zvýraznenia"><i class="bi bi-slash-circle"></i></button></div>`;
  $('#note-toolbar').appendChild(noteColors);
  let ncRange = null;
  function noteColorsToggle(btn, show) {
    show = show ?? noteColors.hidden;
    noteColors.hidden = !show;
    if (!show) return;
    const sel = window.getSelection();
    ncRange = sel.rangeCount && noteEd.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    const tb = $('#note-toolbar').getBoundingClientRect(), r = btn.getBoundingClientRect();
    noteColors.style.top = (r.bottom - tb.top + 4) + 'px';
    noteColors.style.left = Math.max(4, Math.min(tb.width - noteColors.offsetWidth - 4, r.left - tb.left)) + 'px';
  }
  /** Odstráni farbu (color / background-color) zo span-ov vo výbere. */
  function noteClearStyle(range, prop) {
    const spans = [...noteEd.querySelectorAll('span[style]')].filter(sp => range.intersectsNode(sp));
    let anc = range.commonAncestorContainer; if (anc.nodeType !== 1) anc = anc.parentElement;
    for (let el = anc; el && el !== noteEd; el = el.parentElement) if (el.matches('span[style]')) spans.push(el);
    spans.forEach(sp => { sp.style.removeProperty(prop); if (!sp.getAttribute('style') || !sp.style.length) { sp.replaceWith(...sp.childNodes); } });
  }
  function noteApplyColor(kind, value) {
    noteEd.focus();
    const sel = window.getSelection();
    if (ncRange) { sel.removeAllRanges(); sel.addRange(ncRange); }
    if (!sel.rangeCount || sel.isCollapsed) { P.toast('Najprv označte text, ktorý chcete zafarbiť.', 'warning'); return; }
    const range = sel.getRangeAt(0);
    if (!value) noteClearStyle(range, kind === 'fc' ? 'color' : 'background-color');
    else {
      try { document.execCommand('styleWithCSS', false, true); } catch (e) { /* ignore */ }
      document.execCommand(kind === 'fc' ? 'foreColor' : 'hiliteColor', false, value);
      try { document.execCommand('styleWithCSS', false, false); } catch (e) { /* ignore */ }
      if (kind === 'fc') { $('#note-color-bar').style.background = value; try { localStorage.setItem('player.noteColor', value); } catch (e) { /* ignore */ } }
    }
    const s2 = window.getSelection(); ncRange = s2.rangeCount ? s2.getRangeAt(0).cloneRange() : null;
    noteEd.dispatchEvent(new Event('input', { bubbles: true }));
  }
  try { const c = localStorage.getItem('player.noteColor'); if (c) $('#note-color-bar').style.background = c; } catch (e) { /* ignore */ }
  noteColors.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); });
  noteColors.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fc], [data-bg]'); if (!b) return;
    e.stopPropagation();
    if ('fc' in b.dataset) noteApplyColor('fc', b.dataset.fc); else noteApplyColor('bg', b.dataset.bg);
    noteColors.hidden = true;
  });
  $('#nc-custom').addEventListener('change', (e) => { noteApplyColor('fc', e.target.value); noteColors.hidden = true; });
  document.addEventListener('pointerdown', (e) => { if (!noteColors.hidden && !e.target.closest('#note-colors, [data-note="color"]')) noteColors.hidden = true; }, true);
  $('#note-toolbar').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  $('#note-toolbar').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || b.closest('#note-colors')) return;
    if (b.dataset.note === 'color') { noteColorsToggle(b); return; }
    noteEd.focus();
    if (b.dataset.cmd === 'hiliteColor') {
      const sel = window.getSelection();
      if (sel.rangeCount && !sel.isCollapsed) document.execCommand('insertHTML', false, '<mark>' + esc(sel.toString()) + '</mark>');
    } else if (b.dataset.cmd) {
      document.execCommand(b.dataset.cmd, false, null);
    } else if (b.dataset.block) {
      document.execCommand('formatBlock', false, '<' + b.dataset.block + '>');
    } else if (b.dataset.note === 'image') {
      $('#note-file').click(); return;
    } else if (b.dataset.note === 'link') {
      const sel = window.getSelection(); const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const url = window.prompt('Adresa odkazu (https://…)', 'https://');
      if (!url || !/^(https?:\/\/|mailto:)/i.test(url)) return;
      noteEd.focus();
      if (range) { sel.removeAllRanges(); sel.addRange(range); }
      if (range && !range.collapsed) document.execCommand('createLink', false, url);
      else document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url)}</a>&nbsp;`);
    } else if (b.dataset.note === 'time') {
      const cur = current();
      const label = cur && NOTE.track && cur.id === NOTE.track.id ? fmtTime(audio.currentTime) : '0:00';
      document.execCommand('insertHTML', false, `<b>[${label}]</b>&nbsp;`);
    }
    noteChanged();
  });
  $('#note-file').addEventListener('change', (e) => { uploadNoteImages([...e.target.files]); e.target.value = ''; });
  noteEd.addEventListener('paste', (e) => {
    const imgs = [...(e.clipboardData ? e.clipboardData.files : [])].filter(f => f.type.startsWith('image/'));
    if (imgs.length) { e.preventDefault(); uploadNoteImages(imgs); }
  });
  noteEd.addEventListener('dragover', (e) => e.preventDefault());
  noteEd.addEventListener('drop', (e) => {
    const imgs = [...(e.dataTransfer ? e.dataTransfer.files : [])].filter(f => f.type.startsWith('image/'));
    if (imgs.length) { e.preventDefault(); e.stopPropagation(); uploadNoteImages(imgs); }
  });
  noteEd.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a && (e.ctrlKey || e.metaKey)) window.open(a.href, '_blank', 'noopener'); });
  async function closeNotes() {
    await saveNote();
    bootstrap.Modal.getOrCreateInstance('#modal-notes').hide();
    if (NOTE.track) $$(`.track-row[data-id="${NOTE.track.id}"]`).length && render();
    if (NOTE.item) { if (['playlist', 'folder', 'smart'].includes(route.name)) render(); renderSidePlaylists(); }
  }
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-action="note-close"], [data-action="note-save-close"], [data-action="note-delete"]');
    if (!a) return;
    if (a.dataset.action === 'note-delete') {
      if (!window.confirm(NOTE.item ? 'Zmazať túto poznámku?' : 'Zmazať poznámku k tejto skladbe?')) return;
      noteEd.innerHTML = ''; NOTE.dirty = true;
    }
    closeNotes();
  });

  // ------------------------------------------------------------------ offline režim
  function updateOfflineBtns() {
    $$('.offline-btn').forEach(b => {
      const list = currentList || [];
      const miss = list.filter(t => !OFF.has(t.id)).length;
      b.hidden = !OFF.supported || !list.length;
      b.innerHTML = !miss ? '<i class="bi bi-cloud-check-fill"></i> Uložené offline'
        : miss < list.length ? `<i class="bi bi-cloud-arrow-down"></i> Uložiť offline (${miss})` : '<i class="bi bi-cloud-arrow-down"></i> Uložiť offline';
      b.classList.toggle('is-saved', !miss);
    });
  }
  async function offlineToggleList(list) {
    if (!list || !list.length) return;
    const miss = list.filter(t => !OFF.has(t.id));
    if (miss.length) { OFF.save(miss); return; }
    if (window.confirm('Všetky tieto skladby sú uložené offline. Odstrániť ich zo zariadenia?')) { await OFF.remove(list.map(t => t.id)); P.toast('Odstránené z offline'); }
  }
  function updateNetBadge() {
    const on = isOn(), pend = OFF.pending();
    document.documentElement.classList.toggle('is-offline', !on);
    const b = $('#net-badge');
    b.hidden = on && !pend;
    b.classList.toggle('pending', on && !!pend);
    b.innerHTML = on ? `<i class="bi bi-arrow-repeat"></i><span class="d-none d-sm-inline"> Odosielam zmeny</span> <span class="nb-pending">${pend}</span>`
      : `<i class="bi bi-wifi-off"></i><span class="d-none d-sm-inline"> Offline</span>${pend ? ` <span class="nb-pending">${pend}</span>` : ''}`;
    b.title = on ? 'Odosielajú sa zmeny urobené bez internetu' : 'Ste offline – hrajú len skladby uložené v zariadení' + (pend ? `, ${pend} zmien čaká na odoslanie` : '');
  }
  let offRenderTimer = null;
  OFF.on(async (type, d) => {
    if (type === 'progress') {
      const pill = $('#dl-pill');
      pill.hidden = !d.running;
      if (d.running) $('#dl-text').textContent = `Ukladám offline ${Math.min(d.done + 1, d.total)} / ${d.total}`;
    } else if (type === 'changed') {
      clearTimeout(offRenderTimer);
      offRenderTimer = setTimeout(() => { if ($('.track-row') || route.name === 'offline') render(); else updateOfflineBtns(); }, 150);
    } else if (type === 'outbox' || type === 'online') {
      updateNetBadge();
      if (type === 'online') {
        P.toast(d ? 'Ste opäť online' : 'Ste offline – hrajú skladby uložené v zariadení', d ? 'success' : 'warning');
        if (d) { onBackOnline(); pumpUploads(); scheduleAutoSync(1500); }
        if (!$('#modal-notes.show') && !$('.modal.show')) render();
      }
    } else if (type === 'synced') {
      updateNetBadge();
      P.toast(`Zmeny urobené offline boli odoslané (${d})`, 'success');
      try { await Promise.all([reloadTracks(), reloadPlaylists()]); applyPending(); render(); } catch (e) { /* ignore */ }
      if (OFF.refreshStale) OFF.refreshStale(S.tracks).catch(() => {});
    }
  });
  window.addEventListener('offline', updateNetBadge);


  /* ---------- automatické ukladanie offline ---------- */
  const RECENT_KEY = 'player.off.recent.' + USER.id;
  const recentIds = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { return []; } };
  function noteRecent(id) {
    const n = (S.prefs.offAuto || {}).recent || 0; if (!n) return;
    const l = [id].concat(recentIds().filter(x => x !== id)).slice(0, 200);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(l)); } catch (e) { /* ignore */ }
    scheduleAutoSync(3000);
  }
  /** Skladby, ktoré majú byť podľa nastavení v zariadení. */
  function offWanted() {
    const o = S.prefs.offAuto || {}, ids = new Set();
    if (o.fav) S.tracks.forEach(t => { if (t.fav) ids.add(t.id); });
    (o.pls || []).forEach(pid => { const pl = S.playlists.find(p => p.id === +pid); if (pl) pl.tracks.forEach(id => ids.add(id)); });
    if (o.recent) recentIds().filter(id => S.byId.has(id)).slice(0, o.recent).forEach(id => ids.add(id));
    return [...ids].map(T).filter(Boolean);
  }
  let autoTimer = null;
  function scheduleAutoSync(ms = 2000) { clearTimeout(autoTimer); autoTimer = setTimeout(autoSync, ms); }
  function autoSync() {
    if (!S.loaded || !OFF.supported || !isOn()) return;
    const o = S.prefs.offAuto || {};
    const c = navigator.connection;
    if (o.wifi && c && (c.type === 'cellular' || c.saveData)) return;
    const w = offWanted(), ws = new Set(w.map(t => t.id));
    const miss = w.filter(t => !OFF.has(t.id));
    if (miss.length) OFF.save(miss, { auto: true });
    const cur = current();
    const drop = (OFF.autoIds ? OFF.autoIds() : []).filter(id => !ws.has(id) && !(cur && cur.id === id));
    if (drop.length) OFF.remove(drop);
  }
  setInterval(() => scheduleAutoSync(100), 5 * 60000);
  function toggleAutoPl(id) {
    const o = Object.assign({}, S.prefs.offAuto || {}); const l = (o.pls || []).map(Number);
    o.pls = l.includes(id) ? l.filter(x => x !== id) : l.concat([id]);
    S.prefs.offAuto = o; savePrefs(); scheduleAutoSync(300); renderSidePlaylists();
    P.toast(o.pls.includes(id) ? 'Playlist sa bude automaticky udržiavať offline (aj nové skladby)' : 'Automatické ukladanie playlistu vypnuté – automaticky uložené skladby sa odstránia');
    render();
  }

  /* ---------- kontrola pripravenosti na offline ---------- */
  async function offCheck() {
    const box = $('#off-check'); if (!box) return;
    box.innerHTML = '<div class="small text-body-secondary"><span class="spinner-border spinner-border-sm"></span> Kontrolujem…</div>';
    const r = await OFF.check(S.byId, offWanted());
    if (!$('#off-check')) return;
    const row = (ok, text) => `<li class="${ok ? 'ok' : 'bad'}"><i class="bi ${ok ? 'bi-check-circle-fill text-success' : 'bi-exclamation-triangle-fill text-warning'}"></i> ${text}</li>`;
    box.innerHTML = `<ul class="off-check-list">
      ${row(r.sw, r.sw ? 'Aplikácia beží v offline režime (service worker)' : 'Offline režim nie je aktívny – obnovte stránku (potrebné HTTPS)')}
      ${row(r.shell && r.assets === r.assetsTotal, r.shell && r.assets === r.assetsTotal ? 'Aplikácia je uložená v zariadení' : `Aplikácia nie je celá uložená (${r.assets}/${r.assetsTotal} súborov${r.shell ? '' : ', chýba hlavná stránka'})`)}
      ${row(!r.data.length, !r.data.length ? 'Knižnica a playlisty sú uložené' : 'Chýbajú údaje knižnice')}
      ${row(r.persisted, r.persisted ? 'Úložisko je trvalé – prehliadač ho sám nevymaže' : 'Úložisko nie je trvalé – pri nedostatku miesta ho prehliadač môže vymazať (pomôže inštalácia aplikácie)')}
      ${row(!r.extrasMissing.length, !r.extrasMissing.length ? `Uložené skladby (${r.saved}) majú obaly, texty aj poznámky` : `${r.extrasMissing.length} ${plural(r.extrasMissing.length, 'uloženej skladbe', 'uloženým skladbám', 'uloženým skladbám')} chýba obal, text alebo poznámka`)}
      ${row(!r.wantedMissing.length, !r.wantedMissing.length ? 'Všetko z automatického ukladania je v zariadení' : `Z automatického ukladania ešte chýba ${r.wantedMissing.length} ${plural(r.wantedMissing.length, 'skladba', 'skladby', 'skladieb')}`)}
    </ul>
    <div class="fw-semibold ${r.ok ? 'text-success' : 'text-warning-emphasis'} mb-2">${r.ok ? '✅ Pripravené – všetko funguje aj bez internetu' : 'Niečo chýba'}</div>
    ${r.ok ? '' : `<button class="btn btn-sm btn-primary btn-pill" data-action="off-repair"${isOn() ? '' : ' disabled'}><i class="bi bi-magic"></i> Doplniť chýbajúce</button>${isOn() ? '' : ' <small class="text-body-secondary">(potrebný internet)</small>'}`}`;
  }
  async function offRepair() {
    const box = $('#off-check');
    if (box) box.innerHTML = '<div class="small text-body-secondary"><span class="spinner-border spinner-border-sm"></span> Dopĺňam…</div>';
    await OFF.repair(S.byId, offWanted());
    P.toast('Doplnené. Skladby sa ešte môžu sťahovať na pozadí.', 'success');
    offCheck();
  }
  async function renderOffline(view) {
    viewTitle = 'Offline';
    const list = sortTracks(S.tracks.filter(t => OFF.has(t.id)), 'artist');
    currentList = list;
    const favMiss = S.tracks.filter(t => t.fav && !OFF.has(t.id)).length;
    view.innerHTML = headerHtml({ title: 'Offline', sub: `${list.length} ${plural(list.length, 'skladba', 'skladby', 'skladieb')} v tomto zariadení`,
      actions: list.length ? `<button class="btn btn-primary btn-pill" data-action="play-all"><i class="bi bi-play-fill"></i> Prehrať</button>
        <button class="btn btn-outline-secondary btn-pill" data-action="shuffle-all"><i class="bi bi-shuffle"></i> Náhodne</button>` : '' }) + `
      ${OFF.supported ? '' : '<div class="alert alert-warning">Tento prehliadač nepodporuje ukladanie skladieb (potrebné je HTTPS a moderný prehliadač).</div>'}
      <div class="row g-3 mb-4">
        <div class="col-lg-7"><div class="card h-100"><div class="card-body">
          <h2 class="h5"><i class="bi bi-hdd"></i> Úložisko v zariadení</h2>
          <div id="off-usage" class="small text-body-secondary">Zisťujem…</div>
          <div class="d-flex flex-wrap gap-2 mt-3">
            <button class="btn btn-sm btn-outline-primary btn-pill" data-action="offline-favs"${favMiss ? '' : ' disabled'}><i class="bi bi-heart"></i> Uložiť obľúbené${favMiss ? ` (${favMiss})` : ''}</button>
            <button class="btn btn-sm btn-outline-secondary btn-pill" data-action="offline-all"><i class="bi bi-collection"></i> Uložiť celú knižnicu</button>
            <button class="btn btn-sm btn-outline-danger btn-pill" data-action="offline-clear"${list.length ? '' : ' disabled'}><i class="bi bi-trash"></i> Odstrániť všetko</button>
          </div>
        </div></div></div>
        <div class="col-lg-5"><div class="card h-100"><div class="card-body">
          <h2 class="h5"><i class="bi bi-ui-checks"></i> Pripravenosť na offline</h2>
          <div id="off-check"></div>
          <h2 class="h5 mt-3"><i class="bi bi-arrow-repeat"></i> Synchronizácia</h2>
          <div class="small" id="off-sync"></div>
          <p class="small text-body-secondary mt-2 mb-0">Bez internetu funguje celý prehrávač: knižnica, playlisty, poznámky a uložené skladby. Obľúbené, poznámky, playlisty, nastavenia a história sa uložia v zariadení a odošlú sa hneď, ako budete online. Nahrávanie a úpravy skladieb vyžadujú internet.</p>
        </div></div></div>
      </div>
      <div class="card mb-4"><div class="card-body">
        <h2 class="h5"><i class="bi bi-magic"></i> Automaticky udržiavať v zariadení</h2>
        <p class="small text-body-secondary">Vybrané skladby sa stiahnu samé, keď ste online – aj nové, ktoré pribudnú. Keď výber zrušíte, automaticky uložené skladby sa odstránia (ručne uložené zostanú).</p>
        <div class="row g-2 align-items-end">
          <div class="col-sm-4"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="oa-fav" data-pref="offAuto.fav"><label class="form-check-label" for="oa-fav"><i class="bi bi-heart"></i> Obľúbené</label></div></div>
          <div class="col-sm-4"><label class="small w-100">Naposledy prehrané<select class="form-select form-select-sm" data-pref="offAuto.recent" data-num><option value="0">Neukladať</option><option value="10">10 skladieb</option><option value="25">25 skladieb</option><option value="50">50 skladieb</option><option value="100">100 skladieb</option></select></label></div>
          <div class="col-sm-4"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="oa-wifi" data-pref="offAuto.wifi"><label class="form-check-label" for="oa-wifi">Len cez Wi-Fi (ak to zariadenie vie zistiť)</label></div></div>
        </div>
        ${S.playlists.length ? `<div class="small fw-semibold mt-3 mb-1">Playlisty</div><div class="d-flex flex-wrap gap-2">${orderedPlaylists().map(pl => { const on = ((S.prefs.offAuto || {}).pls || []).map(Number).includes(pl.id); return `<button type="button" class="btn btn-sm btn-pill ${on ? 'btn-primary' : 'btn-outline-secondary'}" data-action="off-auto-pl" data-id="${pl.id}" aria-pressed="${on}"><i class="bi ${on ? 'bi-check2' : 'bi-plus'}"></i> ${esc(pl.name)}</button>`; }).join('')}</div>` : ''}
      </div></div>
      <div id="list"></div>`;
    bindPrefs(view);
    offCheck();
    trackList($('#list', view), list, { context: 'Offline', empty: '<div class="empty"><i class="bi bi-cloud-arrow-down"></i><p>Zatiaľ nemáte nič uložené offline. Pri albume, playliste alebo interpretovi kliknite na „Uložiť offline“, alebo v menu <i class="bi bi-three-dots-vertical"></i> pri skladbe zvoľte „Uložiť offline“.</p></div>' });
    const pend = OFF.pending();
    $('#off-sync', view).innerHTML = (isOn() ? '<span class="text-success"><i class="bi bi-wifi"></i> Online</span>' : '<span class="text-warning"><i class="bi bi-wifi-off"></i> Offline</span>')
      + ` · ${pend ? `čaká na odoslanie: <b>${pend}</b> ${plural(pend, 'zmena', 'zmeny', 'zmien')}${isOn() ? ' <button class="btn btn-link btn-sm p-0 align-baseline" data-action="offline-sync">Odoslať teraz</button>' : ''}` : 'všetky zmeny sú odoslané'}`;
    const u = await OFF.usage();
    const box = $('#off-usage', view); if (!box) return;
    const pct = u.quota ? Math.min(100, Math.round(u.usage / u.quota * 100)) : 0;
    box.innerHTML = `<div class="d-flex justify-content-between"><span>Skladby offline: <b>${u.count}</b> · ${fmtBytes(u.music)}</span>${u.quota ? `<span>voľné ${fmtBytes(u.quota - u.usage)}</span>` : ''}</div>
      ${u.quota ? `<div class="progress my-2" style="height:8px" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" style="width:${Math.max(1, pct)}%"></div></div>
      <div>Prehrávač v tomto prehliadači využíva ${fmtBytes(u.usage)} z ${fmtBytes(u.quota)} dostupných.</div>` : ''}
      <div class="mt-1">${u.persisted ? '<i class="bi bi-shield-check text-success"></i> Prehliadač uložené skladby sám nevymaže.' : '<i class="bi bi-info-circle"></i> Pri nedostatku miesta ich prehliadač môže vymazať. Nainštalovaná aplikácia (PWA) má úložisko spoľahlivejšie.'}</div>`;
  }

  // odhlásenie: najprv odoslať zmeny, potom vymazať súkromné dáta uložené v zariadení
  $$('form[action$="logout.php"]').forEach(f => f.addEventListener('submit', async (e) => {
    if (f.dataset.ready) return;
    e.preventDefault();
    if (!isOn()) { P.toast('Na odhlásenie je potrebný internet.', 'warning'); return; }
    if (OFF.pending()) await OFF.flush();
    if (OFF.ids().length && !window.confirm('Odhlásením sa z tohto zariadenia odstránia aj skladby uložené offline. Pokračovať?')) return;
    await OFF.clearPrivate();
    f.dataset.ready = '1'; leaving = true; f.submit();
  }));

  // ------------------------------------------------------------------ upload

  /* ---------- cieľ nahrávania (výber na stránke Nahrať – hlavne pre mobil, kde nejde ťahanie) ---------- */
  const UPDEST = { v: '' };
  try { UPDEST.v = sessionStorage.getItem('player.upDest') || ''; } catch (e) { /* ignore */ }
  function upDestParse(v) {
    if (!v) return null;
    if (v.startsWith('grp:')) { const fid = v.slice(4); return !fid || folders().some(f => f.id === fid) ? { kind: 'grp', fid } : null; }
    if (v.startsWith('pl:')) { const [, id, base = ''] = v.split(':'); const pl = S.playlists.find(p => p.id === +id); if (!pl) return null; return { kind: 'pl', plId: pl.id, base: base && plTree(pl.id).f.some(f => f.id === base) ? base : '' }; }
    return null;
  }
  function upDestOptions() {
    const o = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;
    let h = o('', 'Nezaraďovať – len do knižnice');
    h += '<optgroup label="Priečinky → playlisty (a zložky)">' + o('grp:', 'Playlisty (hlavná úroveň)');
    const walk = (pid, d) => folderChildren(pid).fs.forEach(f => { h += o('grp:' + f.id, '  '.repeat(d + 1) + '📁 ' + f.name); walk(f.id, d + 1); });
    walk('', 0);
    h += o('__newf', '＋ Nová zložka…') + '</optgroup><optgroup label="Do playlistu (podpriečinky → zložky v playliste)">';
    orderedPlaylists().forEach(pl => {
      h += o('pl:' + pl.id + ':', '🎵 ' + pl.name);
      const tree = plTree(pl.id);
      const w2 = (pid, d) => plFolderKids(tree, pid).forEach(f => { h += o('pl:' + pl.id + ':' + f.id, '  '.repeat(d + 1) + '📁 ' + f.name); w2(f.id, d + 1); });
      w2('', 0);
    });
    return h + o('__newpl', '＋ Nový playlist…') + '</optgroup>';
  }
  function upDestHelp(v) {
    const d = upDestParse(v);
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const tip = ios ? ' <span class="text-warning-emphasis">Na iPhone/iPade sa dajú vybrať len súbory, nie celý priečinok – vyberte preto cieľ tu.</span>' : '';
    if (!d) return 'Skladby sa len pridajú do knižnice.' + tip;
    if (d.kind === 'grp') { const f = folders().find(x => x.id === d.fid); return `Každý vybraný priečinok sa stane playlistom${f ? ` v zložke „${esc(f.name)}“` : ''}, nadradené priečinky zložkami. Voľné súbory pôjdu do playlistu, ktorého názov zadáte. Existujúce s rovnakým názvom sa použijú znova.` + tip; }
    const pl = S.playlists.find(p => p.id === d.plId), bf = d.base ? plTree(d.plId).f.find(f => f.id === d.base) : null;
    return `Skladby sa pridajú do playlistu „${esc(pl.name)}“${bf ? ` do zložky „${esc(bf.name)}“` : ''}; podpriečinky sa stanú zložkami v playliste.` + tip;
  }
  /** Pripraví cieľ podľa výberu; false = používateľ zrušil. */
  async function upDestPrepare(files) {
    const d = upDestParse(UPDEST.v); if (!d) return null;
    if (d.kind === 'grp' && files.some(f => !f.path)) {
      const name = await promptDlg('Názov playlistu pre vybrané súbory', 'Nahraté ' + new Date().toLocaleDateString('sk-SK'), 'Nahrať');
      if (!name) return false;
      d.looseName = name;
    }
    return d;
  }
  function renderUpload(view) {
    viewTitle = 'Nahrať hudbu';
    const fm = S.formats;
    const native = Object.keys(fm).filter(k => fm[k].native);
    const other = Object.keys(fm).filter(k => !fm[k].native);
    view.innerHTML = headerHtml({ title: 'Nahrať hudbu', sub: `Max. veľkosť súboru: ${fmtBytes(S.maxUpload)}` }) + `
      <div class="card mb-3 up-dest"><div class="card-body">
        <label class="form-label fw-semibold mb-1" for="up-dest"><i class="bi bi-diagram-3"></i> Kam zaradiť nahraté skladby</label>
        <select class="form-select" id="up-dest">${upDestOptions()}</select>
        <div class="form-text" id="up-dest-help"></div>
      </div></div>
      <div class="drop-zone" id="drop">
        <input type="file" id="file-input" multiple accept="audio/*,.lrc,${Object.keys(fm).map(e => '.' + e).join(',')}" hidden>
        <input type="file" id="folder-input" webkitdirectory directory multiple hidden>
        <i class="bi bi-cloud-arrow-up"></i>
        <div class="fs-5 fw-semibold"><span class="dz-mouse">Pretiahnite sem súbory alebo celé priečinky</span><span class="dz-touch">Vyberte skladby alebo celý priečinok</span></div>
        <div class="text-body-secondary small mb-3">Priečinky sa prehľadajú aj s podpriečinkami. Názov, interpret, album a obal sa načítajú z tagov; ak album chýba, použije sa názov priečinka.</div>
        <div class="d-flex gap-2 flex-wrap justify-content-center">
          <button type="button" class="btn btn-primary btn-pill" id="pick-files"><i class="bi bi-file-earmark-music"></i> Vybrať súbory</button>
          <button type="button" class="btn btn-outline-primary btn-pill" id="pick-folder"><i class="bi bi-folder2-open"></i> Vybrať priečinok</button>
        </div>
      </div>
      <div class="my-3"></div>
      <div id="upload-list" class="upload-list"></div>
      <div class="card mt-4"><div class="card-body small">
        <h2 class="h6"><i class="bi bi-info-circle"></i> Podporované formáty</h2>
        <p class="mb-1"><strong>Prehrávajú sa priamo v prehliadači:</strong> ${native.map(x => x.toUpperCase()).join(', ')}.</p>
        <p class="mb-1"><strong>Bez konverzie ich prehliadače väčšinou neprehrajú:</strong> ${other.map(x => x.toUpperCase()).join(', ')}.
          ${S.ffmpeg ? '<span class="text-success">Server má ffmpeg, preto sa tieto formáty pri nahraní automaticky skonvertujú do MP3.</span>'
            : '<span class="text-warning">Server nemá ffmpeg, takže tieto súbory sa uložia, ale prehrať ich možno nepôjde (Safari zvládne AIFF a ALAC).</span>'}</p>
        <p class="mb-0 text-body-secondary">Pozn.: FLAC a OPUS na starších iPhonoch (iOS &lt; 17) nemusia fungovať; MP3 a AAC/M4A fungujú všade.</p>
      </div></div>`;
    const input = $('#file-input', view), drop = $('#drop', view);
    const sel = $('#up-dest', view);
    if (route.arg && UPDEST.fromHash !== location.hash) { UPDEST.v = route.arg; UPDEST.fromHash = location.hash; }
    sel.value = UPDEST.v; if (sel.value !== UPDEST.v) { UPDEST.v = ''; sel.value = ''; }
    const help = () => { $('#up-dest-help', view).innerHTML = upDestHelp(UPDEST.v); };
    help();
    sel.addEventListener('change', async () => {
      if (sel.value === '__newpl' || sel.value === '__newf') {
        const isPl = sel.value === '__newpl';
        const name = await promptDlg(isPl ? 'Nový playlist' : 'Nová zložka playlistov', '', 'Vytvoriť');
        if (!name) { sel.value = UPDEST.v; return; }
        if (isPl) { const r = await P.api('playlist_create', { name: name.slice(0, 120) }); S.playlists.push({ id: r.id, name: name.slice(0, 120), tracks: [] }); renderSidePlaylists(); UPDEST.v = 'pl:' + r.id + ':'; }
        else { const fid = ensureGroupFolder('', [name]); savePrefs(); renderSidePlaylists(); UPDEST.v = 'grp:' + fid; }
        sel.innerHTML = upDestOptions(); sel.value = UPDEST.v;
      } else UPDEST.v = sel.value;
      try { sessionStorage.setItem('player.upDest', UPDEST.v); } catch (e) { /* ignore */ }
      help();
    });
    const go = async (files) => { const dest = await upDestPrepare(files); if (dest !== false) queueUploads(files, dest); };
    input.addEventListener('change', () => { go([...input.files].map(f => ({ file: f, path: '' }))); input.value = ''; });
    $('#pick-files', view).addEventListener('click', () => input.click());
    $('#pick-folder', view).addEventListener('click', () => $('#folder-input', view).click());
    $('#folder-input', view).addEventListener('change', (e) => {
      const files = [...e.target.files].map(f => ({ file: f, path: (f.webkitRelativePath || '').split('/').slice(0, -1).join('/') }));
      if (!files.length) P.toast('Priečinok je prázdny alebo ho prehliadač nevie načítať', 'warning');
      go(files); e.target.value = '';
    });
    drawUploads();
  }

  /** Prečíta súbory z pretiahnutých položiek – aj z priečinkov a podpriečinkov. */
  async function filesFromDrop(dt) {
    const items = dt.items ? [...dt.items] : [];
    const entries = items.map(i => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    if (!entries.length) return [...(dt.files || [])].map(f => ({ file: f, path: '' }));
    const out = [];
    const readAll = (reader) => new Promise(res => {
      const all = [];
      const step = () => reader.readEntries(batch => { if (!batch.length) res(all); else { all.push(...batch); step(); } }, () => res(all));
      step();
    });
    async function walk(entry, path) {
      if (entry.isFile) {
        await new Promise(res => entry.file(f => { out.push({ file: f, path }); res(); }, () => res()));
      } else if (entry.isDirectory) {
        const children = await readAll(entry.createReader());
        for (const c of children) await walk(c, path ? path + '/' + entry.name : entry.name);
      }
    }
    for (const en of entries) await walk(en, '');
    return out;
  }

  // pretiahnutie súborov kamkoľvek do aplikácie
  (() => {
    const ov = $('#drop-overlay'); let depth = 0;
    const isFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    const label = $('div > div', ov);
    let hl = null;
    const mark = (el) => { if (hl === el) return; if (hl) hl.classList.remove('drop-target'); hl = el; if (el) el.classList.add('drop-target'); };
    document.addEventListener('dragenter', (e) => { if (!isFiles(e)) return; e.preventDefault(); depth++; ov.classList.add('show'); });
    document.addEventListener('dragover', (e) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      const tg = dropTarget(e.target);
      mark(tg ? tg.el : null);
      label.textContent = tg ? tg.label : 'Pustite súbory alebo priečinky na nahratie';
      ov.classList.toggle('targeted', !!tg);
    });
    document.addEventListener('dragleave', (e) => { if (!isFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) { ov.classList.remove('show'); mark(null); } });
    document.addEventListener('drop', async (e) => {
      if (!isFiles(e) || e.target.closest('#note-editor')) { ov.classList.remove('show'); depth = 0; mark(null); return; }
      e.preventDefault(); depth = 0; ov.classList.remove('show'); mark(null);
      const tg = dropTarget(e.target);
      const files = await filesFromDrop(e.dataTransfer);
      if (tg) {
        const dest = Object.assign({}, tg.dest);
        if (dest.kind === 'grp' && files.some(f => !f.path)) {
          const name = await promptDlg('Názov playlistu pre voľné súbory', 'Nahraté ' + new Date().toLocaleDateString('sk-SK'), 'Nahrať');
          if (!name) return;
          dest.looseName = name;
        }
        const n = queueUploads(files, dest);
        if (n) P.toast(`Nahrávam ${n} ${plural(n, 'skladbu', 'skladby', 'skladieb')} → ${tg.short}. Priebeh vidíte v „Nahrať hudbu“.`, 'secondary', 5000);
        return;
      }
      if (route.name !== 'upload') { location.hash = '#upload'; queueUploads(files); return; }
      const dest = await upDestPrepare(files); if (dest !== false) queueUploads(files, dest);
    });
  })();

  // ------------------------------------------------------------------ nahratie pretiahnutím priamo do playlistu / zložky
  /**
   * Kam sa pustili súbory:
   *  - playlist (stránka playlistu, playlist v strome / v ľavom menu) → skladby sa pridajú do playlistu, podpriečinky = zložky v playliste;
   *    pustené na zložku v playliste → do tej zložky.
   *  - zložka playlistov (stránka zložky, zložka v strome / menu, stránka Playlisty) → posledný priečinok = playlist, priečinky nad ním = zložky.
   * Existujúce zložky a playlisty s rovnakým názvom sa použijú, nové sa vytvoria.
   */
  function dropTarget(el) {
    if (!el || !el.closest) return null;
    if (el.closest('#modal-dialog, #modal-notes, #note-editor, .drop-zone')) return null;
    const plName = (id) => (S.playlists.find(p => p.id === +id) || {}).name || 'playlist';
    const fName = (id) => (folders().find(f => f.id === id) || {}).name || 'zložka';
    const leaf = el.closest('[data-tree-item^="p:"], [data-pl-link]');
    if (leaf) { const id = +(leaf.dataset.plLink || leaf.dataset.treeItem.slice(2)); return { el: leaf, dest: { kind: 'pl', plId: id, base: '' }, label: `Pustite do playlistu „${plName(id)}“`, short: `playlist „${plName(id)}“` }; }
    const fol = el.closest('[data-tree-item^="f:"], [data-folder-link]');
    if (fol) {
      const id = fol.dataset.folderLink || fol.dataset.treeItem.slice(2), row = fol.querySelector(':scope > .tree-row') || fol;
      return { el: row, dest: { kind: 'grp', fid: id }, label: `Pustite do zložky „${fName(id)}“ – priečinky sa stanú playlistami`, short: `zložka „${fName(id)}“` };
    }
    if (!el.closest('#view')) return null;
    if (route.name === 'playlist') {
      const pl = S.playlists.find(p => p.id === +route.arg); if (!pl) return null;
      const pf = el.closest('[data-plf-id]');
      if (pf) { const fn = (plTree(pl.id).f.find(x => x.id === pf.dataset.plfId) || {}).name; return { el: $('.plf-head', pf), dest: { kind: 'pl', plId: pl.id, base: pf.dataset.plfId }, label: `Pustite do zložky „${fn}“ v playliste „${pl.name}“`, short: `„${pl.name} › ${fn}“` }; }
      return { el: $('#view'), dest: { kind: 'pl', plId: pl.id, base: '' }, label: `Pustite do playlistu „${pl.name}“ – podpriečinky sa stanú zložkami`, short: `playlist „${pl.name}“` };
    }
    if (route.name === 'folder' && folders().some(f => f.id === route.arg)) return { el: $('#view'), dest: { kind: 'grp', fid: route.arg }, label: `Pustite do zložky „${fName(route.arg)}“ – priečinky sa stanú playlistami`, short: `zložka „${fName(route.arg)}“` };
    if (route.name === 'playlists') return { el: $('#view'), dest: { kind: 'grp', fid: '' }, label: 'Pustite sem – každý priečinok sa stane playlistom, nadradené priečinky zložkami', short: 'Playlisty' };
    return null;
  }
  const nm = (x) => norm(String(x || '')).trim();
  /** Zložka playlistov podľa cesty názvov (existujúca alebo nová). */
  function ensureGroupFolder(parent, names) {
    let cur = parent || '';
    for (const n of names) {
      let f = folders().find(x => (x.parent || '') === cur && nm(x.name) === nm(n));
      if (!f) { f = { id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: n.slice(0, 80), parent: cur }; S.prefs.folders = folders().concat([f]); FOLD_OPEN.add(f.id); }
      cur = f.id;
    }
    saveFoldOpen();
    return cur;
  }
  /** Zložka vnútri playlistu podľa cesty názvov. */
  function ensurePlFolder(plId, parent, names) {
    const tree = plTree(plId);
    let cur = parent || '';
    for (const n of names) {
      let f = tree.f.find(x => (x.parent || '') === cur && nm(x.name) === nm(n));
      if (!f) { f = { id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: n.slice(0, 80), parent: cur }; tree.f.push(f); }
      cur = f.id;
    }
    return { tree, fid: cur };
  }
  let placeChain = Promise.resolve();
  window.PlayerDebug = { api: (a, d, o) => P.api(a, d, o), lyrics: (id) => openLyrics(T(id)), zipManifest: (k) => zipTreeManifest(k), karaoke: () => KARA.on, recover: (r) => recover(r), rec: () => ({ tries: REC.tries, intr: REC.intr, waitOnline: REC.waitOnline }), wanted: () => offWanted().map(t => t.id), track: (id) => T(id), trim: (id) => openTrim(T(id)), cur: () => (current() || {}).id, snap: () => profileSnapshot(), applyProfile: (d) => profileApply(d), prefs: () => S.prefs, setPref: (k, v) => setPref(k, v), itemNote: (k) => itemNote(k), ed: () => ({ dur: TRIM.dur, s: TRIM.s, e: TRIM.e, cur: TRIM.cur, undo: TRIM.undo.length, redo: TRIM.redo.length, ch: TRIM.buf ? TRIM.buf.numberOfChannels : 0, ready: !!TRIM.buf, busy: TRIM.busy, peak: TRIM.buf ? TRIM.buf.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0) : 0 }), edSet: (o) => { Object.assign(TRIM, o); trimUi(); } };
  window.PlayerUpload = { queue: (files, dest) => queueUploads(files, dest), target: (el) => { const t = dropTarget(el); return t && t.dest; } };
  async function placeUploaded(item, tid) {
    const d = item.dest; if (!d) return;
    let segs = (item.path || '').split('/').map(x => x.trim()).filter(Boolean);
    let plId = d.plId;
    if (d.kind === 'grp') {
      const plNameWanted = segs.length ? segs[segs.length - 1] : (d.looseName || 'Nahraté');
      const fid = ensureGroupFolder(d.fid, segs.slice(0, -1));
      let pl = S.playlists.find(p => nm(p.name) === nm(plNameWanted) && folderOf('p:' + p.id) === fid);
      if (!pl) {
        const r = await P.api('playlist_create', { name: plNameWanted.slice(0, 120) }, { noQueue: true });
        pl = { id: r.id, name: plNameWanted.slice(0, 120), tracks: [] };
        S.playlists.push(pl);
        const m = Object.assign({}, S.prefs.inFolder || {}); if (fid) m['p:' + pl.id] = fid; S.prefs.inFolder = m;
      }
      plId = pl.id; segs = [];
      savePrefs();
    }
    const pl = S.playlists.find(p => p.id === plId); if (!pl) return;
    await P.api('playlist_add', { id: plId, track_ids: [tid] }, { noQueue: true });
    pl.tracks.push(tid);
    if (d.kind === 'pl' && segs.length && nm(segs[0]) === nm(pl.name)) segs = segs.slice(1); // pustený priečinok s menom playlistu
    if (segs.length || d.base) {
      const { tree, fid } = ensurePlFolder(plId, d.base, segs);
      if (fid) tree.of[tid] = fid;
      savePlTree(plId, tree);
    }
    if ((route.name === 'playlist' && +route.arg === plId) || ['playlists', 'folder'].includes(route.name)) { clearTimeout(placeUploaded.t); placeUploaded.t = setTimeout(() => { renderSidePlaylists(); render(); }, 300); }
  }

  const uploads = [];
  let uploadsRunning = 0;
  /* ---------- nahrávanie bez internetu: fronta v IndexedDB, odošle sa po pripojení (aj po zatvorení aplikácie) ---------- */
  const UPQ = (() => {
    let dbp = null;
    const db = () => dbp || (dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no idb'));
      const r = indexedDB.open('player-upq-' + USER.id, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'k' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('items', mode); const out = fn(t.objectStore('items')); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }); };
    return {
      put: (it) => tx('readwrite', st => st.put({ k: it.k, file: it.file, path: it.path, dest: it.dest || null, lrc: it.lrc || null, at: Date.now() })).catch(() => {}),
      del: (k) => tx('readwrite', st => st.delete(k)).catch(() => {}),
      all: () => tx('readonly', st => st.getAll()).catch(() => [])
    };
  })();
  async function restoreUploads() {
    const items = await UPQ.all();
    if (!items || !items.length) return;
    const have = new Set(uploads.map(u => u.k));
    let n = 0;
    items.forEach(it => {
      if (have.has(it.k) || !it.file) return;
      const ext = (it.file.name.split('.').pop() || '').toLowerCase();
      uploads.push({ k: it.k, file: it.file, path: it.path || '', ext, status: 'čaká', progress: 0, error: null, warn: 'Obnovené – čakalo na internet', lrc: it.lrc || null, dest: it.dest || null });
      n++;
    });
    if (!n) return;
    P.toast(`Pokračujem v nahrávaní: ${n} ${plural(n, 'skladba čakala', 'skladby čakali', 'skladieb čakalo')} na internet`, 'secondary', 5000);
    drawUploads(); pumpUploads();
  }

  function queueUploads(files, dest = null) {
    let added = 0;
    const exts = Object.keys(S.formats);
    let skipped = 0;
    // texty .lrc s rovnakým názvom ako skladba sa nahrajú spolu so skladbou
    const base = (f, path) => ((path || '') + '/' + f.name.replace(/\.[^.]+$/, '')).toLowerCase();
    const lrcs = new Map();
    files.forEach(({ file: f, path }) => { if (/\.lrc$/i.test(f.name) && f.size < 300000) lrcs.set(base(f, path), f); });
    files.forEach(({ file: f, path }) => {
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (ext === 'lrc' && lrcs.size) return;
      if (!exts.includes(ext)) { skipped++; return; }
      const item = { k: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), file: f, path: path || '', ext, status: 'čaká', progress: 0, error: null, warn: null, lrc: lrcs.get(base(f, path)) || null, dest };
      added++;
      if (f.size > S.maxUpload) { item.status = 'chyba'; item.error = 'Príliš veľký súbor (' + fmtBytes(f.size) + ')'; }
      else if (!S.formats[ext].native && !S.ffmpeg) item.warn = 'Tento formát prehliadač možno neprehrá.';
      if (item.status === 'čaká') UPQ.put(item);
      uploads.push(item);
    });
    if (skipped) P.toast(`Preskočené súbory, ktoré nie sú hudba: ${skipped}`, 'secondary');
    if (added && !isOn()) P.toast('Ste offline – súbory sa nahrajú automaticky, keď bude internet (aj keď aplikáciu zatvoríte).', 'warning', 6000);
    drawUploads();
    pumpUploads();
    return added;
  }
  function drawUploads() {
    const box = $('#upload-list'); if (!box) return;
    if (!uploads.length) { box.innerHTML = ''; return; }
    const done = uploads.filter(u => u.status === 'hotovo').length;
    box.innerHTML = `<div class="d-flex justify-content-between align-items-center mb-2"><strong>Nahrané ${done} / ${uploads.length}</strong>
      <button class="btn btn-sm btn-link" id="clear-uploads">Vyčistiť zoznam</button></div>` + uploads.map((u, i) => `
      <div class="upload-item ${u.status === 'chyba' ? 'err' : u.status === 'hotovo' ? 'ok' : ''}">
        <div class="d-flex justify-content-between gap-2"><span class="text-truncate">${esc(u.title || u.file.name)}${u.path ? `<small class="text-body-secondary d-block text-truncate"><i class="bi bi-folder2"></i> ${esc(u.path)}</small>` : ''}</span><small class="text-nowrap">${u.status === 'čaká' && !isOn() ? '<i class="bi bi-wifi-off"></i> čaká na internet' : esc(u.status)}</small></div>
        ${u.error ? `<small class="text-danger">${esc(u.error)}</small>` : u.warn ? `<small class="text-warning">${esc(u.warn)}</small>` : ''}
        <div class="progress mt-1" style="height:4px"><div class="progress-bar" style="width:${u.progress}%"></div></div></div>`).join('');
    $('#clear-uploads').onclick = () => { for (let i = uploads.length - 1; i >= 0; i--) if (!['nahráva sa', 'čítam tagy'].includes(uploads[i].status)) { UPQ.del(uploads[i].k); uploads.splice(i, 1); } drawUploads(); };
  }
  let pumpTimer = null;
  function pumpUploads() {
    clearTimeout(pumpTimer);
    if (!isOn()) { drawUploads(); return; }
    while (uploadsRunning < 2) {
      const now = Date.now();
      const item = uploads.find(u => u.status === 'čaká' && !(u.retryAt > now));
      if (!item) { const w = uploads.filter(u => u.status === 'čaká' && u.retryAt > now); if (w.length) pumpTimer = setTimeout(pumpUploads, Math.max(1000, Math.min(...w.map(u => u.retryAt)) - now)); break; }
      uploadsRunning++;
      uploadOne(item).finally(async () => {
        uploadsRunning--; drawUploads(); pumpUploads();
        if (!uploads.some(u => ['čaká', 'nahráva sa', 'čítam tagy'].includes(u.status)) && uploadsRunning === 0) {
          if (item.dest) { await placeChain; await reloadPlaylists().catch(() => {}); const ok = uploads.filter(u => u.dest && u.status === 'hotovo').length; if (ok) P.toast(`Hotovo – nahrané a zaradené: ${ok}`, 'success'); }
          render();
        }
      });
    }
  }
  function readTags(file) {
    return new Promise(resolve => {
      if (!window.jsmediatags) return resolve({});
      try {
        window.jsmediatags.read(file, { onSuccess: (r) => resolve(r.tags || {}), onError: () => resolve({}) });
      } catch (e) { resolve({}); }
    });
  }
  function readDuration(file) {
    return new Promise(resolve => {
      const a = document.createElement('audio');
      const url = URL.createObjectURL(file);
      const done = (v) => { URL.revokeObjectURL(url); resolve(v); };
      a.preload = 'metadata';
      a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : 0);
      a.onerror = () => done(0);
      setTimeout(() => done(0), 8000);
      a.src = url;
    });
  }
  async function uploadOne(item) {
    item.status = 'čítam tagy'; drawUploads();
    const [tags, duration] = await Promise.all([readTags(item.file), readDuration(item.file)]);
    const fd = new FormData();
    fd.append('file', item.file, item.file.name);
    const tn = String(tags.track || '').split('/')[0];
    const folders = (item.path || '').split('/').filter(Boolean);
    const folderAlbum = folders.length ? folders[folders.length - 1].replace(/^\s*(\d{4})\s*[-–]\s*/, '').trim() : '';
    const fields = { title: tags.title, artist: tags.artist, album: tags.album || folderAlbum, genre: tags.genre, year: String(tags.year || '').slice(0, 4), track_no: tn, duration };
    Object.entries(fields).forEach(([k, v]) => { if (v) fd.append(k, typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : v); });
    if (tags.title) item.title = (tags.artist ? tags.artist + ' – ' : '') + tags.title;
    let lyrics = '';
    if (item.lrc) { try { lyrics = (await item.lrc.text()).replace(/^\uFEFF/, ''); } catch (e) { /* ignore */ } }
    if (!lyrics && tags.lyrics) lyrics = typeof tags.lyrics === 'string' ? tags.lyrics : (tags.lyrics.lyrics || '');
    if (lyrics) fd.append('lyrics', lyrics.slice(0, 200000));
    if (tags.picture && tags.picture.data && tags.picture.data.length) {
      fd.append('cover', new Blob([new Uint8Array(tags.picture.data)], { type: tags.picture.format || 'image/jpeg' }), 'cover');
    }
    item.status = 'nahráva sa'; drawUploads();
    try {
      const res = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', BASE + 'api.php?action=upload');
        xhr.setRequestHeader('X-CSRF-Token', window.PLAYER_CSRF);
        xhr.upload.onprogress = (e) => { if (e.lengthComputable) { item.progress = Math.round(e.loaded / e.total * 100); const bars = $$('#upload-list .progress-bar'); const idx = uploads.indexOf(item); if (bars[idx]) bars[idx].style.width = item.progress + '%'; } };
        xhr.onload = () => { let j = null; try { j = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
          if (xhr.status >= 200 && xhr.status < 300 && j && j.track) resolve(j); else reject(new Error((j && j.error) || (xhr.status === 413 ? 'Súbor je pre server príliš veľký' : 'Chyba ' + xhr.status))); };
        xhr.onerror = () => { const e = new Error('Chyba siete'); e.network = true; reject(e); };
        xhr.send(fd);
      });
      UPQ.del(item.k); if (/^(Obnovené|Čaká)/.test(item.warn || '')) item.warn = null;
      S.tracks.push(res.track); S.byId.set(res.track.id, res.track);
      if (S.prefs.rg) RG.enqueue(res.track.id);
      item.status = 'hotovo'; item.progress = 100; item.title = (res.track.artist ? res.track.artist + ' – ' : '') + res.track.title;
      if (item.dest) {
        const tid = res.track.id;
        placeChain = placeChain.then(() => placeUploaded(item, tid)).catch(err => { item.warn = 'Nahrané, ale nepridané do playlistu: ' + err.message; });
        await placeChain;
      }
    } catch (e) {
      if (e.network) {
        // bez internetu / server nedostupný – skúsiť znova neskôr (súbor zostáva uložený v zariadení)
        item.status = 'čaká'; item.progress = 0; item.retryAt = Date.now() + 15000; item.warn = 'Čaká na internet';
        if (P.netFail) P.netFail();
      } else { item.status = 'chyba'; item.error = e.message; UPQ.del(item.k); }
    }
  }

  // ------------------------------------------------------------------ nastavenia
  /** Nastavenia rozdelené do kategórií + vyhľadávanie. */
  function setupSettingsNav(view) {
    let tab = 'look';
    try { tab = localStorage.getItem('player.setTab') || 'look'; } catch (e) { /* ignore */ }
    if (S.offerPasskey) tab = 'account';
    const secs = $$('.set-sec', view);
    if (!secs.some(x => x.dataset.sec === tab)) tab = 'look';
    const show = () => {
      const q = norm($('#set-q', view).value.trim());
      view.querySelector('.set-layout').classList.toggle('searching', !!q);
      $$('[data-set-tab]', view).forEach(b => { b.classList.toggle('active', !q && b.dataset.setTab === tab); b.setAttribute('aria-current', !q && b.dataset.setTab === tab ? 'true' : 'false'); });
      let any = false;
      secs.forEach(sec => {
        if (!q) { sec.hidden = sec.dataset.sec !== tab; sec.querySelectorAll('.set-hide').forEach(el => el.classList.remove('set-hide')); return; }
        let secHit = false;
        sec.querySelectorAll('.set-card').forEach(card => {
          const title = norm(card.querySelector('h2') ? card.querySelector('h2').textContent : '');
          const rows = card.querySelectorAll('.form-check, .guard-row, label.small, .row > [class*="col"]');
          let hit = title.includes(q) || norm(sec.getAttribute('aria-label')).includes(q);
          rows.forEach(r => { const m = hit || norm(r.textContent).includes(q); r.classList.toggle('set-hide', !m); });
          if (!hit) hit = [...rows].some(r => !r.classList.contains('set-hide')) || norm(card.textContent).includes(q);
          if (hit && !rows.length) hit = norm(card.textContent).includes(q);
          card.classList.toggle('set-hide', !hit);
          if (hit) { secHit = true; if (![...rows].some(r => !r.classList.contains('set-hide'))) rows.forEach(r => r.classList.remove('set-hide')); }
        });
        sec.hidden = !secHit; any = any || secHit;
      });
      view.querySelector('.set-none').hidden = !q || any;
    };
    view.querySelector('.set-nav').addEventListener('click', (e) => {
      const b = e.target.closest('[data-set-tab]'); if (!b) return;
      tab = b.dataset.setTab; $('#set-q', view).value = '';
      try { localStorage.setItem('player.setTab', tab); } catch (err) { /* ignore */ }
      show();
      b.scrollIntoView({ block: 'nearest', inline: 'center' });
      if (window.innerWidth < 992) view.querySelector('.set-body').scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    $('#set-q', view).addEventListener('input', show);
    show();
  }
  // ------------------------------------------------------------------ profily nastavení (uložené v účte na webe)
  const PROFILE_SKIP = ['smart', 'folders', 'inFolder', 'plTree', 'plOrder', 'trackEnd', 'eqUser', 'tpTrack'];
  const PROFILE_LS = ['player.car.theme', 'player.theme', 'player.eq2', 'player.dockNote', 'player.side.w', 'player.side.closed', 'player.folders.open', 'player.plf.closed', 'player.statsDays', 'player.setTab', 'player.inote.closed', 'player.noteColor', 'player.trimKbps', 'player.ctxGrp', 'player.stage.each'];
  function profileSnapshot() {
    const prefs = JSON.parse(JSON.stringify(S.prefs));
    PROFILE_SKIP.forEach(k => delete prefs[k]);
    if (prefs.protect) delete prefs.protect.pin;
    const ls = {};
    PROFILE_LS.forEach(k => { try { const v = localStorage.getItem(k); if (v !== null) ls[k] = v; } catch (e) { /* ignore */ } });
    return {
      v: 1, savedAt: new Date().toISOString(), device: guessDevice(), prefs, ls,
      player: { vol: audio.volume, muted: audio.muted, shuffle: S.shuffle, repeat: S.repeat, rate: S.rate || 1, sort: S.sort },
      ui: { sideMini: document.body.classList.contains('side-mini') }
    };
  }
  async function profileApply(data) {
    if (!data || typeof data !== 'object' || !data.prefs) throw new Error('Profil je poškodený.');
    const keep = {}; PROFILE_SKIP.forEach(k => { keep[k] = S.prefs[k]; });
    const pin = S.prefs.protect ? S.prefs.protect.pin : '';
    const next = mergePrefs(PREF_DEFAULTS, data.prefs);
    Object.assign(next, keep);
    next.protect.pin = pin || '';
    if (next.protect.on && pin) next.protect.on = !!S.prefs.protect.on; // zámok s PIN-om nezapínať/nevypínať cudzím profilom
    S.prefs = next;
    try {
      PROFILE_LS.forEach(k => { if (data.ls && typeof data.ls[k] === 'string') localStorage.setItem(k, data.ls[k]); else localStorage.removeItem(k); });
      const st = loadState() || {};
      const pl = data.player || {};
      ['vol', 'muted', 'shuffle', 'repeat', 'rate', 'sort'].forEach(k => { if (k in pl) st[k] = pl[k]; });
      if (pl.vol !== undefined) { audio.volume = Math.min(1, Math.max(0, +pl.vol || 0)); audio.muted = !!pl.muted; }
      if (st.queue) localStorage.setItem(STORE_KEY, JSON.stringify(Object.assign({}, st, { pos: audio.currentTime || st.pos || 0 })));
      localStorage.setItem(PREFS_KEY, JSON.stringify(S.prefs));
    } catch (e) { /* ignore */ }
    clearTimeout(prefsTimer); prefsTimer = null;
    await P.api('prefs_save', { prefs: S.prefs });
  }
  async function loadProfiles(view) {
    const box = $('#prof-list', view); if (!box) return;
    let r; try { r = await P.api('profiles'); } catch (e) { box.innerHTML = `<li class="list-group-item small text-body-secondary"><i class="bi bi-wifi-off"></i> ${isOn() ? esc(e.message) : 'Profily sú uložené na webe – uložiť a načítať ich môžete, keď budete online. Ostatné nastavenia fungujú aj offline a na server sa pošlú po pripojení.'}</li>`; $('#prof-add', view).disabled = !isOn(); return; }
    if (!box.isConnected) return;
    const fmt = (d) => { try { return new Date(d.replace(' ', 'T')).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return d; } };
    box.innerHTML = r.profiles.length ? r.profiles.map(x => `<li class="list-group-item prof-row" data-prof="${x.id}">
        <div class="prof-info"><div class="fw-semibold text-truncate"><i class="bi bi-person-badge"></i> ${esc(x.name)}</div><div class="small text-body-secondary">Uložené ${esc(fmt(x.updated_at))}</div></div>
        <div class="prof-btns">
          <button type="button" class="btn btn-sm btn-primary btn-pill" data-prof-act="load"><i class="bi bi-cloud-download"></i> Načítať</button>
          <button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-prof-act="overwrite" title="Prepísať aktuálnymi nastaveniami"><i class="bi bi-arrow-repeat"></i> Prepísať</button>
          <button type="button" class="btn btn-icon btn-sm" data-prof-act="rename" title="Premenovať" aria-label="Premenovať"><i class="bi bi-pencil"></i></button>
          <button type="button" class="btn btn-icon btn-sm text-danger" data-prof-act="delete" title="Zmazať" aria-label="Zmazať"><i class="bi bi-trash"></i></button>
        </div></li>`).join('') : '<li class="list-group-item small text-body-secondary">Zatiaľ nemáte uložený žiadny profil.</li>';
    box.onclick = async (e) => {
      const b = e.target.closest('[data-prof-act]'); if (!b) return;
      const row = b.closest('[data-prof]'), id = +row.dataset.prof, p0 = r.profiles.find(x => x.id === id); if (!p0) return;
      const act = b.dataset.profAct;
      try {
        if (act === 'load') {
          if (!await confirmDlg(`Načítať profil „${p0.name}“?`, 'Aktuálne nastavenia vzhľadu, prehrávania, ochrany, ekvalizéra a rozloženia okien sa nahradia nastaveniami z profilu. Stránka sa potom obnoví.', 'Načítať')) return;
          b.disabled = true;
          const { profile } = await P.api('profile_get', undefined, { query: { id } });
          await profileApply(profile.data);
          try { sessionStorage.setItem('player.profLoaded', p0.name); } catch (err) { /* ignore */ }
          location.reload();
        } else if (act === 'overwrite') {
          if (!await confirmDlg(`Prepísať profil „${p0.name}“?`, 'Profil sa nahradí tým, ako máte prehrávač nastavený teraz.', 'Prepísať')) return;
          await P.api('profile_save', { id, name: p0.name, data: profileSnapshot() }, { noQueue: true });
          P.toast(`Profil „${p0.name}“ prepísaný`, 'success'); loadProfiles(view);
        } else if (act === 'rename') {
          const name = await promptDlg('Premenovať profil', p0.name, 'Uložiť'); if (!name || name === p0.name) return;
          const { profile } = await P.api('profile_get', undefined, { query: { id } });
          await P.api('profile_save', { id, name: name.slice(0, 80), data: profile.data }, { noQueue: true });
          loadProfiles(view);
        } else if (act === 'delete') {
          if (!await confirmDlg(`Zmazať profil „${p0.name}“?`, 'Profil sa natrvalo odstráni z vášho účtu.', 'Zmazať')) return;
          await P.api('profile_delete', { id }, { noQueue: true });
          P.toast(`Profil „${p0.name}“ zmazaný`); loadProfiles(view);
        }
      } catch (err) { b.disabled = false; P.toast(err.message, 'danger'); }
    };
    const add = $('#prof-add', view), inp = $('#prof-name', view);
    add.onclick = async () => {
      const name = inp.value.trim();
      if (!name) { inp.focus(); P.toast('Zadajte názov profilu', 'warning'); return; }
      const same = r.profiles.find(x => x.name.toLowerCase() === name.toLowerCase());
      if (same && !await confirmDlg(`Profil „${same.name}“ už existuje`, 'Prepísať ho aktuálnymi nastaveniami?', 'Prepísať')) return;
      add.disabled = true;
      try {
        await P.api('profile_save', { id: same ? same.id : 0, name, data: profileSnapshot() }, { noQueue: true });
        inp.value = ''; P.toast(`Profil „${name}“ uložený na web`, 'success'); loadProfiles(view);
      } catch (err) { P.toast(err.message, 'danger'); }
      add.disabled = false;
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add.click(); } };
  }
  try { const n = sessionStorage.getItem('player.profLoaded'); if (n) { sessionStorage.removeItem('player.profLoaded'); setTimeout(() => P.toast(`Profil „${n}“ načítaný`, 'success'), 800); } } catch (e) { /* ignore */ }
  async function renderSettings(view) {
    viewTitle = 'Nastavenia';
    const totalSize = S.tracks.reduce((a, t) => a + t.size, 0), totalDur = S.tracks.reduce((a, t) => a + (t.duration || 0), 0);
    view.innerHTML = headerHtml({ title: 'Nastavenia', sub: esc(USER.username) }) + `
      <div class="set-layout">
        <nav class="set-nav" aria-label="Kategórie nastavení">
          <div class="set-search"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="set-q" placeholder="Hľadať v nastaveniach" autocomplete="off"></div>
          <div class="set-nav-list"><button type="button" class="set-nav-btn" data-set-tab="profiles"><i class="bi bi-collection"></i><span>Profily</span></button><button type="button" class="set-nav-btn" data-set-tab="look"><i class="bi bi-palette"></i><span>Vzhľad</span></button><button type="button" class="set-nav-btn" data-set-tab="play"><i class="bi bi-play-circle"></i><span>Prehrávanie</span></button><button type="button" class="set-nav-btn" data-set-tab="notes"><i class="bi bi-journal-text"></i><span>Poznámky a texty</span></button><button type="button" class="set-nav-btn" data-set-tab="visual"><i class="bi bi-soundwave"></i><span>Vizualizácia</span></button><button type="button" class="set-nav-btn" data-set-tab="protect"><i class="bi bi-shield-check"></i><span>Ochrana</span></button><button type="button" class="set-nav-btn" data-set-tab="account"><i class="bi bi-person-lock"></i><span>Účet a zabezpečenie</span></button><button type="button" class="set-nav-btn" data-set-tab="data"><i class="bi bi-database"></i><span>Knižnica a záloha</span></button><button type="button" class="set-nav-btn" data-set-tab="keys"><i class="bi bi-keyboard"></i><span>Klávesové skratky</span></button></div>
        </nav>
        <div class="set-body">
        <section class="set-sec" data-sec="profiles" aria-label="Profily"><h2 class="set-sec-title"><i class="bi bi-collection"></i> Profily</h2><div class="set-grid">
          <div class="card set-card set-card-wide"><div class="card-body">
            <h2 class="h5"><i class="bi bi-collection"></i> Profily nastavení</h2>
            <p class="small text-body-secondary">Profil uloží do vášho účtu na webe celé nastavenie prehrávača: vzhľad a tému, prehrávanie, ochranu, ekvalizér, vizualizáciu, poznámky, hlasitosť a rozloženie okien (šírka a zbalenie bočného panela, pripnutý analyzátor, otvorené zložky, panel poznámok…). Načítať ho môžete kedykoľvek aj na inom zariadení.</p>
            <div class="input-group mb-2"><input class="form-control" id="prof-name" placeholder="Názov profilu, napr. Doma, Auto, Večierok" maxlength="80"><button type="button" class="btn btn-primary" id="prof-add"><i class="bi bi-cloud-upload"></i> Uložiť aktuálne</button></div>
            <ul class="list-group" id="prof-list"><li class="list-group-item text-body-secondary small">Načítavam…</li></ul>
            <div class="small text-body-secondary mt-2"><i class="bi bi-info-circle"></i> Playlisty, zložky, obľúbené, poznámky ani PIN sa načítaním profilu nezmenia.</div>
          </div></div>
        </div></section>
        <section class="set-sec" data-sec="look" aria-label="Vzhľad"><h2 class="set-sec-title"><i class="bi bi-palette"></i> Vzhľad</h2><div class="set-grid">
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-palette"></i> Vzhľad</h2>
            <div class="theme-switch theme-switch-lg mb-2" role="group" aria-label="Téma">
              <button type="button" data-set-theme="light"><i class="bi bi-sun"></i> Svetlá</button>
              <button type="button" data-set-theme="auto"><i class="bi bi-circle-half"></i> Automaticky</button>
              <button type="button" data-set-theme="dark"><i class="bi bi-moon-stars"></i> Tmavá</button>
            </div>
            <button class="btn btn-outline-primary ms-2 ${P.canInstall() ? '' : 'd-none'}" data-pwa-install data-action="install"><i class="bi bi-download"></i> Nainštalovať aplikáciu</button>
            <div class="mt-3 mb-1 small fw-semibold">Farba</div>
            <div class="swatches">${ACCENTS.map(([k, name, c]) => `<button type="button" class="swatch" data-pref-swatch="${k}" title="${name}" aria-label="${name}" style="--c:${c}"></button>`).join('')}</div>
            <div class="row g-2 mt-2">
              <div class="col-6"><label class="small w-100">Hustota zoznamov<select class="form-select form-select-sm" data-pref="density"><option value="compact">Kompaktná</option><option value="normal">Normálna</option><option value="comfortable">Vzdušná</option></select></label></div>
              <div class="col-6"><label class="small w-100">Veľkosť písma<select class="form-select form-select-sm" data-pref="font"><option value="sm">Malé</option><option value="md">Normálne</option><option value="lg">Veľké</option><option value="xl">Najväčšie</option></select></label></div>
              <div class="col-12"><div class="small fw-semibold mt-1">Údaje v zozname skladieb</div><div class="small text-body-secondary mb-1">Pri každom údaji: skryť, skrátiť (…) na jeden riadok, alebo celé na viac riadkov.</div></div>
              ${[['title', 'Názov'], ['artist', 'Interpret'], ['album', 'Album'], ['genre', 'Žáner'], ['year', 'Rok'], ['track', 'Číslo stopy'], ['rating', 'Hodnotenie (hviezdičky)'], ['bpm', 'Tempo (BPM) a tónina']].map(([k, l]) => `<div class="col-6 col-md-4"><label class="small w-100">${l}<select class="form-select form-select-sm" data-pref="fields.${k}">${k === 'title' ? '' : '<option value="hide">Skryť</option>'}${['rating', 'bpm'].includes(k) ? '<option value="cut">Zobraziť</option>' : '<option value="cut">Skrátiť (…)</option><option value="wrap">Celé – viac riadkov</option>'}</select></label></div>`).join('')}
              <div class="col-12"><label class="small w-100">Dlhé názvy inde (menu, strom playlistov, nadpisy, prehrávač, poznámky)<select class="form-select form-select-sm" data-pref="wrapNames"><option value="off">Skrátiť (…) – jeden riadok</option><option value="all">Celé, na viac riadkov</option></select></label></div>
              <div class="col-12"><label class="small w-100">Úvodná obrazovka<select class="form-select form-select-sm" data-pref="startView">${startViewOptions()}</select></label></div>
            </div>
            <div class="vstack gap-1 mt-3">
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-covers" data-pref="covers"><label class="form-check-label" for="pf-covers">Zobrazovať obaly v zoznamoch</label></div>
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-album" data-pref="albumCol"><label class="form-check-label" for="pf-album">Stĺpec s albumom (počítač)</label></div>
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-anim" data-pref="animations"><label class="form-check-label" for="pf-anim">Animácie</label></div>
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-blur" data-pref="npBlur"><label class="form-check-label" for="pf-blur">Rozmazané pozadie z obalu v prehrávači</label></div>
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-tint" data-pref="coverTint"><label class="form-check-label" for="pf-tint">Jemne zafarbiť prehrávač podľa obalu hranej skladby</label></div>
              <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-gest" data-pref="gestures"><label class="form-check-label" for="pf-gest">Gestá na dotykovej obrazovke (potiahnutie skladby a prehrávača)</label></div>
              <div class="d-flex flex-wrap gap-2 mt-2"><button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-action="tour"><i class="bi bi-signpost-2"></i> Sprievodca aplikáciou</button><button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-action="cmdk"><i class="bi bi-command"></i> Rýchle príkazy (Ctrl+K)</button></div>
            </div>
          </div></div>
        </div></section>
        <section class="set-sec" data-sec="play" aria-label="Prehrávanie"><h2 class="set-sec-title"><i class="bi bi-play-circle"></i> Prehrávanie</h2><div class="set-grid">
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-play-circle"></i> Prehrávanie</h2>
            <label class="small w-100 mb-2">Po skončení každej skladby<select class="form-select" data-pref="afterTrack">${Object.keys(AFTER_SHORT).map(k => `<option value="${k}">${esc(afterLabel(k))}</option>`).join('')}</select></label>
            <label class="small w-100 mb-2">Keď dohrá posledná skladba<select class="form-select" data-pref="endAction">${Object.entries(END_ACTIONS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-follow" data-pref="followCurrent"><label class="form-check-label" for="pf-follow">Keď začne ďalšia skladba, posunúť zoznam na aktuálnu skladbu</label></div>
            <div class="row g-2 mt-1 mb-1">
              <div class="col-sm-6"><label class="small w-100">Prelínanie skladieb<select class="form-select form-select-sm" data-pref="xfade" data-num><option value="0">Vypnuté</option><option value="2">2 s</option><option value="4">4 s</option><option value="6">6 s</option><option value="8">8 s</option><option value="10">10 s</option><option value="12">12 s</option></select></label></div>
              <div class="col-sm-6"><label class="small w-100">Plynulé stíšenie a zastavenie (Shift+medzerník)<select class="form-select form-select-sm" data-pref="fadeSec" data-num><option value="2">2 s</option><option value="3">3 s</option><option value="4">4 s</option><option value="5">5 s</option><option value="8">8 s</option><option value="10">10 s</option><option value="15">15 s</option></select></label></div>
              <div class="col-sm-6 d-flex align-items-end"><div class="form-check form-switch mb-1"><input class="form-check-input" type="checkbox" id="pf-gapless" data-pref="gapless"><label class="form-check-label" for="pf-gapless">Bez medzier medzi skladbami</label></div></div>
            </div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-rg" data-pref="rg"><label class="form-check-label" for="pf-rg">Vyrovnať hlasitosť skladieb (tiché zosilniť, hlasné stíšiť)</label></div>
            <div class="small text-body-secondary ms-4 mb-2" id="rg-info"></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-resume" data-pref="resume"><label class="form-check-label" for="pf-resume">Po otvorení pokračovať tam, kde som skončil</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-car" data-pref="carAuto"><label class="form-check-label" for="pf-car">Prehrávač otvárať v režime do auta (veľké tlačidlá)</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-skip" data-pref="skipUnsupported"><label class="form-check-label" for="pf-skip">Preskakovať skladby, ktoré sa nedajú prehrať</label></div>
            <p class="small text-body-secondary mt-2 mb-0">Tlačidlo <i class="bi bi-repeat"></i> „Opakovať všetko“ má prednosť pred týmto nastavením.</p>
          </div></div>
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-sliders2-vertical"></i> Ekvalizér</h2>
            <p class="small text-body-secondary">10-pásmový parametrický ekvalizér s 28 predvoľbami a vlastnými predvoľbami.</p>
            <div class="d-flex flex-wrap gap-2"><button type="button" class="btn btn-sm btn-outline-primary btn-pill" data-action="equalizer"><i class="bi bi-sliders2-vertical"></i> Otvoriť ekvalizér</button></div>
            <div class="form-check form-switch mt-2"><input class="form-check-input" type="checkbox" id="pf-eqpin" data-pref="eqPin"><label class="form-check-label" for="pf-eqpin">Pripnúť ekvalizér nad obsah každej stránky (ako vizualizáciu)</label></div>
            <div class="small text-body-secondary mt-1">Ekvalizér otvoríte odkiaľkoľvek: tlačidlo <i class="bi bi-sliders2-vertical"></i> hore, v prehrávači, klávesa E alebo Ctrl+K.</div>
          </div></div>
        </div></section>
        <section class="set-sec" data-sec="notes" aria-label="Poznámky a texty"><h2 class="set-sec-title"><i class="bi bi-journal-text"></i> Poznámky a texty</h2><div class="set-grid">
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-journal-text"></i> Poznámky a texty piesní</h2>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-note" data-pref="noteAuto"><label class="form-check-label" for="pf-note">Hneď zobraziť poznámky k hranej skladbe</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-lyr" data-pref="lyricsAuto"><label class="form-check-label" for="pf-lyr">Zobrazovať text piesne (pri .lrc sa zvýrazňuje spievaný riadok)</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-lyrnet" data-pref="lyricsNet"><label class="form-check-label" for="pf-lyrnet">Chýbajúci text automaticky nájsť na internete (LRCLIB) a uložiť – posiela sa len interpret a názov skladby</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-note-next" data-pref="noteNext"><label class="form-check-label" for="pf-note-next">Zobraziť dopredu aj poznámku nasledujúcej skladby</label></div>
            <label class="small w-100 mt-1">Prepnúť na poznámku nasledujúcej skladby<select class="form-select form-select-sm" data-pref="noteAhead" data-num><option value="0">Neprepínať automaticky</option><option value="10">10 s pred koncom</option><option value="20">20 s pred koncom</option><option value="30">30 s pred koncom</option><option value="60">1 min pred koncom</option></select></label>
            <label class="small w-100 mt-2">Kde zobrazovať poznámky (predošlá, aktuálna, nasledujúca)<select class="form-select form-select-sm" data-pref="noteWhere" data-rerender><option value="lists">Vo všetkých zoznamoch (skladby, playlisty, zložky, albumy, hľadanie…)</option><option value="all">Všade – na každej stránke</option><option value="src">Len v zozname, z ktorého hrá hudba</option><option value="off">Nikde (len v celoobrazovkovom prehrávači)</option></select></label>
            <label class="small w-100 mt-2">Panel poznámok vpravo ukazuje<select class="form-select form-select-sm" data-pref="notePanel"><option value="open">Otvorený zoznam – jeho poznámku a ak v ňom hrá hudba, predošlú, hranú a ďalšiu skladbu v jeho poradí</option><option value="play">Čo hrá – poznámky podľa fronty a zoznamu, z ktorého hrá hudba</option></select></label>
            <div class="small fw-semibold mt-3 mb-1">Poznámky playlistov a zložiek v paneli vpravo</div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-note-list" data-pref="noteList"><label class="form-check-label" for="pf-note-list"><i class="bi bi-collection-play"></i> Zobraziť poznámku playlistu</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-note-listf" data-pref="noteListF"><label class="form-check-label" for="pf-note-listf"><i class="bi bi-folder2-open"></i> Zobraziť poznámku zložky</label></div>
            <div class="form-check form-switch ms-4"><input class="form-check-input" type="checkbox" id="pf-note-listup" data-pref="noteListUp"><label class="form-check-label" for="pf-note-listup">aj nadradených zložiek (zložka, v ktorej je hraný playlist alebo zložka)</label></div>
            <label class="small w-100 mt-2">Poradie na stránke Poznámky<select class="form-select form-select-sm" data-pref="noteOrder"><option value="play">Podľa toho, čo hrá (inak posledný otvorený zoznam)</option><option value="open">Len to, čo mám otvorené (zložka, playlist, album…)</option><option value="list">Najprv otvorený zoznam, potom ostatné</option><option value="artist">Podľa interpreta</option><option value="title">Podľa názvu</option></select></label>
            <a class="btn btn-sm btn-outline-primary btn-pill mt-2" href="#notes"><i class="bi bi-journal-richtext"></i> Všetky poznámky</a>
          </div></div>
        </div></section>
        <section class="set-sec" data-sec="visual" aria-label="Vizualizácia"><h2 class="set-sec-title"><i class="bi bi-soundwave"></i> Vizualizácia</h2><div class="set-grid">
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-soundwave"></i> VU meter a analyzátor</h2>
            <div class="row g-2">
              <div class="col-6"><label class="small w-100">VU meter<select class="form-select form-select-sm" data-pref="vu"><option value="off">Vypnutý</option><option value="led">LED</option><option value="bar">Plynulý pás</option><option value="needle">Ručičkový (analógový)</option></select></label></div>
              <div class="col-6"><label class="small w-100">Farby VU<select class="form-select form-select-sm" data-pref="vuColors">${schemeOptions()}</select></label></div>
            </div>
            <div class="form-check form-switch mt-2"><input class="form-check-input" type="checkbox" id="pf-anlist" data-pref="an.list"><label class="form-check-label" for="pf-anlist">Analyzátor a VU meter nad zoznamom skladieb</label></div>
            <label class="small w-100 mt-1">Výška vizualizácie nad skladbami<select class="form-select form-select-sm" data-pref="an.listSize"><option value="s">Nízka</option><option value="m">Stredná</option><option value="l">Vysoká</option></select></label>
            <div class="form-check form-switch mt-2"><input class="form-check-input" type="checkbox" id="pf-annp" data-pref="an.np"><label class="form-check-label" for="pf-annp">Analyzátor v celoobrazovkovom prehrávači</label></div>
            <a class="btn btn-sm btn-outline-primary btn-pill mt-2" href="#visualizer"><i class="bi bi-sliders"></i> Ďalšie nastavenia analyzátora</a>
          </div></div>
        </div></section>
        <section class="set-sec" data-sec="protect" aria-label="Ochrana"><h2 class="set-sec-title"><i class="bi bi-shield-check"></i> Ochrana</h2><div class="set-grid">
          <div class="card set-card set-card-wide"><div class="card-body">
            <h2 class="h5"><i class="bi bi-shield-check"></i> Ochrana prehrávania</h2>
            <p class="small text-body-secondary">Pre každú funkciu si vyberte, či sa má vykonať hneď, opýtať sa, alebo byť zakázaná.</p>
            <label class="small w-100 mb-2">Ochrana platí<select class="form-select form-select-sm" data-pref="guards.when"><option value="playing">Len keď hrá hudba</option><option value="always">Vždy (aj keď je pauza)</option></select></label>
            <div class="guard-list">
              <div class="guard-row"><div><div class="fw-semibold">Pauza / zastavenie</div></div><select class="form-select form-select-sm" data-pref="guards.stop"><option value="allow">Povoliť</option><option value="confirm">Opýtať sa</option><option value="block">Zakázať</option></select></div>
              <div class="guard-row"><div><div class="fw-semibold">Preskočenie skladby</div><div class="small text-body-secondary">Ďalšia / predchádzajúca</div></div><select class="form-select form-select-sm" data-pref="guards.skip"><option value="allow">Povoliť</option><option value="confirm">Opýtať sa</option><option value="block">Zakázať</option></select></div>
              <div class="guard-row"><div><div class="fw-semibold">Pretáčanie</div><div class="small text-body-secondary">Posuvník a šípky na klávesnici</div></div><select class="form-select form-select-sm" data-pref="guards.seek"><option value="allow">Povoliť</option><option value="confirm">Opýtať sa</option><option value="block">Zakázať</option></select></div>
              <div class="guard-row"><div><div class="fw-semibold">Ťuknutie na inú skladbu</div><div class="small text-body-secondary">V zoznamoch, albumoch, playlistoch</div></div><select class="form-select form-select-sm" data-pref="guards.tap"><option value="allow">Prehrať hneď</option><option value="queue">Zaradiť ako ďalšiu (2× ťuk = prehrať)</option><option value="double">Prehrať až na dvojité ťuknutie</option><option value="confirm">Opýtať sa</option><option value="block">Zakázať</option></select></div>
              <div class="guard-row"><div><div class="fw-semibold">Čas medzi 2 ťuknutiami</div><div class="small text-body-secondary">Pre „2× ťuk = prehrať“ a dvojité ťuknutie</div></div><select class="form-select form-select-sm" data-pref="tapWindow" data-num><option value="400">0,4 s (veľmi rýchlo)</option><option value="600">0,6 s</option><option value="800">0,8 s</option><option value="1000">1 s</option><option value="1500">1,5 s (predvolené)</option><option value="2000">2 s</option><option value="2500">2,5 s</option><option value="3000">3 s</option><option value="4000">4 s</option><option value="5000">5 s (pomaly)</option></select></div>
              <div class="guard-row"><div><div class="fw-semibold">Tlačidlá na slúchadlách a zamknutej obrazovke</div></div><select class="form-select form-select-sm" data-pref="guards.media"><option value="allow">Povoliť</option><option value="block">Ignorovať</option></select></div>
              <div class="guard-row"><div><div class="fw-semibold">Tlačidlo Späť (zatvorenie aplikácie)</div><div class="small text-body-secondary">Okná a stránky prehrávača zatvára vždy</div></div><select class="form-select form-select-sm" data-pref="guards.back"><option value="allow">Zavrieť hneď</option><option value="double">Stlačiť 2× na zatvorenie</option><option value="block">Nezatvárať</option></select></div>
              <div class="guard-row"><div><div class="fw-semibold">Zatvorenie karty / obnovenie stránky</div><div class="small text-body-secondary">Text otázky určuje prehliadač</div></div><select class="form-select form-select-sm" data-pref="guards.close"><option value="allow">Bez potvrdenia</option><option value="confirm">Opýtať sa</option></select></div>
            </div>
            </div></div>
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-lock"></i> Zámok, PIN a kiosk</h2>
            <div class="small"><i class="bi bi-lock-fill"></i> <b>Zámok</b> v pásiku nad prehrávačom navyše jedným klikom zamkne všetko naraz (pauzu, preskočenie, pretáčanie, Späť). Odomknete ho podržaním.
              <div class="form-check form-switch mt-2 mb-0"><input class="form-check-input" type="checkbox" id="pf-lock" data-pref="protect.on"${PROT().on && PROT().pin ? ' disabled' : ''}><label class="form-check-label" for="pf-lock">Zámok zapnutý${PROT().on && PROT().pin ? ' <span class="text-body-secondary">(odomknete ťuknutím na zámok a PIN)</span>' : ''}</label></div>
              <div class="form-check form-switch mt-1 mb-0"><input class="form-check-input" type="checkbox" id="pf-kiosk" data-pref="protect.kiosk"><label class="form-check-label" for="pf-kiosk">Pri zamknutí skryť menu, nastavenia a úpravy (režim kiosk)</label></div>
              <div class="d-flex flex-wrap align-items-center gap-2 mt-2"><span>PIN na odomknutie: <b>${PROT().pin ? 'nastavený' : 'nie je'}</b></span>
                <button type="button" class="btn btn-sm btn-outline-primary btn-pill" data-action="pin-set"><i class="bi bi-key"></i> ${PROT().pin ? 'Zmeniť PIN' : 'Nastaviť PIN'}</button>
                ${PROT().pin ? '<button type="button" class="btn btn-sm btn-outline-danger btn-pill" data-action="pin-clear">Zrušiť PIN</button>' : ''}</div></div>
          </div></div>
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-life-preserver"></i> Odolnosť prehrávania</h2>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-autoresume" data-pref="autoResume"><label class="form-check-label" for="pf-autoresume">Pokračovať po prerušení (telefonát, odpojené slúchadlá, iná aplikácia)</label></div>
            <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="pf-watchdog" data-pref="watchdog"><label class="form-check-label" for="pf-watchdog">Strážca – keď sa skladba zasekne alebo vypadne internet, obnoviť ju alebo pokračovať uloženou skladbou</label></div>
            <label class="small w-100 mt-2">Obrazovka nezhasne<select class="form-select form-select-sm" data-pref="wakeLock"><option value="off">Nie (podľa telefónu)</option><option value="np">Keď je otvorený celoobrazovkový prehrávač</option><option value="playing">Keď hrá hudba</option><option value="always">Vždy, keď je aplikácia otvorená</option></select></label>
            ${'wakeLock' in navigator ? '' : '<div class="small text-body-secondary">Tento prehliadač nedovoľuje držať obrazovku zapnutú.</div>'}
          </div></div>
        </div></section>
        <section class="set-sec" data-sec="account" aria-label="Účet a zabezpečenie"><h2 class="set-sec-title"><i class="bi bi-person-lock"></i> Účet a zabezpečenie</h2><div class="set-grid">
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-fingerprint"></i> Prihlásenie odtlačkom prsta</h2>
            <p class="small text-body-secondary">Používa passkeys (WebAuthn): odtlačok prsta, Face ID, Windows Hello alebo bezpečnostný kľúč. Funguje len cez HTTPS.</p>
            ${S.offerPasskey ? '<div class="alert alert-info small py-2">Účet je vytvorený 🎉 Pridajte si teraz odtlačok prsta, nabudúce sa prihlásite jedným dotykom.</div>' : ''}
            <div id="wa-msg"></div>
            <div class="input-group mb-3"><input class="form-control" id="wa-name" placeholder="Názov zariadenia" value="${esc(guessDevice())}"><button class="btn btn-primary" id="wa-add"><i class="bi bi-plus-lg"></i> Pridať</button></div>
            <ul class="list-group" id="wa-list"><li class="list-group-item text-body-secondary small">Načítavam…</li></ul>
          </div></div>
          <div class="card set-card"><div class="card-body">
            <div class="d-flex justify-content-between align-items-center gap-2 mb-2 flex-wrap">
              <h2 class="h5 mb-0"><i class="bi bi-phone"></i> Prihlásené zariadenia</h2>
              <button class="btn btn-sm btn-outline-danger" id="sess-others"><i class="bi bi-box-arrow-right"></i> Odhlásiť všetky ostatné</button>
            </div>
            <p class="small text-body-secondary mb-2" id="sess-info"></p>
            <ul class="list-group" id="sess-list"><li class="list-group-item text-body-secondary small">Načítavam…</li></ul>
          </div></div>
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-envelope"></i> E-mail a upozornenia</h2>
            <p class="small text-body-secondary mb-2">Na overený e-mail vám pošleme obnovenie hesla, prihlasovací odkaz a upozornenie na prihlásenie z nového zariadenia. Na zmenu treba aktuálne heslo.</p>
            <div class="small mb-2" id="email-state"></div>
            <form id="email-form" class="vstack gap-2">
              <input type="text" autocomplete="username" value="${esc(USER.username)}" hidden>
              <input class="form-control" type="email" name="email" value="${esc(USER.email || '')}" placeholder="vas@email.sk" autocomplete="email">
              <input class="form-control" type="password" name="password" placeholder="Aktuálne heslo" autocomplete="current-password" required>
              <button class="btn btn-outline-primary align-self-start">Uložiť e-mail</button>
            </form>
            <div class="form-check form-switch mt-3"><input class="form-check-input" type="checkbox" id="notify-device" ${USER.notifyDevice !== false ? 'checked' : ''}><label class="form-check-label small" for="notify-device">Upozorniť e-mailom pri prihlásení z nového zariadenia</label></div>
          </div></div>
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-key"></i> Zmena hesla</h2>
            <form id="pw-form" class="vstack gap-2">
              <input type="text" autocomplete="username" value="${esc(USER.username)}" hidden>
              <input class="form-control" type="password" name="current" placeholder="Aktuálne heslo" autocomplete="current-password" required>
              <input class="form-control" type="password" name="new" placeholder="Nové heslo (min. 8 znakov)" minlength="8" autocomplete="new-password" required>
              <button class="btn btn-outline-primary align-self-start">Zmeniť heslo</button>
            </form>
          </div></div>
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-share"></i> Zdieľané odkazy</h2>
            <ul class="list-group" id="share-list"><li class="list-group-item text-body-secondary small">Načítavam…</li></ul>
          </div></div>
        </div></section>
        <section class="set-sec" data-sec="data" aria-label="Knižnica a záloha"><h2 class="set-sec-title"><i class="bi bi-database"></i> Knižnica a záloha</h2><div class="set-grid">
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-bar-chart"></i> Knižnica</h2>
            <p class="mb-2">${S.tracks.length} ${plural(S.tracks.length, 'skladba', 'skladby', 'skladieb')} · ${fmtBytes(totalSize)} · ${fmtLong(totalDur)} hudby · ${S.playlists.length} ${plural(S.playlists.length, 'playlist', 'playlisty', 'playlistov')}</p>
            ${S.quota && S.quota.limit ? `<div class="small mb-1">Miesto: ${fmtBytes(S.quota.used)} z ${fmtBytes(S.quota.limit)}</div><div class="progress mb-3" style="height:6px"><div class="progress-bar ${S.quota.used > S.quota.limit * 0.9 ? 'bg-danger' : ''}" style="width:${Math.min(100, Math.round(S.quota.used / S.quota.limit * 100))}%"></div></div>` : ''}
            <button class="btn btn-sm btn-outline-danger" data-action="clear-history"><i class="bi bi-clock-history"></i> Vymazať históriu počúvania</button>
          </div></div>
          <div class="card set-card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-box-arrow-down"></i> Export a záloha</h2>
            <p class="small text-body-secondary mb-2">Údaje = playlisty, obľúbené, poznámky, texty piesní, história, nastavenia a údaje skladieb (bez hudobných súborov). Hudba sa stiahne ako ZIP po interpretoch a albumoch aj s playlistami (.m3u8).</p>
            <div class="d-flex flex-wrap gap-2 mb-3">
              <a class="btn btn-sm btn-outline-primary btn-pill" href="api.php?action=export_json" download><i class="bi bi-filetype-json"></i> Stiahnuť údaje (JSON)</a>
              <button class="btn btn-sm btn-outline-primary btn-pill" data-action="zip-library"><i class="bi bi-file-zip"></i> Stiahnuť celú hudbu (ZIP)</button>
            </div>
            <form id="import-form" class="vstack gap-1">
              <label class="small fw-semibold">Obnoviť zo súboru exportu</label>
              <input class="form-control form-control-sm" type="file" name="file" accept=".json,application/json" required>
              <label class="form-check small"><input class="form-check-input" type="checkbox" name="history" value="1" checked> Doplniť históriu počúvania</label>
              <label class="form-check small"><input class="form-check-input" type="checkbox" name="tags" value="1"> Prepísať údaje skladieb (názov, interpret, album…) podľa zálohy</label>
              <label class="form-check small"><input class="form-check-input" type="checkbox" name="prefs" value="1"> Obnoviť nastavenia vzhľadu a prehrávania</label>
              <button class="btn btn-sm btn-outline-secondary btn-pill align-self-start mt-1"><i class="bi bi-upload"></i> Obnoviť</button>
              <div class="small text-body-secondary">Nič sa nemaže, len dopĺňa. Skladby sa spárujú podľa interpreta, názvu a dĺžky – hudbu treba mať nahratú.</div>
              <div id="import-result" class="small"></div>
            </form>
          </div></div>
        </div></section>
        <section class="set-sec" data-sec="keys" aria-label="Klávesové skratky"><h2 class="set-sec-title"><i class="bi bi-keyboard"></i> Klávesové skratky</h2><div class="set-grid">
          <div class="card set-card set-card-wide"><div class="card-body small">
          <h2 class="h5"><i class="bi bi-keyboard"></i> Klávesové skratky</h2>
          <p class="text-body-secondary mb-2">Kliknite na „Pridať“ a stlačte novú klávesovú skratku (aj s Ctrl, Alt alebo Shift). Skratky sa uložia do účtu a platia na všetkých zariadeniach. Pri písaní do políčok fungujú len skratky s Ctrl alebo Alt.</p>
          <div id="keys-editor"></div>
          <button type="button" class="btn btn-sm btn-outline-secondary btn-pill mt-3" data-action="keys-reset-all"><i class="bi bi-arrow-counterclockwise"></i> Všetky skratky na predvolené</button>
        </div></div>
        </div></section>
          <div class="set-none text-body-secondary small" hidden>Nič sa nenašlo.</div>
        </div>
      </div>`;
    P.markTheme();
    bindPrefs(view);
    setupSettingsNav(view);
    loadProfiles(view);
    renderKeysEditor($('#keys-editor', view));
    $('[data-action="keys-reset-all"]', view).addEventListener('click', async (e) => { e.stopPropagation(); if (!await confirmDlg('Obnoviť predvolené skratky?', 'Všetky vlastné klávesové skratky sa zrušia.', 'Obnoviť')) return; setPref('keys', {}); renderKeysEditor($('#keys-editor', view)); P.toast('Skratky sú predvolené'); });
    const emailState = () => {
      const box = $('#email-state', view); if (!box) return;
      box.innerHTML = !USER.email ? '<span class="text-body-secondary">Zatiaľ bez e-mailu.</span>'
        : USER.verified ? `<span class="text-success"><i class="bi bi-patch-check-fill"></i> ${esc(USER.email)} je overený</span>`
        : `<span class="text-warning"><i class="bi bi-exclamation-triangle"></i> ${esc(USER.email)} ešte nie je overený.</span>${USER.mail ? ' <button type="button" class="btn btn-link btn-sm p-0 align-baseline" id="email-verify">Poslať overovací e-mail</button>' : ''}`;
    };
    emailState();
    view.addEventListener('click', async (e) => {
      if (!e.target.closest('#email-verify')) return;
      try { const r = await P.api('email_verify_send', {}, { noQueue: true }); P.toast(r.ok ? 'Overovací e-mail odoslaný – kliknite na odkaz v ňom' : 'E-mail sa nepodarilo poslať (alebo ste ich poslali priveľa – skúste o hodinu)', r.ok ? 'success' : 'warning', 6000); }
      catch (err) { P.toast(err.message, 'danger'); }
    });
    $('#notify-device', view).addEventListener('change', async (e) => {
      try { await P.api('security_prefs', { notify_device: e.target.checked }, { noQueue: true }); USER.notifyDevice = e.target.checked; P.toast('Uložené'); }
      catch (err) { e.target.checked = !e.target.checked; P.toast(err.message, 'danger'); }
    });
    $('#email-form', view).addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await P.api('email_save', { email: e.target.email.value.trim(), password: e.target.password.value }, { noQueue: true });
        USER.email = r.email; USER.verified = r.verified; e.target.password.value = '';
        emailState();
        P.toast(r.message || (r.email ? 'E-mail uložený' : 'E-mail odstránený'), 'success', 6000);
      } catch (err) { P.toast(err.message, 'danger'); }
    });
    $('#pw-form', view).addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await P.api('change_password', { current: e.target.current.value, new: e.target.new.value }); e.target.reset();
        P.toast('Heslo zmenené' + (r.revoked ? ` – odhlásené ďalšie zariadenia: ${r.revoked}` : ''), 'success', 5000); loadSessions(view);
      }
      catch (err) { P.toast(err.message, 'danger'); }
    });
    const msg = $('#wa-msg', view);
    if (!P.webauthn.supported()) {
      msg.innerHTML = `<div class="alert alert-warning small py-2">${window.isSecureContext ? 'Tento prehliadač nepodporuje passkeys.' : 'Stránka nebeží cez HTTPS, preto odtlačok prsta nie je dostupný.'}</div>`;
      $('#wa-add', view).disabled = true;
    }
    $('#wa-add', view).addEventListener('click', async () => {
      try {
        await P.webauthn.register($('#wa-name', view).value.trim());
        S.offerPasskey = false;
        P.toast('Odtlačok prsta pridaný – nabudúce sa prihlásite jedným dotykom', 'success', 5000);
        renderSettings(view);
      } catch (e) { P.toast(P.webauthn.friendlyError(e), 'danger', 5000); }
    });
    loadKeys(view);
    loadSessions(view);
    loadShares(view);
    $('#import-form', view).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target, out = $('#import-result', view), btn = f.querySelector('button');
      btn.disabled = true; out.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Obnovujem…';
      try {
        const { summary: x } = await P.api('import_json', new FormData(f), { noQueue: true });
        out.innerHTML = `<div class="alert alert-success py-2 mb-0">Spárované skladby: <b>${x.matched}</b> z ${x.total}<br>
          Obľúbené: ${x.favorites} · Poznámky: ${x.notes} · Texty: ${x.lyrics} · Playlisty: ${x.playlists} · História: ${x.history}${x.tags ? ` · Upravené údaje: ${x.tags}` : ''}${x.prefs ? ' · Nastavenia obnovené' : ''}
          ${x.matched < x.total ? `<br><span class="text-body-secondary">${x.total - x.matched} skladieb sa nenašlo v knižnici – nahrajte ich a obnovte znova.</span>` : ''}</div>`;
        f.reset();
        await Promise.all([reloadTracks(), reloadPlaylists()]);
        if (x.prefs) location.reload();
      } catch (err) { out.innerHTML = `<div class="text-danger">${esc(err.message)}</div>`; }
      btn.disabled = false;
    });
    const rgInfo = () => {
      const box = $('#rg-info', view); if (!box || !box.isConnected) return;
      const missing = S.tracks.filter(t => t.gain === null && !RG.failed.has(t.id)).length;
      if (RG.busy) box.innerHTML = `<span class="spinner-border spinner-border-sm"></span> Meriam hlasitosť… ${RG.done} / ${RG.total}`;
      else box.innerHTML = missing ? `Nezmerané skladby: ${missing}. <button class="btn btn-link btn-sm p-0 align-baseline" id="rg-run">Zmerať teraz</button> (prehliadač stiahne a prejde každú skladbu)` : 'Všetky skladby sú zmerané.';
      const b = $('#rg-run', box); if (b) b.onclick = () => { S.tracks.filter(t => t.gain === null).forEach(t => RG.enqueue(t.id)); rgInfo(); };
    };
    RG.listeners = [rgInfo]; rgInfo();
    $('#pf-rg', view).addEventListener('change', () => { ensureEq(); applyTrackGain(false); rgInfo(); });
    $('[data-pref="xfade"]', view).addEventListener('change', () => ensureEq());
    $('#sess-others', view).addEventListener('click', async () => {
      if (!await confirmDlg('Odhlásiť ostatné zariadenia?', 'Na všetkých ostatných zariadeniach sa bude treba znova prihlásiť.', 'Odhlásiť')) return;
      try { const r = await P.api('session_revoke', { id: 'others' }, { noQueue: true }); P.toast(`Odhlásené zariadenia: ${r.revoked}`, 'success'); loadSessions(view); }
      catch (e) { P.toast(e.message, 'danger'); }
    });
  }
  function describeUA(ua) {
    const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Zariadenie';
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
    return os + (br ? ' · ' + br : '');
  }
  async function loadSessions(view) {
    const box = $('#sess-list', view); if (!box) return;
    let r;
    try { r = await P.api('sessions'); } catch (e) { box.innerHTML = `<li class="list-group-item small text-body-secondary">${esc(e.message)}</li>`; return; }
    $('#sess-info', view).textContent = `Zariadenie, ktoré sa ${r.idleDays} ${r.idleDays === 1 ? 'deň' : 'dní'} nepoužije, sa odhlási samo.`;
    box.innerHTML = r.sessions.map(x => `<li class="list-group-item d-flex justify-content-between align-items-center gap-2">
      <div><i class="bi ${/Android|iPhone|iPad/.test(x.user_agent) ? 'bi-phone' : 'bi-laptop'} me-1"></i> ${esc(describeUA(x.user_agent))} ${x.current ? '<span class="badge text-bg-success">toto zariadenie</span>' : ''}
        <div class="small text-body-secondary">naposledy ${esc(x.last_seen)} · IP ${esc(x.ip)} · prihlásené ${esc(x.created_at)}</div></div>
      ${x.current ? '' : `<button class="btn btn-sm btn-outline-danger" data-sess="${esc(x.id)}" aria-label="Odhlásiť"><i class="bi bi-x-lg"></i></button>`}</li>`).join('');
    $$('[data-sess]', box).forEach(b => b.addEventListener('click', async () => {
      try { await P.api('session_revoke', { id: b.dataset.sess }, { noQueue: true }); loadSessions(view); } catch (e) { P.toast(e.message, 'danger'); }
    }));
  }
  async function loadKeys(view) {
    const box = $('#wa-list', view); if (!box) return;
    let keys; try { ({ keys } = await P.api('wa_list')); } catch (e) { box.innerHTML = `<li class="list-group-item small text-body-secondary">${esc(e.message)}</li>`; return; }
    box.innerHTML = keys.length ? keys.map(k => `<li class="list-group-item d-flex justify-content-between align-items-center">
      <div><i class="bi bi-fingerprint me-1"></i> ${esc(k.name)}<div class="small text-body-secondary">pridané ${esc(k.created_at)}${k.last_used ? ' · naposledy ' + esc(k.last_used) : ''}</div></div>
      <button class="btn btn-sm btn-outline-danger" data-del-key="${k.id}" aria-label="Odstrániť"><i class="bi bi-trash"></i></button></li>`).join('')
      : '<li class="list-group-item small text-body-secondary">Zatiaľ nemáte pridané žiadne zariadenie.</li>';
    $$('[data-del-key]', box).forEach(b => b.addEventListener('click', async () => {
      if (!await confirmDlg('Odstrániť zariadenie?', 'Z tohto zariadenia sa už nebudete môcť prihlásiť odtlačkom.', 'Odstrániť')) return;
      await P.api('wa_delete', { id: +b.dataset.delKey }); loadKeys(view);
    }));
  }
  function guessDevice() {
    const ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return 'iPhone'; if (/iPad/.test(ua)) return 'iPad'; if (/Android/.test(ua)) return 'Android';
    if (/Mac/.test(ua)) return 'Mac'; if (/Windows/.test(ua)) return 'Windows PC'; if (/Linux/.test(ua)) return 'Linux';
    return 'Moje zariadenie';
  }



  // ------------------------------------------------------------------ hudba zo zariadenia (priečinok v PC / telefóne, bez nahrávania)
  /*
   * Chrome / Edge na PC: priečinok sa pripojí natrvalo (File System Access) – pri ďalšom otvorení stačí povoliť prístup.
   * Ostatné prehliadače a mobily: výber priečinka alebo súborov; skladby sa skopírujú do úložiska prehliadača (nie na server),
   * aby boli dostupné aj po zatvorení aplikácie.
   * Skladby majú záporné id (nie sú v knižnici na serveri), prehrávajú sa cez ten istý prehrávač a frontu.
   */
  const LOCAL = (() => {
    const canHandle = 'showDirectoryPicker' in window && window.isSecureContext;
    const MIME = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav', webm: 'audio/webm', aif: 'audio/aiff', aiff: 'audio/aiff', wma: 'audio/x-ms-wma', alac: 'audio/mp4', ape: 'audio/ape', amr: 'audio/amr' };
    const st = { root: null, tracks: new Map(), perm: 'granted', scanning: false, scanDone: 0, scanTotal: 0, memOnly: false, urls: [] };
    let dbp = null;
    const db = () => dbp || (dbp = new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('IndexedDB nie je k dispozícii'));
      const r = indexedDB.open('player-local-' + USER.id, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('tracks', { keyPath: 'path' }); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (stores, mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(stores, mode); const out = fn(t); t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
    const idOf = (path) => { let h = 2166136261; for (let i = 0; i < path.length; i++) { h ^= path.charCodeAt(i); h = Math.imul(h, 16777619); } return -((h >>> 0) % 2000000000 + 1); };
    const extOf = (n) => (n.split('.').pop() || '').toLowerCase();
    const isAudio = (n) => { const e = extOf(n); return !!(S.formats && S.formats[e]) || e in MIME; };
    const baseTitle = (n) => n.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();

    function toTrack(e) {
      const ext = extOf(e.name);
      const t = {
        id: idOf(e.path), local: true, path: e.path, title: e.title || baseTitle(e.name), artist: e.artist || '', album: e.album || (e.path.split('/').slice(-2, -1)[0] || ''),
        genre: e.genre || '', year: e.year || null, track_no: e.track_no || null, duration: e.duration || 0, size: e.size, format: ext, mime: e.type || MIME[ext] || '',
        cover: null, plays: 0, last_played: null, added: null, fav: false, note: false, gain: 0, lyrics: null, file: e.file || null
      };
      if (e.cover) { try { t.localCover = URL.createObjectURL(e.cover); } catch (er) { /* ignore */ } }
      return t;
    }
    function register(e) {
      const old = st.tracks.get(e.path);
      if (old && old.localCover) URL.revokeObjectURL(old.localCover);
      const t = toTrack(e);
      st.tracks.set(e.path, t); S.byId.set(t.id, t);
      return t;
    }
    function unregisterAll() {
      st.tracks.forEach(t => { if (t.localCover) URL.revokeObjectURL(t.localCover); S.byId.delete(t.id); });
      st.tracks.clear();
    }
    async function init() {
      const [root, items] = await Promise.all([tx(['meta'], 'readonly', t => t.objectStore('meta').get('root')), tx(['tracks'], 'readonly', t => t.objectStore('tracks').getAll())]);
      if (!root) return;
      st.root = root;
      (items || []).forEach(register);
      if (root.mode === 'handle' && root.handle) {
        try { st.perm = await root.handle.queryPermission({ mode: 'read' }); } catch (e) { st.perm = 'prompt'; }
        if (st.perm === 'granted') setTimeout(() => scan(true), 2500);
      }
    }
    async function perm(ask) {
      const h = st.root && st.root.handle; if (!h) return false;
      try {
        let p = await h.queryPermission({ mode: 'read' });
        if (p !== 'granted' && ask) p = await h.requestPermission({ mode: 'read' });
        st.perm = p; return p === 'granted';
      } catch (e) { st.perm = 'prompt'; return false; }
    }
    async function fileOf(t, ask) {
      if (t.file) return t.file;
      if (!st.root || st.root.mode !== 'handle') { const e = new Error('Súbor už nie je v zariadení uložený – vyberte priečinok znova.'); e.code = 'missing'; throw e; }
      if (!await perm(ask)) { const e = new Error(`Povoľte prístup k priečinku „${st.root.name}“ (stránka Zo zariadenia → Povoliť).`); e.code = 'perm'; throw e; }
      let dir = st.root.handle; const parts = t.path.split('/');
      try {
        for (const d of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(d);
        return await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
      } catch (er) { const e = new Error(`Súbor „${parts[parts.length - 1]}“ sa v priečinku nenašiel (presunutý alebo zmazaný?).`); e.code = 'missing'; throw e; }
    }
    async function src(t, ask) {
      const f = await fileOf(t, ask);
      const url = URL.createObjectURL(f);
      st.urls.push(url); while (st.urls.length > 3) URL.revokeObjectURL(st.urls.shift());
      return url;
    }

    /** Prejde priečinok (aj podpriečinky) a vráti zoznam hudobných súborov. */
    async function walk(dir, prefix, out, depth = 0) {
      if (depth > 12) return;
      for await (const [name, h] of dir.entries()) {
        if (name.startsWith('.')) continue;
        if (h.kind === 'directory') await walk(h, prefix + name + '/', out, depth + 1);
        else if (isAudio(name)) out.push({ path: prefix + name, name, getFile: () => h.getFile() });
      }
    }
    /** Načíta tagy (názov, interpret, album, obal) a dĺžku – len pre nové alebo zmenené súbory. */
    async function index(list, keepFiles) {
      const known = new Map([...st.tracks.values()].map(t => [t.path, t]));
      const stored = new Map(((await tx(['tracks'], 'readonly', t => t.objectStore('tracks').getAll())) || []).map(e => [e.path, e]));
      const todo = [];
      for (const it of list) {
        const f = it.file || await it.getFile().catch(() => null); if (!f) continue;
        const prev = stored.get(it.path);
        if (prev && prev.size === f.size && prev.mtime === f.lastModified && (!keepFiles || prev.file)) { if (!known.has(it.path)) register(prev); continue; }
        todo.push({ it, f });
      }
      st.scanTotal = todo.length; st.scanDone = 0; progress();
      let i = 0;
      const work = async () => {
        while (i < todo.length) {
          const { it, f } = todo[i++];
          const [tags, duration] = await Promise.all([readTags(f), readDuration(f)]);
          const e = { path: it.path, name: it.name, size: f.size, mtime: f.lastModified, type: f.type || '', duration,
            title: (tags.title || '').trim(), artist: (tags.artist || '').trim(), album: (tags.album || '').trim(), genre: (tags.genre || '').trim(),
            year: parseInt(tags.year, 10) || null, track_no: parseInt(String(tags.track || ''), 10) || null, cover: null };
          if (tags.picture && tags.picture.data && tags.picture.data.length) e.cover = new Blob([new Uint8Array(tags.picture.data)], { type: tags.picture.format || 'image/jpeg' });
          if (keepFiles) e.file = f;
          try { await tx(['tracks'], 'readwrite', t => t.objectStore('tracks').put(e)); }
          catch (er) { if (keepFiles) { st.memOnly = true; const e2 = Object.assign({}, e); delete e2.file; await tx(['tracks'], 'readwrite', t => t.objectStore('tracks').put(e2)).catch(() => {}); } }
          register(e);
          st.scanDone++; if (st.scanDone % 5 === 0) progress();
        }
      };
      await Promise.all([work(), work(), work()]);
      progress(true);
    }
    let progTimer = null;
    function progress(done) {
      clearTimeout(progTimer);
      progTimer = setTimeout(() => { if (route.name === 'local') render(); }, done ? 50 : 400);
    }
    async function scan(quiet) {
      if (st.scanning || !st.root || st.root.mode !== 'handle') return;
      if (!await perm(!quiet)) { if (!quiet) P.toast('Bez povolenia prístupu sa priečinok nedá načítať.', 'warning'); if (route.name === 'local') render(); return; }
      st.scanning = true; if (route.name === 'local') render();
      try {
        const list = []; await walk(st.root.handle, '', list);
        const paths = new Set(list.map(x => x.path));
        const gone = [...st.tracks.keys()].filter(p => !paths.has(p));
        if (gone.length) {
          await tx(['tracks'], 'readwrite', t => { const o = t.objectStore('tracks'); gone.forEach(p => o.delete(p)); });
          gone.forEach(p => { const t = st.tracks.get(p); if (t) { if (t.localCover) URL.revokeObjectURL(t.localCover); S.byId.delete(t.id); st.tracks.delete(p); } });
        }
        const before = st.tracks.size;
        await index(list, false);
        const added = st.tracks.size - before;
        if (!quiet || added || gone.length) P.toast(`Priečinok „${st.root.name}“: ${st.tracks.size} ${plural(st.tracks.size, 'skladba', 'skladby', 'skladieb')}${added ? `, nové: ${added}` : ''}${gone.length ? `, odstránené: ${gone.length}` : ''}`, 'success');
      } catch (e) { P.toast('Priečinok sa nepodarilo načítať: ' + e.message, 'danger'); }
      finally { st.scanning = false; if (route.name === 'local') render(); }
    }
    async function setRoot(root) {
      unregisterAll();
      await tx(['meta', 'tracks'], 'readwrite', t => { t.objectStore('tracks').clear(); t.objectStore('meta').put(root, 'root'); });
      st.root = root; st.memOnly = false;
    }
    async function connect() {
      if (canHandle) {
        let h;
        try { h = await window.showDirectoryPicker({ id: 'player-local', mode: 'read' }); } catch (e) { if (e.name !== 'AbortError') P.toast(e.message, 'danger'); return; }
        await setRoot({ mode: 'handle', name: h.name, handle: h, at: Date.now() });
        st.perm = 'granted';
        await scan(false);
        return;
      }
      pickFiles(true);
    }
    /** Mobil a prehliadače bez trvalého prístupu: výber priečinka (ak to ide) alebo súborov – skopírujú sa do úložiska prehliadača. */
    function pickFiles(folder) {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.multiple = true; inp.hidden = true;
      if (folder) { inp.webkitdirectory = true; inp.setAttribute('directory', ''); } else inp.accept = 'audio/*,' + Object.keys(MIME).map(e => '.' + e).join(',');
      inp.addEventListener('change', async () => {
        const files = [...inp.files].filter(f => isAudio(f.name)); inp.remove();
        if (!files.length) { P.toast('Nevybrali ste žiadne hudobné súbory.', 'warning'); return; }
        const rootName = folder && files[0].webkitRelativePath ? files[0].webkitRelativePath.split('/')[0] : 'Vybrané súbory';
        if (!st.root || st.root.mode === 'handle') await setRoot({ mode: 'files', name: rootName, at: Date.now() });
        const list = files.map(f => {
          const rel = (f.webkitRelativePath || f.name).split('/');
          const path = (folder && rel.length > 1 ? rel.slice(1) : [rel[rel.length - 1]]).join('/');
          return { path: folder ? path : path, name: f.name, file: f };
        });
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        st.scanning = true; if (route.name === 'local') render(); else location.hash = '#local';
        try { await index(list, true); } finally { st.scanning = false; }
        P.toast(st.memOnly ? 'Skladby sú pripravené, ale v zariadení nie je miesto na ich uloženie – po zatvorení ich bude treba vybrať znova.' : `Pripravené: ${list.length} ${plural(list.length, 'skladba', 'skladby', 'skladieb')} – hrajú priamo zo zariadenia`, st.memOnly ? 'warning' : 'success', 6000);
        if (route.name === 'local') render();
      });
      document.body.appendChild(inp); inp.click();
    }
    async function disconnect() {
      if (!await confirmDlg('Odpojiť priečinok?', st.root && st.root.mode === 'files' ? 'Skladby skopírované v prehliadači sa vymažú. Súbory v telefóne alebo počítači zostanú.' : 'Prehrávač prestane priečinok vidieť. Súbory v počítači zostanú.', 'Odpojiť')) return;
      const ids = new Set([...st.tracks.values()].map(t => t.id));
      if (current() && ids.has(current().id)) audio.pause();
      S.queue = S.queue.filter(id => !ids.has(id) || id === S.queue[S.qi]);
      unregisterAll();
      await tx(['meta', 'tracks'], 'readwrite', t => { t.objectStore('tracks').clear(); t.objectStore('meta').delete('root'); }).catch(() => {});
      st.root = null; render();
    }
    function all() { return [...st.tracks.values()].sort((a, b) => a.path.localeCompare(b.path, 'sk', { numeric: true })); }
    /** Obsah podpriečinka: priame podpriečinky (s počtom skladieb) a skladby. */
    function folderView(dir) {
      const pre = dir ? dir + '/' : '';
      const subs = new Map(), files = [];
      all().forEach(t => {
        if (!t.path.startsWith(pre)) return;
        const rest = t.path.slice(pre.length), i = rest.indexOf('/');
        if (i < 0) files.push(t); else { const n = rest.slice(0, i); subs.set(n, (subs.get(n) || 0) + 1); }
      });
      return { subs: [...subs.entries()].sort((a, b) => a[0].localeCompare(b[0], 'sk', { numeric: true })), files, deep: all().filter(t => t.path.startsWith(pre)) };
    }
    function render(view = $('#view'), dir = route.name === 'local' ? (route.arg || '') : '') {
      if (route.name !== 'local') return;
      viewTitle = 'Zo zariadenia';
      const r = st.root;
      const mobile = matchMedia('(hover: none)').matches;
      const how = canHandle ? 'Vyberte priečinok s hudbou v počítači. Skladby sa prehrávajú priamo z disku – nič sa nenahráva na server. Prehrávač si priečinok zapamätá a nové skladby v ňom nájde sám.'
        : 'Vyberte priečinok (alebo súbory) s hudbou v telefóne či počítači. Skladby sa prehrávajú priamo zo zariadenia – nič sa nenahráva na server. Prehliadač si ich uloží u seba, takže budú k dispozícii aj nabudúce.';
      if (!r) {
        currentList = [];
        view.innerHTML = headerHtml({ title: 'Zo zariadenia', sub: 'Hudba z priečinka v počítači alebo telefóne – bez nahrávania' })
          + `<div class="empty local-empty"><i class="bi bi-hdd"></i><p>${how}</p>
            <div class="d-flex flex-wrap gap-2 justify-content-center">
              <button class="btn btn-primary btn-pill" data-local="connect"><i class="bi bi-folder2-open"></i> Vybrať priečinok</button>
              ${canHandle ? '' : '<button class="btn btn-outline-primary btn-pill" data-local="files"><i class="bi bi-file-earmark-music"></i> Vybrať súbory</button>'}
            </div>
            ${!canHandle && /iPhone|iPad|iPod/.test(navigator.userAgent) ? '<p class="small text-body-secondary mt-3">Na iPhone sa dajú vybrať len súbory (napr. z aplikácie Súbory), nie celý priečinok.</p>' : ''}</div>`;
        bindLocal(view);
        return;
      }
      const v = folderView(dir);
      currentList = v.deep;
      const parts = dir ? dir.split('/') : [];
      const crumbs = parts.length ? `<nav class="crumbs" aria-label="Cesta"><a class="crumb" href="#local"><i class="bi bi-hdd"></i> ${esc(r.name)}</a>${parts.map((x, i) => i < parts.length - 1 ? `<i class="bi bi-chevron-right crumb-sep"></i><a class="crumb" href="#local/${encodeURIComponent(parts.slice(0, i + 1).join('/'))}"><i class="bi bi-folder2"></i> ${esc(x)}</a>` : `<i class="bi bi-chevron-right crumb-sep"></i><span class="crumb crumb-cur"><i class="bi bi-folder2-open"></i> ${esc(x)}</span>`).join('')}</nav><div class="mt-1">` : '';
      const needPerm = r.mode === 'handle' && st.perm !== 'granted';
      view.innerHTML = headerHtml({ kicker: 'Zo zariadenia', title: parts.length ? parts[parts.length - 1] : r.name,
        sub: crumbs + `${summary(v.deep)} · ${r.mode === 'handle' ? '<i class="bi bi-pc-display"></i> priečinok v počítači' : '<i class="bi bi-phone"></i> uložené v prehliadači'}` + (parts.length ? '</div>' : ''),
        actions: (v.deep.length ? '<button class="btn btn-primary btn-pill" data-action="play-all"><i class="bi bi-play-fill"></i> Prehrať</button> <button class="btn btn-outline-secondary btn-pill" data-action="shuffle-all"><i class="bi bi-shuffle"></i><span class="d-none d-sm-inline"> Náhodne</span></button>' : '')
          + (r.mode === 'handle' ? `<button class="btn btn-outline-secondary btn-pill" data-local="rescan"${st.scanning ? ' disabled' : ''} title="Nájsť nové a zmenené skladby"><i class="bi bi-arrow-clockwise"></i><span class="d-none d-sm-inline"> Obnoviť</span></button>`
            : `<button class="btn btn-outline-secondary btn-pill" data-local="add" title="Pridať ďalšie skladby"><i class="bi bi-plus-lg"></i><span class="d-none d-sm-inline"> Pridať</span></button>`)
          + `<div class="dropdown d-inline-block"><button class="btn btn-outline-secondary btn-pill" data-bs-toggle="dropdown" aria-label="Možnosti"><i class="bi bi-three-dots"></i></button>
            <ul class="dropdown-menu dropdown-menu-end shadow">
              <li><button class="dropdown-item" data-local="connect"><i class="bi bi-folder2-open"></i> Vybrať iný priečinok</button></li>
              ${r.mode === 'files' ? '<li><button class="dropdown-item" data-local="files"><i class="bi bi-file-earmark-music"></i> Pridať súbory</button></li>' : ''}
              ${v.deep.length && !document.documentElement.classList.contains('kiosk') ? '<li><button class="dropdown-item" data-local="upload"><i class="bi bi-cloud-arrow-up"></i> Nahrať tento priečinok do knižnice</button></li>' : ''}
              <li><hr class="dropdown-divider"></li>
              <li><button class="dropdown-item text-danger" data-local="disconnect"><i class="bi bi-x-circle"></i> Odpojiť</button></li></ul></div>` })
        + (needPerm ? `<div class="alert alert-warning d-flex flex-wrap align-items-center gap-2"><i class="bi bi-shield-lock"></i><span class="flex-grow-1">Prehliadač potrebuje znova povoliť prístup k priečinku „${esc(r.name)}“.</span><button class="btn btn-sm btn-warning btn-pill" data-local="perm">Povoliť prístup</button></div>` : '')
        + (st.scanning ? `<div class="alert alert-secondary small d-flex align-items-center gap-2"><span class="spinner-border spinner-border-sm"></span> Načítavam skladby${st.scanTotal ? ` – ${st.scanDone} / ${st.scanTotal}` : '…'}</div>` : '')
        + (v.subs.length ? `<div class="tree tree-page tree-root mb-3">${v.subs.map(([n, c]) => `<div class="tree-row tree-row-folder" style="--d:0"><span class="tree-ico"><i class="bi bi-folder2"></i></span>
            <a class="tree-name" href="#local/${encodeURIComponent((dir ? dir + '/' : '') + n)}"><b>${esc(n)}</b><small class="text-body-secondary">${c} ${plural(c, 'skladba', 'skladby', 'skladieb')}</small></a>
            <button class="btn btn-icon btn-sm tree-play" data-local-play="${esc((dir ? dir + '/' : '') + n)}" aria-label="Prehrať priečinok"><i class="bi bi-play-fill"></i></button></div>`).join('')}</div>` : '')
        + '<div id="list"></div>'
        + (mobile || canHandle ? '' : '');
      trackList($('#list', view), v.files, { context: r.name + (dir ? ' › ' + dir : ''), numbers: false,
        empty: v.subs.length ? '' : `<div class="empty"><i class="bi bi-music-note"></i><p>${st.scanning ? 'Načítavam…' : 'V tomto priečinku nie sú žiadne skladby.'}</p></div>` });
      bindLocal(view);
    }
    function bindLocal(view) {
      $$('[data-local]', view).forEach(b => b.addEventListener('click', async () => {
        const a = b.dataset.local;
        if (a === 'connect') connect();
        else if (a === 'files' || a === 'add') pickFiles(a === 'add' ? !/iPhone|iPad|iPod/.test(navigator.userAgent) : false);
        else if (a === 'rescan') scan(false);
        else if (a === 'perm') { if (await perm(true)) { render(); scan(true); } }
        else if (a === 'disconnect') disconnect();
        else if (a === 'upload') uploadDir(route.arg || '');
      }));
      $$('[data-local-play]', view).forEach(b => b.addEventListener('click', () => {
        const pre = b.dataset.localPlay + '/';
        const l = all().filter(t => t.path.startsWith(pre)); if (l.length) playList(l.map(t => t.id), 0, b.dataset.localPlay);
      }));
    }
    async function uploadDir(dir) {
      const pre = dir ? dir + '/' : '';
      const l = all().filter(t => t.path.startsWith(pre));
      if (!l.length) return;
      if (!await confirmDlg('Nahrať do knižnice?', `${l.length} ${plural(l.length, 'skladba sa nahrá', 'skladby sa nahrajú', 'skladieb sa nahrá')} na server – potom budú aj na iných zariadeniach. Podpriečinky sa stanú playlistami.`, 'Nahrať', false)) return;
      const files = [];
      for (const t of l) { try { const f = await fileOf(t, true); files.push({ file: f, path: (st.root.name + '/' + t.path).split('/').slice(0, -1).join('/') }); } catch (e) { /* ignore */ } }
      const n = queueUploads(files, { kind: 'grp', fid: '', looseName: st.root.name });
      if (n) { P.toast(`Nahrávam ${n} ${plural(n, 'skladbu', 'skladby', 'skladieb')} – priebeh v „Nahrať hudbu“`, 'secondary', 5000); }
    }
    async function menu(id) {
      const t = S.byId.get(id); if (!t) return;
      const r = await choose(t.title, [['next', '⏭ Prehrať ako ďalšiu'], ['queue', '＋ Pridať do fronty'], ['folder', '📂 Otvoriť priečinok'], ...(document.documentElement.classList.contains('kiosk') ? [] : [['upload', '⇪ Nahrať do knižnice']])]);
      if (r === 'next') { addToQueue([id], true); P.toast('Zaradené ako ďalšia skladba'); }
      else if (r === 'queue') { addToQueue([id]); P.toast('Pridané do fronty'); }
      else if (r === 'folder') location.hash = '#local/' + encodeURIComponent(t.path.split('/').slice(0, -1).join('/'));
      else if (r === 'upload') {
        try { const f = await fileOf(t, true); const n = queueUploads([{ file: f, path: '' }]); if (n) P.toast('Nahrávam do knižnice – priebeh v „Nahrať hudbu“', 'secondary'); } catch (e) { P.toast(e.message, 'warning'); }
      }
    }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && st.root && st.root.mode === 'handle' && st.perm === 'granted' && !st.scanning && Date.now() - (st.lastAuto || 0) > 120000) { st.lastAuto = Date.now(); scan(true); } });
    return { init, render, src, menu, connect, count: () => st.tracks.size, has: () => !!st.root, debug: () => ({ root: st.root && { mode: st.root.mode, name: st.root.name }, n: st.tracks.size, perm: st.perm, memOnly: st.memOnly }), pickFiles };
  })();
  window.PlayerLocal = { debug: () => LOCAL.debug() };

  // ------------------------------------------------------------------ farba podľa obalu
  const TINT = { id: 0 };
  function coverTint(t) {
    const root = document.documentElement;
    if (!t || !(t.cover || t.localCover) || !S.prefs.coverTint) { root.style.removeProperty('--pl-cover-rgb'); root.classList.remove('has-tint'); TINT.id = 0; return; }
    if (TINT.id === t.id) return;
    TINT.id = t.id;
    const img = new Image();
    img.onload = () => {
      if (TINT.id !== t.id) return;
      try {
        const c = document.createElement('canvas'); c.width = c.height = 24;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 24, 24);
        const d = x.getImageData(0, 0, 24, 24).data;
        // najsýtejšie farby majú väčšiu váhu (aby šedé okraje nezmyli výsledok)
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const sat = mx ? (mx - mn) / mx : 0, lum = mx / 255;
          const k = 0.05 + sat * sat * (lum > 0.12 && lum < 0.97 ? 1 : 0.1);
          r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; w += k;
        }
        root.style.setProperty('--pl-cover-rgb', `${Math.round(r / w)}, ${Math.round(g / w)}, ${Math.round(b / w)}`);
        root.classList.add('has-tint');
      } catch (e) { root.classList.remove('has-tint'); }
    };
    img.onerror = () => { if (TINT.id === t.id) root.classList.remove('has-tint'); };
    img.src = coverUrl(t);
  }

  // ------------------------------------------------------------------ rýchle príkazy (Ctrl+K)
  const CMDK = (() => {
    let box = null, items = [], sel = 0;
    const kiosk = () => document.documentElement.classList.contains('kiosk');
    function build() {
      const out = [];
      const nav = [['#library', 'bi-music-note-list', 'Skladby'], ['#albums', 'bi-disc', 'Albumy'], ['#artists', 'bi-person-video2', 'Interpreti'], ['#genres', 'bi-tags', 'Žánre'],
        ['#favorites', 'bi-heart', 'Obľúbené'], ['#recent', 'bi-clock-history', 'Nedávno hrané'], ['#queue', 'bi-list-ol', 'Fronta'], ['#playlists', 'bi-collection-play', 'Playlisty'],
        ['#notes', 'bi-journal-richtext', 'Poznámky'], ['#offline', 'bi-cloud-check', 'Offline'], ['#local', 'bi-hdd', 'Zo zariadenia (bez nahrávania)'], ['#stats', 'bi-graph-up', 'Štatistiky'], ['#visualizer', 'bi-soundwave', 'Vizualizácia']];
      if (!kiosk()) nav.push(['#upload', 'bi-cloud-arrow-up', 'Nahrať hudbu'], ['#settings', 'bi-gear', 'Nastavenia']);
      nav.forEach(([h, i, l]) => out.push({ g: 'Prejsť na', i, l, run: () => { location.hash = h; } }));
      const cur = current();
      const acts = [
        ['bi-play-fill', audio.paused ? 'Prehrať' : 'Pauza', () => toggle(), 'pauza spustit'],
        ['bi-skip-forward-fill', 'Ďalšia skladba', () => next(), 'next'],
        ['bi-skip-backward-fill', 'Predchádzajúca skladba', () => prev(), 'prev'],
        ['bi-shuffle', S.shuffle ? 'Vypnúť náhodné poradie' : 'Zapnúť náhodné poradie', () => setShuffle(!S.shuffle), 'shuffle'],
        ['bi-arrows-fullscreen', 'Otvoriť prehrávač na celú obrazovku', () => openNowPlaying(), 'now playing'],
        ['bi-circle-half', 'Prepnúť tému (svetlá / tmavá)', () => P.toggleTheme(), 'theme dark light'],
        ['bi-sliders2-vertical', 'Ekvalizér', () => openEq(), 'equalizer eq'],
        ['bi-pin-angle', S.prefs.eqPin ? 'Odopnúť ekvalizér' : 'Pripnúť ekvalizér na každú stránku', () => toggleEqPin(), 'equalizer eq pin'],
        ['bi-keyboard', 'Upraviť klávesové skratky', () => { try { localStorage.setItem('player.setTab', 'keys'); } catch (e) { /* ignore */ } location.hash = '#settings'; if (route.name === 'settings') render(); }, 'shortcuts klavesy'],
        ['bi-ui-checks', 'Skontrolovať pripravenosť na offline', () => { location.hash = '#offline'; }, 'offline check']
      ];
      if (cur && !OFF.has(cur.id)) acts.push(['bi-cloud-arrow-down', 'Uložiť hranú skladbu offline', () => OFF.save([cur]), 'offline save']);
      if (!PROT().on) acts.push(['bi-lock-fill', 'Zamknúť prehrávač', () => { S.prefs.protect = Object.assign({}, PROT(), { on: true }); savePrefs(); applyPrefs(); P.toast('🔒 Zamknuté'); }, 'lock zamok']);
      else acts.push(['bi-unlock', 'Odomknúť prehrávač', () => unlockPlayer(), 'unlock zamok']);
      if (!kiosk()) acts.push(['bi-plus-lg', 'Nový playlist', () => newPlaylist(''), 'create'], ['bi-folder-plus', 'Nová zložka playlistov', () => newFolder(''), 'create folder'], ['bi-signpost-2', 'Sprievodca aplikáciou', () => runTour(true), 'help tour navod']);
      acts.forEach(([i, l, run, kw]) => out.push({ g: 'Akcie', i, l, run, kw }));
      folders().forEach(f => out.push({ g: 'Zložky', i: 'bi-folder2', l: f.name, sub: folderPath(f.id).slice(0, -1).map(x => x.name).join(' › '), run: () => { location.hash = '#folder/' + f.id; } }));
      orderedPlaylists().forEach(pl => out.push({ g: 'Playlisty', i: 'bi-music-note-list', l: pl.name, sub: `${pl.tracks.length} ${plural(pl.tracks.length, 'skladba', 'skladby', 'skladieb')}`, run: () => { location.hash = '#playlist/' + pl.id; }, play: () => playList(pl.tracks, 0, pl.name) }));
      smartLists().forEach(sp => out.push({ g: 'Playlisty', i: 'bi-magic', l: sp.name, sub: 'Inteligentný', run: () => { location.hash = '#smart/' + sp.id; } }));
      return out;
    }
    let all = [];
    function filter(q) {
      const words = norm(q).split(/\s+/).filter(Boolean);
      const match = (txt) => words.every(w => txt.includes(w));
      let res = words.length ? all.filter(it => match(norm(it.l + ' ' + (it.sub || '') + ' ' + (it.kw || '') + ' ' + it.g))) : all.filter(it => it.g !== 'Zložky' && it.g !== 'Playlisty').slice(0, 14);
      if (words.length) {
        const tr = S.tracks.filter(t => match(norm(t.title + ' ' + t.artist + ' ' + t.album))).slice(0, 8)
          .map(t => ({ g: 'Skladby', img: coverUrl(t), l: t.title, sub: [t.artist, t.album].filter(Boolean).join(' · '), run: () => playList([t.id], 0, t.title), queue: () => { addToQueue([t.id], true); P.toast('Zaradené ako ďalšia skladba'); } }));
        res = res.slice(0, 30).concat(tr);
      }
      return res;
    }
    function draw() {
      const list = $('#cmdk-list', box);
      if (!items.length) { list.innerHTML = '<div class="cmdk-empty">Nič sa nenašlo</div>'; return; }
      let g = '', h = '';
      items.forEach((it, i) => {
        if (it.g !== g) { g = it.g; h += `<div class="cmdk-group">${esc(g)}</div>`; }
        h += `<div class="cmdk-item${i === sel ? ' active' : ''}" data-i="${i}" role="option" aria-selected="${i === sel}">
          ${it.img ? `<img src="${esc(it.img)}" alt="" loading="lazy">` : `<i class="bi ${it.i}"></i>`}
          <span class="cmdk-l"><b>${esc(it.l)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span>
          ${it.queue ? '<button type="button" class="btn btn-icon btn-sm" data-cq title="Zaradiť ako ďalšiu"><i class="bi bi-list-ol"></i></button>' : ''}
          ${it.play ? '<button type="button" class="btn btn-icon btn-sm" data-cp title="Prehrať"><i class="bi bi-play-fill"></i></button>' : ''}</div>`;
      });
      list.innerHTML = h;
      const a = $('.cmdk-item.active', list); if (a) a.scrollIntoView({ block: 'nearest' });
    }
    function update() { items = filter($('#cmdk-input', box).value); sel = 0; draw(); }
    function pick(i, how) {
      const it = items[i]; if (!it) return;
      close();
      setTimeout(() => { if (how === 'queue' && it.queue) it.queue(); else if (how === 'play' && it.play) it.play(); else it.run(); }, 30);
    }
    function ensure() {
      if (box) return;
      document.body.insertAdjacentHTML('beforeend', `<div class="cmdk" id="cmdk" hidden><div class="cmdk-backdrop" data-cmdk-close></div>
        <div class="cmdk-panel" role="dialog" aria-modal="true" aria-label="Rýchle príkazy">
          <div class="cmdk-search"><i class="bi bi-search"></i><input id="cmdk-input" type="search" placeholder="Hľadať stránku, playlist, zložku, skladbu alebo akciu…" autocomplete="off" aria-label="Hľadať"><kbd class="d-none d-md-inline">Esc</kbd></div>
          <div class="cmdk-list" id="cmdk-list" role="listbox"></div>
          <div class="cmdk-foot d-none d-md-flex"><span><kbd>↑</kbd><kbd>↓</kbd> výber</span><span><kbd>Enter</kbd> otvoriť</span><span><kbd>Ctrl</kbd>+<kbd>K</kbd> kedykoľvek</span></div></div></div>`);
      box = $('#cmdk');
      const inp = $('#cmdk-input', box);
      inp.addEventListener('input', update);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
        else if (e.key === 'Enter') { e.preventDefault(); pick(sel, e.shiftKey ? 'queue' : ''); }
        else if (e.key === 'Escape') { e.preventDefault(); close(); }
      });
      box.addEventListener('click', (e) => {
        if (e.target.closest('[data-cmdk-close]')) { close(); return; }
        const row = e.target.closest('.cmdk-item'); if (!row) return;
        pick(+row.dataset.i, e.target.closest('[data-cq]') ? 'queue' : e.target.closest('[data-cp]') ? 'play' : '');
      });
    }
    function open() {
      ensure(); all = build();
      box.hidden = false; document.body.classList.add('cmdk-open');
      const inp = $('#cmdk-input', box); inp.value = ''; update();
      setTimeout(() => inp.focus(), 20);
    }
    function close() { if (!box || box.hidden) return; box.hidden = true; document.body.classList.remove('cmdk-open'); }
    return { open, close, isOpen: () => !!(box && !box.hidden) };
  })();

  // ------------------------------------------------------------------ gestá na dotykovej obrazovke
  (function gestures() {
    let g = null;
    const kiosk = () => document.documentElement.classList.contains('kiosk');
    const reset = (el) => { if (!el) return; el.style.transition = 'transform .18s'; el.style.transform = ''; el.classList.remove('sw-left', 'sw-right', 'sw-go'); setTimeout(() => { el.style.transition = ''; }, 200); };
    document.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || !S.prefs.gestures || SEL.on) return;
      if (e.target.closest('button, a, input, select, [data-drag], .tr-drag')) {
        if (!e.target.closest('.pb-track')) return;
      }
      const row = e.target.closest('#view .track-row');
      const bar = !row && e.target.closest('#player-bar .pb-track');
      const np = !row && !bar && e.target.closest('#now-playing .np-header');
      if (!row && !bar && !np) return;
      g = { row, bar, np, x: e.clientX, y: e.clientY, dx: 0, dy: 0, axis: '', id: e.pointerId };
    }, { passive: true });
    document.addEventListener('pointermove', (e) => {
      if (!g || e.pointerId !== g.id) return;
      g.dx = e.clientX - g.x; g.dy = e.clientY - g.y;
      if (!g.axis && Math.hypot(g.dx, g.dy) > 12) g.axis = Math.abs(g.dx) > Math.abs(g.dy) * 1.3 ? 'x' : 'y';
      if (g.row && g.axis === 'x') {
        const dx = Math.max(-120, Math.min(120, g.dx));
        g.row.style.transform = `translateX(${dx}px)`;
        g.row.classList.toggle('sw-left', dx < 0); g.row.classList.toggle('sw-right', dx > 0); g.row.classList.toggle('sw-go', Math.abs(dx) > 80);
      }
    }, { passive: true });
    const end = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const s = g; g = null;
      if (s.row) {
        const id = +s.row.dataset.id, t = T(id);
        if (s.axis === 'x' && Math.abs(s.dx) > 80 && t) {
          s.row.dataset.swiped = Date.now();
          if (s.dx < 0) { addToQueue([id], true); P.toast(`„${t.title}“ – zaradené ako ďalšia`, 'secondary', 2000); }
          else if (!kiosk()) toggleFav(t);
          if (navigator.vibrate) try { navigator.vibrate(10); } catch (er) { /* ignore */ }
        }
        reset(s.row); return;
      }
      if (s.bar && s.axis === 'y' && s.dy < -40) { openNowPlaying(); return; }
      if (s.bar && s.axis === 'x' && Math.abs(s.dx) > 70) { s.bar.dataset.swiped = Date.now(); if (s.dx < 0) next(); else prev(); return; }
      if (s.np && s.axis === 'y' && s.dy > 90) closeNowPlaying();
    };
    document.addEventListener('pointerup', end, { passive: true });
    document.addEventListener('pointercancel', (e) => { if (g && e.pointerId === g.id) { reset(g.row); g = null; } });
    // po potiahnutí nespúšťať klik (prehratie skladby / otvorenie prehrávača)
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-swiped]');
      if (el && Date.now() - +el.dataset.swiped < 500) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  })();

  // ------------------------------------------------------------------ sprievodca pri prvom spustení
  const TOUR_KEY = 'player.tour.' + USER.id;
  async function runTour(force) {
    if (!force) { try { if (localStorage.getItem(TOUR_KEY)) return; } catch (e) { return; } }
    if (!force && (document.querySelector('.modal.show') || document.documentElement.classList.contains('kiosk'))) return;
    const touch = matchMedia('(hover: none)').matches;
    const steps = [
      ['bi-music-note-beamed', 'Vitajte v prehrávači', `Vaša hudba na jednom mieste – aj bez internetu. Tento krátky sprievodca ukáže to najdôležitejšie (${S.tracks.length ? 'v knižnici máte ' + S.tracks.length + ' ' + plural(S.tracks.length, 'skladbu', 'skladby', 'skladieb') : 'knižnica je zatiaľ prázdna'}).`],
      ['bi-cloud-arrow-up', 'Nahrajte hudbu', 'V časti <b>Nahrať</b> vyberte súbory alebo celé priečinky. Hore zvolíte, kam sa skladby zaradia – z priečinkov môžu rovno vzniknúť playlisty a zložky. Na počítači stačí súbory pretiahnuť na playlist alebo zložku.'],
      ['bi-collection-play', 'Playlisty a zložky', 'Playlisty si triedite do zložiek a skladby v playliste tiež. Viac položiek naraz presuniete tlačidlom <b>Vybrať</b>' + (touch ? ' alebo podržaním prsta na položke.' : '.')],
      ['bi-cloud-check', 'Aj bez internetu', 'V časti <b>Offline</b> zapnite automatické ukladanie obľúbených alebo playlistov. Kontrola pripravenosti ukáže, či je všetko v zariadení. Keď vypadne internet, prehrávač pokračuje uloženými skladbami.'],
      ['bi-lock-fill', 'Ochrana prehrávania', 'Zámok v pásiku nad prehrávačom zabráni zastaveniu alebo prepnutiu skladby. V Nastaveniach mu môžete dať PIN a zapnúť režim kiosk.'],
      [touch ? 'bi-hand-index-thumb' : 'bi-command', touch ? 'Gestá' : 'Rýchle príkazy', touch ? 'Potiahnite skladbu <b>doľava</b> = zaradiť ako ďalšiu, <b>doprava</b> = obľúbená. Prehrávač dole potiahnite <b>nahor</b> na celú obrazovku, do strán = ďalšia / predchádzajúca.'
        : 'Stlačte <kbd>Ctrl</kbd>+<kbd>K</kbd> a napíšte, kam chcete ísť alebo čo prehrať – stránky, playlisty, zložky, skladby aj akcie.']
    ];
    for (let i = 0; i < steps.length; i++) {
      const [ic, title, text] = steps[i];
      const dots = steps.map((_, j) => `<span class="tour-dot${j === i ? ' on' : ''}"></span>`).join('');
      const last = i === steps.length - 1;
      const r = await dialog({ title, html: `<div class="tour"><div class="tour-ico"><i class="bi ${ic}"></i></div><p>${text}</p><div class="tour-dots">${dots}</div>
        <div class="d-flex gap-2 justify-content-between mt-3"><button type="button" class="btn btn-link" data-choice="skip">${last ? '' : 'Preskočiť'}</button>
        <button type="button" class="btn btn-primary btn-pill px-4" data-choice="next">${last ? 'Začať' : 'Ďalej'} <i class="bi bi-arrow-right"></i></button></div></div>` });
      if (r !== 'next') break;
    }
    try { localStorage.setItem(TOUR_KEY, '1'); } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------------------ globálne akcie
  function openNowPlaying() {
    if (S.prefs.carAuto) { carOpen(); return; }
    if ($('#now-playing').classList.contains('open')) return;
    $('#now-playing').classList.add('open'); $('#now-playing').setAttribute('aria-hidden', 'false'); document.body.classList.add('np-open');
    pushOverlay(); updateWakeLock();
  }
  function closeNowPlaying(fromBack) {
    if (!$('#now-playing').classList.contains('open')) return;
    $('#now-playing').classList.remove('open'); $('#now-playing').setAttribute('aria-hidden', 'true'); document.body.classList.remove('np-open');
    if (fromBack !== true) popOverlay();
    updateWakeLock();
  }

  // ------------------------------------------------------------------ ochrana pred zatvorením aplikácie (tlačidlo Späť, zatvorenie karty)
  /**
   * História: [root] → [guard] → #stránky… Tlačidlo Späť najprv zatvorí otvorené okná (každé okno má vlastný záznam),
   * potom ide po stránkach aplikácie a až na úplnom začiatku (root) sa pýta, či naozaj odísť.
   */
  let leaving = false, skipPops = 0, exitTimer = null;
  window.PLAYER_ALLOW_LEAVE = () => { leaving = true; };
  const exitGuardOn = () => guardMode('back') !== 'allow';
  function downloadFile(url) {
    const a = document.createElement('a'); a.href = url; a.download = ''; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  }
  function pushOverlay() { try { history.pushState({ pg: 'ov' }, ''); } catch (e) { /* ignore */ } }
  function popOverlay() {
    if (history.state && history.state.pg === 'ov') { skipPops++; history.back(); }
  }
  function openOverlays() {
    return { modal: document.querySelector('.modal.show'), np: $('#now-playing').classList.contains('open'), ctx: ctxMenu.classList.contains('show'), car: !!(CAR && CAR.on) };
  }
  if (!history.state || !['guard', 'ov'].includes(history.state.pg)) {
    try { history.replaceState({ pg: 'root' }, ''); history.pushState({ pg: 'guard' }, ''); } catch (e) { /* ignore */ }
  }
  window.addEventListener('popstate', async (e) => {
    if (skipPops > 0) { skipPops--; return; }
    const st = e.state || {};
    // 1) Späť zatvorí otvorené okno
    const o = openOverlays();
    if (o.modal || o.np || o.ctx || o.car) {
      if (o.ctx) closeCtx();
      if (o.modal) { closingByBack = true; const inst = bootstrap.Modal.getInstance(o.modal); if (inst) inst.hide(); }
      else if (o.car) carClose(true);
      else if (o.np) closeNowPlaying(true);
      if (st.pg === 'root') { try { history.pushState({ pg: 'guard' }, ''); } catch (err) { /* ignore */ } }
      return;
    }
    if (st.pg !== 'root') return; // bežná navigácia medzi stránkami aplikácie (hashchange to vyrieši)
    // 2) úplný začiatok – odchod z aplikácie
    if (!exitGuardOn()) { leaving = true; history.back(); return; }
    if (guardMode('back') === 'block') {
      try { history.pushState({ pg: 'guard' }, ''); } catch (err) { /* ignore */ }
      P.toast(lockOn() ? '🔒 Prehrávač je zamknutý. Na zatvorenie ho najprv odomknite (podržte zámok).' : 'Zatvorenie tlačidlom Späť je v Nastaveniach zakázané.', 'warning', 4000);
      return;
    }
    // prvé stlačenie: upozornenie; ak do 2,5 s príde druhé, prehliadač aplikáciu normálne zatvorí
    leaving = true;
    P.toast('Stlačte Späť ešte raz na zatvorenie prehrávača', 'warning', 2500);
    clearTimeout(exitTimer);
    exitTimer = setTimeout(() => {
      leaving = false;
      if (history.state && history.state.pg === 'root') { try { history.pushState({ pg: 'guard' }, ''); } catch (err) { /* ignore */ } }
    }, 2500);
  });
  // každé otvorené modálne okno má vlastný záznam v histórii, aby ho Späť zatvoril
  let closingByBack = false;
  document.addEventListener('shown.bs.modal', () => pushOverlay());
  document.addEventListener('hidden.bs.modal', () => {
    if (closingByBack) { closingByBack = false; return; }
    popOverlay();
  });
  // zatvorenie karty / obnovenie stránky počas hrania – prehliadač zobrazí potvrdenie
  window.addEventListener('beforeunload', (e) => {
    if (leaving || guardMode('close') !== 'confirm') return;
    e.preventDefault(); e.returnValue = '';
  });
  // odkazy mimo aplikácie (napr. Administrácia) – bez potvrdzovania
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (a && !a.getAttribute('href').startsWith('#') && !a.hasAttribute('download') && a.target !== '_blank') leaving = true;
  }, true);
  /** Prechod na stránku z okna (prehrávač) – záznam okna v histórii sa nahradí, aby Späť fungovalo prirodzene. */
  function navFromOverlay(hash) {
    closeNowPlaying(true);
    if (history.state && history.state.pg === 'ov') { history.replaceState(null, '', hash); parseHash(); closeCtx(); render(); window.scrollTo(0, 0); }
    else location.hash = hash;
  }
  document.addEventListener('submit', (e) => { if (e.target.matches('form[action$="logout.php"]') && e.target.dataset.ready) leaving = true; }, true);

  document.addEventListener('click', async (e) => {
    const inb = e.target.closest('[data-item-note]');
    if (inb) { e.preventDefault(); e.stopPropagation(); openItemNote(inb.dataset.itemNote); return; }
    const pg = e.target.closest('[data-play-group]');
    if (pg) {
      e.preventDefault(); e.stopPropagation();
      const [list, name] = groupTracks(pg.dataset.playGroup);
      const gi = pg.dataset.playGroup.indexOf(':');
      playList(list.map(t => t.id), 0, name, false, '#' + pg.dataset.playGroup.slice(0, gi) + '/' + encodeURIComponent(pg.dataset.playGroup.slice(gi + 1)));
      return;
    }
    const a = e.target.closest('[data-action]'); if (!a) return;
    const act = a.dataset.action;
    try {
      switch (act) {
        case 'toggle': toggle(); break;
        case 'next': next(); break;
        case 'prev': prev(); break;
        case 'shuffle': setShuffle(!S.shuffle); break;
        case 'repeat': cycleRepeat(); break;
        case 'cast': castPrompt(); break;
        case 'mute': audio.muted = !audio.muted; if (!audio.muted && audio.volume === 0) audio.volume = 0.5; saveState(); break;
        case 'fav-current': toggleFav(current()); break;
        case 'open-now-playing': if (!e.target.closest('button')) openNowPlaying(); break;
        case 'close-now-playing': closeNowPlaying(); break;
        case 'go-queue': navFromOverlay('#queue'); break;
        case 'speed': openTempo(); break;
        case 'sleep-timer': sleepTimer(); break;
        case 'equalizer': openEq(); break;
        case 'go-source': goSource(); break;
        case 'eq-pin': toggleEqPin(); break;
        case 'eqd-collapse': setPref('eqDockOpen', !S.prefs.eqDockOpen); break;
        case 'np-add-playlist': if (current()) pickPlaylist([current().id]); break;
        case 'np-edit': if (current()) editTrack(current()); break;
        case 'np-notes': if (current()) openNotes(current()); break;
        case 'np-note-toggle': npShowNote = !npShowNote; renderNote(); break;
        case 'dock-note-edit': { const nt = T(+$('#dock-note').dataset.track); if (nt) { if ($('#dock-note').dataset.tab === 'lyr') openLyrics(nt); else openNotes(nt); } break; }
        case 'dock-pin':
          if (S.prefs.an.pin) { setPref('an.pin', false); P.toast('Vizualizácia je odopnutá'); }
          else { S.prefs.an.list = true; setPref('an.pin', true); P.toast('Vizualizácia je pripnutá – uvidíte ju vždy, aj pri posúvaní a na iných stránkach'); }
          render(); break;
        case 'offline-list': offlineToggleList(currentList); break;
        case 'offline-favs': OFF.save(S.tracks.filter(t => t.fav)); break;
        case 'offline-all': if (window.confirm('Uložiť do zariadenia celú knižnicu (' + S.tracks.length + ' skladieb)? Môže to zabrať veľa miesta.')) OFF.save(S.tracks); break;
        case 'offline-clear': if (window.confirm('Odstrániť všetky skladby uložené offline z tohto zariadenia?')) { await OFF.clearAll(); P.toast('Offline skladby odstránené'); } break;
        case 'offline-sync': await OFF.flush(); updateNetBadge(); break;
        case 'dock-note-collapse':
          dockNoteCollapsed = !dockNoteCollapsed;
          try { localStorage.setItem('player.dockNote', dockNoteCollapsed ? '0' : '1'); } catch (err) { /* ignore */ }
          renderNote(); break;
        case 'dock-hide': setPref('an.list', false); render(); P.toast('Vizualizácia je skrytá. Znova ju zapnete v Nastaveniach alebo vo Vizualizácii.'); break;
        case 'dock-size': setPref('an.listSize', { s: 'm', m: 'l', l: 's' }[S.prefs.an.listSize] || 'm'); break;
        case 'go-visualizer': navFromOverlay('#visualizer'); break;
        case 'np-download': if (current()) downloadFile(`${BASE}stream.php?id=${current().id}&download=1`); break;
        case 'play-all': playList(visibleTrackIds(), 0, viewTitle); break;
        case 'shuffle-all': {
          const ids = visibleTrackIds(); if (!ids.length) break;
          if (!S.shuffle) { S.shuffle = true; updateButtons(); }
          playList(ids, Math.floor(Math.random() * ids.length), viewTitle); break;
        }
        case 'add-all-playlist': pickPlaylist(visibleTrackIds()); break;
        case 'bulk-edit': bulkEdit(currentList.slice()); break;
        case 'zip-library': downloadZip({ scope: 'library' }); break;
        case 'zip-tree': zipTree(a.dataset.key); break;
        case 'zip-list': if (['playlist', 'smart', 'folder'].includes(route.name)) { zipTree(route.name[0] + ':' + route.arg); break; }
          downloadZip(route.name === 'library' && !$('#search').value.trim() ? { scope: 'library' } : { scope: 'ids', ids: visibleTrackIds().join(','), name: viewTitle }); break;
        case 'album-cover': bulkEdit(currentList.slice(), { search: true }); break;
        case 'new-playlist': newPlaylist(route.name === 'folder' ? route.arg : ''); break;
        case 'folder-new': newFolder(a.dataset.id || ''); break;
        case 'plf-new': { const pl = S.playlists.find(p => p.id === +a.dataset.id); if (pl) plNewFolder(pl, ''); break; }
        case 'folder-new-pl': newPlaylist(a.dataset.id || ''); break;
        case 'pl-move': moveItem(a.dataset.key); break;
        case 'pin-set': setPin(); break;
        case 'cmdk': CMDK.open(); break;
        case 'tour': runTour(true); break;
        case 'pin-clear': clearPin(); break;
        case 'off-check': offCheck(); break;
        case 'off-repair': offRepair(); break;
        case 'off-auto-pl': toggleAutoPl(+a.dataset.id); break;
        case 'sel-start': SEL.on ? selExit() : selStart(); break;
        case 'pl-rename': {
          const pl = S.playlists.find(p => p.id === +a.dataset.id);
          const name = await promptDlg('Premenovať playlist', pl.name);
          if (name) { await P.api('playlist_rename', { id: pl.id, name }); await reloadPlaylists(); render(); }
          break;
        }
        case 'pl-delete': {
          const pl = S.playlists.find(p => p.id === +a.dataset.id);
          if (await confirmDlg('Zmazať playlist?', `Playlist „${pl.name}“ sa zmaže. Skladby v knižnici zostanú.`, 'Zmazať')) {
            await P.api('playlist_delete', { id: pl.id }); await reloadPlaylists(); location.hash = '#playlists';
          }
          break;
        }
        case 'pl-queue': { const pl = S.playlists.find(p => p.id === +a.dataset.id); addToQueue(pl.tracks); break; }
        case 'new-smart': smartEditor(null); break;
        case 'smart-edit': smartEditor(smartLists().find(x => x.id === a.dataset.id)); break;
        case 'smart-reshuffle': { const sp = smartLists().find(x => x.id === a.dataset.id); if (sp) { sp.seed = Math.random().toString(36).slice(2, 8); setPref('smart', smartLists().slice()); render(); } break; }
        case 'smart-freeze': {
          const sp = smartLists().find(x => x.id === a.dataset.id); if (!sp) break;
          const name = await promptDlg('Uložiť ako bežný playlist', sp.name + ' ' + new Date().toLocaleDateString('sk-SK'), 'Uložiť');
          if (name) { await P.api('playlist_create', { name, track_ids: smartTracks(sp).map(t => t.id) }); await reloadPlaylists(); P.toast('Playlist uložený', 'success'); }
          break;
        }
        case 'smart-delete': {
          const sp = smartLists().find(x => x.id === a.dataset.id); if (!sp) break;
          if (await confirmDlg('Zmazať inteligentný playlist?', `„${sp.name}“ sa zmaže. Skladby zostanú v knižnici.`, 'Zmazať')) {
            setPref('smart', smartLists().filter(x => x.id !== sp.id)); renderSidePlaylists(); location.hash = '#playlists';
          }
          break;
        }
        case 'pl-share': { const pl = S.playlists.find(p => p.id === +a.dataset.id); shareDialog('playlist', pl.id, pl.name); break; }
        case 'queue-clear': clearQueue(); break;
        case 'queue-save': {
          const name = await promptDlg('Uložiť frontu ako playlist', 'Fronta ' + new Date().toLocaleDateString('sk-SK'), 'Uložiť');
          if (name) { await P.api('playlist_create', { name, track_ids: S.queue }); await reloadPlaylists(); P.toast('Playlist uložený', 'success'); }
          break;
        }
        case 'clear-history':
          if (await confirmDlg('Vymazať históriu?', 'Zoznam nedávno hraných skladieb sa vymaže.', 'Vymazať')) {
            await P.api('history_clear', {}); P.toast('História vymazaná'); render();
          }
          break;
        case 'toggle-theme': P.toggleTheme(); break;
        case 'install': P.installPwa(); break;
      }
    } catch (err) { P.toast(err.message, 'danger'); }
  });

  // potiahnutie nadol zavrie celoobrazovkový prehrávač (mobil)
  (() => {
    const np = $('#now-playing'); let y0 = null;
    np.addEventListener('touchstart', (e) => { if (!e.target.closest('input')) y0 = e.touches[0].clientY; }, { passive: true });
    np.addEventListener('touchend', (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 120) closeNowPlaying(); y0 = null; }, { passive: true });
  })();

  // ------------------------------------------------------------------ klávesové skratky (dajú sa zmeniť v Nastaveniach)
  const seekBy = (d) => guard('seek', () => { audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + d)); });
  const KEY_ACTIONS = [
    ['play', 'Prehrať / pauza', ['Space', 'K'], () => toggle()],
    ['next', 'Ďalšia skladba', ['N', 'Shift+ArrowRight'], () => next()],
    ['prev', 'Predchádzajúca skladba', ['P', 'Shift+ArrowLeft'], () => prev()],
    ['fwd', 'Pretočiť o 10 s dopredu', ['ArrowRight'], () => seekBy(10)],
    ['back', 'Pretočiť o 10 s dozadu', ['ArrowLeft'], () => seekBy(-10)],
    ['volUp', 'Zosilniť', ['ArrowUp'], () => { audio.muted = false; audio.volume = Math.min(1, audio.volume + 0.05); saveState(); }],
    ['volDown', 'Stíšiť', ['ArrowDown'], () => { audio.volume = Math.max(0, audio.volume - 0.05); saveState(); }],
    ['mute', 'Stlmiť / zrušiť stlmenie', ['M'], () => { audio.muted = !audio.muted; }],
    ['shuffle', 'Náhodné poradie', ['S'], () => setShuffle(!S.shuffle)],
    ['repeat', 'Opakovanie', ['R'], () => cycleRepeat()],
    ['fav', 'Pridať / odobrať z obľúbených', ['F'], () => toggleFav(current())],
    ['search', 'Hľadať', ['/'], () => $('#search').focus()],
    ['eq', 'Ekvalizér', ['E'], () => openEq()],
    ['eqPin', 'Pripnúť / odopnúť ekvalizér', ['Shift+E'], () => toggleEqPin()],
    ['np', 'Prehrávač na celú obrazovku', ['O'], () => { if (document.body.classList.contains('np-open') || $('#now-playing').classList.contains('open')) closeNowPlaying(); else openNowPlaying(); }],
    ['queue', 'Fronta', ['Q'], () => { location.hash = '#queue'; }],
    ['vis', 'Vizualizácia', ['V'], () => { location.hash = '#visualizer'; }],
    ['notes', 'Poznámky hranej skladby', ['Shift+N'], () => { const t = current(); if (t && t.id > 0) openNotes(t); }],
    ['sleep', 'Časovač vypnutia', ['T'], () => sleepTimer()],
    ['lock', 'Zamknúť / odomknúť prehrávač', ['L'], () => { if (PROT().on) unlockPlayer(); else { S.prefs.protect = Object.assign({}, PROT(), { on: true }); savePrefs(); applyPrefs(); P.toast('🔒 Zamknuté'); } }],
    ['theme', 'Prepnúť tému', ['Shift+T'], () => P.toggleTheme()],
    ['cmdk', 'Rýchle príkazy', ['Ctrl+K'], () => { if (CMDK.isOpen()) CMDK.close(); else CMDK.open(); }],
    ['settings', 'Nastavenia', [','], () => { location.hash = '#settings'; }],
    ['fade', 'Plynulo stíšiť a zastaviť', ['Shift+Space'], () => fadeStop()],
    ['ab', 'A–B slučka (bod A, bod B, zrušiť)', ['A'], () => abStep()],
    ['tempo', 'Tempo a výška tónu', ['Shift+R'], () => openTempo()],
    ['pitchUp', 'Transpozícia o poltón vyššie', ['Shift+ArrowUp'], () => { setPitch(TP.semis + 1); P.toast('Výška: ' + (semisLbl(TP.semis + 1) || '0'), 'secondary', 1200); }],
    ['pitchDown', 'Transpozícia o poltón nižšie', ['Shift+ArrowDown'], () => { setPitch(TP.semis - 1); P.toast('Výška: ' + (semisLbl(TP.semis - 1) || '0'), 'secondary', 1200); }],
    ['stage', 'Režim vystúpenia', ['Shift+V'], () => stageOpen()],
    ['mini', 'Mini prehrávač v okne', ['Shift+M'], () => miniOpen()],
    ['help', 'Návod', ['?', 'F1'], () => { location.hash = '#help'; }],
  ];
  const KEY_DEF = Object.fromEntries(KEY_ACTIONS.map(a => [a[0], a]));
  /** Kombinácia z udalosti, napr. „Ctrl+Shift+K“. Pri interpunkcii sa Shift/AltGr ignoruje (bez nich sa znak nedá napísať). */
  function comboOf(e) {
    let k = e.key;
    if (!k || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified', 'Process'].includes(k)) return '';
    if (k === ' ' || k === 'Spacebar') k = 'Space';
    const alnum = k.length === 1 && /[\p{L}\p{N}]/u.test(k);
    if (k.length === 1) k = k.toUpperCase();
    const ctrl = e.ctrlKey || e.metaKey, alt = e.altKey;
    const altGr = ctrl && alt && k.length === 1 && !alnum;
    const m = [];
    if (ctrl && !altGr) m.push('Ctrl');
    if (alt && !altGr) m.push('Alt');
    if (e.shiftKey && (alnum || k.length > 1)) m.push('Shift');
    return m.concat(k).join('+');
  }
  const KEY_NAMES = { Space: 'Medzerník', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Enter: 'Enter', Backspace: '⌫', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn' };
  const keyLabel = (c) => c.split('+').map(x => `<kbd>${esc(KEY_NAMES[x] || x)}</kbd>`).join('<span class="kplus">+</span>');
  const keysFor = (id) => { const o = S.prefs.keys && S.prefs.keys[id]; return Array.isArray(o) ? o : KEY_DEF[id][2]; };
  function keyIndex() { const m = new Map(); KEY_ACTIONS.forEach(a => keysFor(a[0]).forEach(c => { if (!m.has(c)) m.set(c, a[0]); })); return m; }
  function setKeys(id, list) {
    const all = Object.assign({}, S.prefs.keys || {});
    const def = KEY_DEF[id][2];
    if (list.length === def.length && list.every((c, i) => c === def[i])) delete all[id]; else all[id] = list.slice(0, 6);
    setPref('keys', all);
  }
  let keyCapture = null;
  document.addEventListener('keydown', (e) => {
    if (keyCapture) return;
    if (window.PlayerCombo && window.PlayerCombo.isOpen()) return;
    const typing = e.target.matches && e.target.matches('input, textarea, select, [contenteditable], [contenteditable] *, .cbx');
    if (e.key === 'Escape' && !typing && !document.querySelector('.modal.show')) { closeNowPlaying(); closeCtx(); return; }
    if (e.key === 'Escape' && e.target.id === 'search') { e.target.value = ''; e.target.blur(); render(); return; }
    const c = comboOf(e); if (!c) return;
    const id = keyIndex().get(c); if (!id) return;
    const mod = /^(Ctrl|Alt)\+/.test(c);
    if (typing && !mod) return;
    if (document.querySelector('.modal.show') && !(id === 'cmdk' && !document.querySelector('.modal.show:not(#modal-cmdk)'))) return;
    if (id === 'settings' && document.documentElement.classList.contains('kiosk')) return;
    e.preventDefault();
    try { KEY_DEF[id][3](); } catch (err) { console.warn(err); }
  });
  /** Editor skratiek v Nastaveniach. */
  function renderKeysEditor(box) {
    if (!box) return;
    const idx = keyIndex();
    box.innerHTML = `<div class="keys-list">${KEY_ACTIONS.map(([id, label]) => {
      const list = keysFor(id), custom = !!(S.prefs.keys && Array.isArray(S.prefs.keys[id]));
      return `<div class="key-row${custom ? ' custom' : ''}" data-key-id="${id}"><div class="key-label">${esc(label)}${custom ? ' <span class="badge text-bg-secondary">upravené</span>' : ''}</div>
        <div class="key-combos">${list.length ? list.map(c => `<span class="key-chip${idx.get(c) !== id ? ' dup' : ''}">${keyLabel(c)}<button type="button" class="key-x" data-key-del="${esc(c)}" title="Odstrániť skratku" aria-label="Odstrániť skratku">×</button></span>`).join('') : '<span class="text-body-secondary small">bez skratky</span>'}
          <button type="button" class="btn btn-sm btn-outline-primary btn-pill key-add" data-key-add><i class="bi bi-plus-lg"></i> Pridať</button>
          ${custom ? '<button type="button" class="btn btn-sm btn-link key-reset" data-key-reset title="Vrátiť predvolené">Predvolené</button>' : ''}</div></div>`;
    }).join('')}</div>`;
    box.onclick = async (e) => {
      const row = e.target.closest('[data-key-id]'); if (!row) return;
      const id = row.dataset.keyId;
      const del = e.target.closest('[data-key-del]');
      if (del) { setKeys(id, keysFor(id).filter(c => c !== del.dataset.keyDel)); renderKeysEditor(box); return; }
      if (e.target.closest('[data-key-reset]')) { const all = Object.assign({}, S.prefs.keys || {}); delete all[id]; setPref('keys', all); renderKeysEditor(box); return; }
      const add = e.target.closest('[data-key-add]'); if (!add) return;
      if (keyCapture) keyCapture.cancel();
      add.classList.add('capturing'); add.innerHTML = '<i class="bi bi-keyboard"></i> Stlačte klávesy… (Esc zruší)';
      const combo = await new Promise(res => {
        const onKey = (ev) => {
          ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation();
          if (ev.key === 'Escape' && !ev.ctrlKey && !ev.altKey && !ev.shiftKey) { done(''); return; }
          const c = comboOf(ev); if (c) done(c);
        };
        const done = (c) => { window.removeEventListener('keydown', onKey, true); document.removeEventListener('mousedown', outside, true); keyCapture = null; res(c); };
        const outside = (ev) => { if (!add.contains(ev.target)) done(''); };
        window.addEventListener('keydown', onKey, true);
        setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
        keyCapture = { cancel: () => done('') };
      });
      if (!combo) { renderKeysEditor(box); return; }
      if (['Ctrl+W', 'Ctrl+T', 'Ctrl+N', 'Ctrl+Q', 'Ctrl+Tab', 'Alt+F4', 'Ctrl+R', 'F5', 'Ctrl+L', 'Tab'].includes(combo)) { P.toast(`Skratku ${combo} si necháva prehliadač – vyberte inú.`, 'warning'); renderKeysEditor(box); return; }
      const other = keyIndex().get(combo);
      if (other === id) { renderKeysEditor(box); return; }
      if (other) {
        if (!await confirmDlg('Skratka sa už používa', `„${combo}“ teraz patrí akcii „${KEY_DEF[other][1]}“. Presunúť ju na „${KEY_DEF[id][1]}“?`, 'Presunúť')) { renderKeysEditor(box); return; }
        setKeys(other, keysFor(other).filter(c => c !== combo));
      }
      setKeys(id, keysFor(id).concat(combo));
      P.toast(`${KEY_DEF[id][1]}: ${combo}`, 'success');
      renderKeysEditor(box);
    };
  }

  // ================================================================== plynulé stíšenie a zastavenie
  var FADE = { on: false, timer: null, iv: null, vol: 1 };
  function fadeCancel() {
    if (!FADE || !FADE.on) return;
    clearTimeout(FADE.timer); clearInterval(FADE.iv); FADE.on = false;
    if (Engine && Engine.mst) Engine.ramp(Engine.mst, 1, 0.05); else audio.volume = FADE.vol;
    document.body.classList.remove('fading');
  }
  function fadeStop(sec) {
    if (audio.paused) return;
    if (FADE.on) { fadeCancel(); audio.pause(); return; } // druhé stlačenie = zastaviť hneď
    guard('stop', () => {
      sec = +sec || +S.prefs.fadeSec || 4;
      FADE.on = true; document.body.classList.add('fading');
      const done = () => {
        if (!FADE.on) return;
        FADE.on = false; document.body.classList.remove('fading');
        audio.pause();
        if (Engine && Engine.mst) Engine.ramp(Engine.mst, 1, 0); else audio.volume = FADE.vol;
        updateStatus(); stageRender();
      };
      if (Engine && Engine.supported() && !CAST.on && Engine.ensure()) {
        ensureEq();
        Engine.ramp(Engine.mst, 0, sec, 1);
        FADE.timer = setTimeout(done, sec * 1000 + 80);
      } else {
        FADE.vol = audio.volume; const t0 = performance.now();
        FADE.iv = setInterval(() => {
          const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
          audio.volume = FADE.vol * (1 - k);
          if (k >= 1) { clearInterval(FADE.iv); done(); }
        }, 50);
      }
      P.toast(`Stišujem – zastaví sa o ${sec} s (znova = hneď)`, 'secondary', 2200);
    });
  }
  // používateľ pauzol alebo spustil počas stišovania → stíšenie sa zruší a hlasitosť vráti
  audio.addEventListener('pause', () => { if (FADE.on) fadeCancel(); });
  audio.addEventListener('emptied', () => { if (FADE.on) fadeCancel(); });

  // ================================================================== A–B slučka
  var AB = { a: null, b: null, id: 0, iv: null };
  function abClear(quiet) {
    AB.a = AB.b = null; clearInterval(AB.iv); AB.iv = null; abUi();
    if (!quiet) P.toast('A–B slučka zrušená');
  }
  function abStep() {
    const t = current();
    if (!t) { P.toast('A–B slučka funguje pri skladbách (nie pri rádiu).', 'warning'); return; }
    if (AB.id !== t.id) { AB.a = AB.b = null; }
    AB.id = t.id;
    const c = audio.currentTime || 0;
    if (AB.a === null) { AB.a = c; P.toast(`Bod A: ${fmtTime(c)} – v mieste konca úseku stlačte znova (bod B)`, 'secondary', 4000); }
    else if (AB.b === null) {
      if (c <= AB.a + 0.3) { P.toast('Bod B musí byť za bodom A.', 'warning'); return; }
      AB.b = c; audio.currentTime = AB.a;
      P.toast(`Opakujem úsek ${fmtTime(AB.a)} – ${fmtTime(AB.b)} (tretím stlačením zrušíte)`, 'success', 4000);
    } else { abClear(); return; }
    abWatch(); abUi();
  }
  function abSet(a, b) {
    const t = current(); if (!t) return;
    AB.id = t.id; AB.a = a; AB.b = b; abWatch(); abUi();
  }
  function abWatch() {
    clearInterval(AB.iv); AB.iv = null;
    if (AB.a === null) return;
    AB.iv = setInterval(() => {
      const t = current();
      if (!t || t.id !== AB.id) { abClear(true); return; }
      if (AB.b !== null && !audio.paused && audio.currentTime >= AB.b - 0.02) audio.currentTime = AB.a;
    }, 25);
  }
  function abUi() {
    const d = audio.duration;
    $$('.pb-ab').forEach(el => {
      const on = AB.a !== null && isFinite(d) && d > 0;
      el.hidden = !on;
      if (on) {
        const b = AB.b === null ? AB.a : AB.b;
        el.style.left = (AB.a / d * 100).toFixed(2) + '%';
        el.style.width = Math.max(0.5, (b - AB.a) / d * 100).toFixed(2) + '%';
        el.classList.toggle('half', AB.b === null);
      }
    });
    $$('[data-action="ab-loop"]').forEach(b => b.classList.toggle('active', AB.a !== null));
    updateStatus();
  }
  audio.addEventListener('loadedmetadata', () => abUi());

  // ================================================================== tempo a výška tónu
  var TP = { semis: 0, vinyl: false, g: null, own: 0 };
  const TP_KEY = 'player.tp.' + USER.id;
  try { const o = JSON.parse(localStorage.getItem(TP_KEY) || 'null'); if (o) { TP.semis = +o.s || 0; TP.vinyl = !!o.v; } } catch (e) { /* ignore */ }
  const saveTP = () => { try { localStorage.setItem(TP_KEY, JSON.stringify({ s: TP.semis, v: TP.vinyl })); } catch (e) { /* ignore */ } };
  const pct = (r) => Math.round(r * 100);
  const semisLbl = (s) => (s > 0 ? '+' : s < 0 ? '−' : '') + Math.abs(s);
  function tempoLabel() {
    if (!TP) return S.rate + '×';
    const parts = [];
    if (S.rate !== 1) parts.push(pct(S.rate) + ' %');
    if (TP.semis) parts.push(semisLbl(TP.semis));
    return parts.length ? parts.join(' · ') : '1×';
  }
  function applyRate() {
    audio.playbackRate = S.rate;
    try { audio.preservesPitch = !TP.vinyl; audio.webkitPreservesPitch = !TP.vinyl; audio.mozPreservesPitch = !TP.vinyl; } catch (e) { /* ignore */ }
    updateButtons(); saveState();
  }
  async function setPitch(semis, quiet) {
    semis = Math.max(-12, Math.min(12, Math.round((+semis || 0) * 2) / 2));
    TP.semis = semis;
    if (semis && (!Engine || !Engine.supported())) { TP.semis = 0; if (!quiet) P.toast('Prehliadač nepodporuje transpozíciu (Web Audio).', 'warning'); }
    else if (semis && CAST.on) { TP.semis = 0; if (!quiet) P.toast('Transpozícia nefunguje pri prehrávaní cez Chromecast / AirPlay.', 'warning'); }
    if (Engine && (Engine.built || TP.semis)) {
      if (Engine.ensure()) { ensureEq(); const ok = await Engine.pitch(TP.semis); if (!ok && TP.semis) { TP.semis = 0; if (!quiet) P.toast('Transpozícia nie je v tomto prehliadači dostupná.', 'warning'); } }
    }
    saveTP(); updateButtons();
  }
  // graf sa vytvára až pri prehrávaní – vtedy doplniť transpozíciu
  audio.addEventListener('play', () => { if (TP.semis && Engine && Engine.semis !== TP.semis) setPitch(TP.semis, true); });
  /** Tempo a výška uložené pre skladbu (napr. hudobník si transponuje pieseň do svojej tóniny). */
  function tpForTrack(t) {
    const m = S.prefs.tpTrack || {};
    const own = t && m[t.id];
    if (own) {
      if (!TP.own) TP.g = { r: S.rate, s: TP.semis };
      TP.own = t.id;
      S.rate = +own.r || 1; applyRate(); setPitch(+own.s || 0, true);
    } else if (TP.own) {
      TP.own = 0;
      const g = TP.g || { r: 1, s: 0 }; TP.g = null;
      S.rate = g.r; applyRate(); setPitch(g.s, true);
    }
  }
  function openTempo() {
    const t = current();
    const remembered = () => !!(t && S.prefs.tpTrack && S.prefs.tpTrack[t.id]);
    const body = `<div class="tempo-box">
      <label class="form-label d-flex justify-content-between mb-1"><span><i class="bi bi-speedometer2"></i> <b>Tempo</b> (rýchlosť) – výška tónu ostáva</span><b id="tp-r-out"></b></label>
      <div class="d-flex align-items-center gap-2"><button class="btn btn-sm btn-outline-secondary" data-tp="r-">−5 %</button><input type="range" class="form-range" id="tp-r" min="50" max="150" step="1"><button class="btn btn-sm btn-outline-secondary" data-tp="r+">+5 %</button></div>
      <div class="d-flex flex-wrap gap-1 mb-3">${[75, 85, 90, 100, 110, 125, 150].map(v => `<button class="btn btn-sm btn-pill btn-outline-secondary" data-tp-r="${v}">${v} %</button>`).join('')}</div>
      <label class="form-label d-flex justify-content-between mb-1"><span><i class="bi bi-music-note"></i> <b>Výška tónu</b> (transpozícia) – tempo ostáva</span><b id="tp-s-out"></b></label>
      <div class="d-flex align-items-center gap-2"><button class="btn btn-sm btn-outline-secondary" data-tp="s-">−½</button><input type="range" class="form-range" id="tp-s" min="-12" max="12" step="0.5"><button class="btn btn-sm btn-outline-secondary" data-tp="s+">+½</button></div>
      <div class="d-flex flex-wrap gap-1 mb-3">${[-5, -3, -2, -1, 0, 1, 2, 3, 5].map(v => `<button class="btn btn-sm btn-pill btn-outline-secondary" data-tp-s="${v}">${semisLbl(v) || '0'}</button>`).join('')}</div>
      <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="tp-vinyl"><label class="form-check-label" for="tp-vinyl">Výška sa mení spolu s tempom (ako gramofón)</label></div>
      <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="tp-own" ${t ? '' : 'disabled'}><label class="form-check-label" for="tp-own">Zapamätať pre túto skladbu${t ? ' – ' + esc(t.title) : ''}</label></div>
      <p class="small text-body-secondary mt-2 mb-2">Poltón = jedna klávesa na klavíri. +2 posunie pieseň o celý tón vyššie (napr. C dur → D dur). Transpozícia beží v prehliadači cez Web Audio; pri Chromecaste nefunguje.</p>
      <button class="btn btn-outline-secondary btn-sm" data-tp="reset"><i class="bi bi-arrow-counterclockwise"></i> Pôvodné tempo aj výška</button></div>`;
    const m = htmlModal('modal-tempo', '<i class="bi bi-speedometer2"></i> Tempo a výška tónu', body);
    const draw = () => {
      $('#tp-r', m).value = pct(S.rate); $('#tp-r-out', m).textContent = pct(S.rate) + ' %';
      $('#tp-s', m).value = TP.semis; $('#tp-s-out', m).textContent = TP.semis ? semisLbl(TP.semis) + ' ' + (Math.abs(TP.semis) === 1 ? 'poltón' : 'poltónu') : 'pôvodná';
      $('#tp-vinyl', m).checked = TP.vinyl; $('#tp-own', m).checked = remembered();
      $$('[data-tp-r]', m).forEach(b => b.classList.toggle('active', +b.dataset.tpR === pct(S.rate)));
      $$('[data-tp-s]', m).forEach(b => b.classList.toggle('active', +b.dataset.tpS === TP.semis));
    };
    const remember = () => {
      if (!t || !remembered()) return;
      const all = Object.assign({}, S.prefs.tpTrack); all[t.id] = { r: S.rate, s: TP.semis }; setPref('tpTrack', all);
    };
    const setR = (v) => { S.rate = Math.max(0.5, Math.min(1.5, Math.round(v) / 100)); applyRate(); remember(); draw(); };
    const setS = async (v) => { await setPitch(v); remember(); draw(); };
    draw();
    $('#tp-r', m).oninput = (e) => setR(+e.target.value);
    $('#tp-s', m).oninput = (e) => setS(+e.target.value);
    $('#tp-vinyl', m).onchange = (e) => { TP.vinyl = e.target.checked; saveTP(); applyRate(); };
    $('#tp-own', m).onchange = (e) => {
      const all = Object.assign({}, S.prefs.tpTrack || {});
      if (e.target.checked) { all[t.id] = { r: S.rate, s: TP.semis }; TP.own = t.id; TP.g = TP.g || { r: 1, s: 0 }; P.toast('Pri tejto skladbe sa vždy nastaví toto tempo a výška'); }
      else { delete all[t.id]; TP.own = 0; TP.g = null; }
      setPref('tpTrack', all);
    };
    $('.modal-body', m).onclick = (e) => {
      const r = e.target.closest('[data-tp-r]'); if (r) { setR(+r.dataset.tpR); return; }
      const s = e.target.closest('[data-tp-s]'); if (s) { setS(+s.dataset.tpS); return; }
      const b = e.target.closest('[data-tp]'); if (!b) return;
      ({ 'r-': () => setR(pct(S.rate) - 5), 'r+': () => setR(pct(S.rate) + 5), 's-': () => setS(TP.semis - 0.5), 's+': () => setS(TP.semis + 0.5),
        reset: () => { S.rate = 1; applyRate(); setS(0); } })[b.dataset.tp]();
    };
  }

  // ================================================================== režim vystúpenia
  // ------------------------------------------------------------------ režim do auta: len to podstatné, veľké tlačidlá, gestá
  var CAR = { on: false, lock: null, x0: 0, y0: 0, t0: 0 };
  function carOpen() {
    let el = $('#car');
    if (!el) {
      el = document.createElement('div');
      el.id = 'car'; el.className = 'car'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Režim do auta');
      el.innerHTML = `<div class="car-top"><span class="car-clock" id="car-clock"></span><span class="car-src text-truncate" id="car-src"></span>
          <button class="car-x" data-car="theme" id="car-theme" title="Svetlý / tmavý režim" aria-label="Svetlý alebo tmavý režim"><i class="bi bi-sun"></i></button>
          <button class="car-x" data-car="full" id="car-full" title="Celá obrazovka" aria-label="Celá obrazovka"><i class="bi bi-fullscreen"></i></button>
          <button class="car-x" data-car="close" title="Zavrieť režim do auta" aria-label="Zavrieť"><i class="bi bi-x-lg"></i></button></div>
        <div class="car-main">
          <img class="car-cover" id="car-cover" alt="">
          <div class="car-info"><div class="car-title" id="car-title"></div><div class="car-artist" id="car-artist"></div>
            <div class="car-bar"><span id="car-bar"></span></div><div class="car-times"><span id="car-cur"></span><span id="car-left"></span></div></div>
        </div>
        <div class="car-btns">
          <button class="car-btn" data-car="prev" aria-label="Predchádzajúca"><i class="bi bi-skip-start-fill"></i></button>
          <button class="car-btn car-play" data-car="toggle" aria-label="Hrať / pauza"><i class="bi bi-play-fill"></i></button>
          <button class="car-btn" data-car="next" aria-label="Ďalšia"><i class="bi bi-skip-end-fill"></i></button>
        </div>
        <div class="car-btns car-btns2">
          <button class="car-btn car-sm" data-car="voldown" aria-label="Tichšie"><i class="bi bi-volume-down-fill"></i></button>
          <button class="car-btn car-sm" data-car="fav" id="car-fav" aria-label="Obľúbená"><i class="bi bi-heart"></i></button>
          <button class="car-btn car-sm" data-car="volup" aria-label="Hlasnejšie"><i class="bi bi-volume-up-fill"></i></button>
        </div>
        <div class="car-vol" id="car-vol"></div>
        <div class="car-hint">Potiahnite doľava / doprava = ďalšia / predošlá</div>`;
      document.body.appendChild(el);
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-car]'); if (b) carCmd(b.dataset.car); });
      el.addEventListener('touchstart', (e) => { const t = e.touches[0]; CAR.x0 = t.clientX; CAR.y0 = t.clientY; CAR.t0 = Date.now(); }, { passive: true });
      el.addEventListener('touchend', (e) => {
        if (e.target.closest('[data-car]')) return;
        const t = e.changedTouches[0], dx = t.clientX - CAR.x0, dy = t.clientY - CAR.y0;
        if (Date.now() - CAR.t0 < 700 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) carCmd(dx < 0 ? 'next' : 'prev');
      }, { passive: true });
    }
    if (CAR.on) return;
    CAR.on = true;
    if ($('#now-playing').classList.contains('open')) closeNowPlaying(true);
    el.classList.add('open'); document.body.classList.add('car-open');
    pushOverlay();
    carWake(); carRender();
  }
  function carClose(fromBack) {
    if (!CAR.on) return;
    CAR.on = false;
    const el = $('#car'); if (el) el.classList.remove('open');
    document.body.classList.remove('car-open');
    if (CAR.lock) { CAR.lock.release().catch(() => {}); CAR.lock = null; }
    if (fromBack !== true) popOverlay();
    if (route.name === 'car') location.hash = '#library';
  }
  async function carWake() {
    if (!CAR.on || !('wakeLock' in navigator) || CAR.lock || document.hidden) return;
    try { CAR.lock = await navigator.wakeLock.request('screen'); CAR.lock.addEventListener('release', () => { CAR.lock = null; }); } catch (e) { /* ignore */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && CAR.on) carWake(); });
  function carCmd(c) {
    switch (c) {
      case 'close': carClose(); return;
      case 'theme': {
        const next = carTheme() === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('player.car.theme', next); } catch (e) { /* ignore */ }
        carRender(); return;
      }
      case 'full':
        if (document.fullscreenElement) { if (document.exitFullscreen) document.exitFullscreen().catch(() => {}); }
        else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => P.toast('Celá obrazovka nie je v tomto prehliadači dostupná.', 'secondary'));
        return;
      case 'toggle': toggle(); break;
      case 'next': next(); break;
      case 'prev': prev(); break;
      case 'fav': if (S.radio) { P.toast('Rádio sa nedá pridať do obľúbených.', 'secondary'); return; } toggleFav(current()); setTimeout(carRender, 400); break;
      case 'volup': case 'voldown': {
        const v = Math.round(Math.max(0, Math.min(1, audio.volume + (c === 'volup' ? 0.1 : -0.1))) * 100) / 100;
        audio.volume = v; audio.muted = v === 0; [$('#volume'), $('#np-volume')].forEach(x => { if (x) x.value = v; }); saveState();
        const box = $('#car-vol'); box.textContent = 'Hlasitosť ' + Math.round(v * 100) + ' %'; box.classList.add('show');
        clearTimeout(CAR.volT); CAR.volT = setTimeout(() => box.classList.remove('show'), 1200);
        return;
      }
    }
    setTimeout(carRender, 60);
  }
  /** Téma režimu do auta: vlastná voľba (svetlá/tmavá), inak podľa témy aplikácie. */
  function carTheme() {
    let v = ''; try { v = localStorage.getItem('player.car.theme') || ''; } catch (e) { /* ignore */ }
    return v === 'light' || v === 'dark' ? v : (document.documentElement.getAttribute('data-bs-theme') === 'light' ? 'light' : 'dark');
  }
  function carFullUi() {
    const b = $('#car-full'); if (!b) return;
    b.hidden = !document.documentElement.requestFullscreen;
    const on = !!document.fullscreenElement;
    b.innerHTML = `<i class="bi ${on ? 'bi-fullscreen-exit' : 'bi-fullscreen'}"></i>`; b.title = on ? 'Ukončiť celú obrazovku' : 'Celá obrazovka'; b.classList.toggle('on', on);
  }
  document.addEventListener('fullscreenchange', carFullUi);
  function carRender() {
    if (!CAR.on) return;
    const el = $('#car'); if (!el) return;
    const ct = carTheme(); el.dataset.ct = ct;
    $('#car-theme', el).innerHTML = `<i class="bi ${ct === 'dark' ? 'bi-sun' : 'bi-moon-stars'}"></i>`;
    $('#car-theme', el).title = ct === 'dark' ? 'Prepnúť na svetlý režim' : 'Prepnúť na tmavý režim';
    carFullUi();
    const t = current();
    $('#car-title', el).textContent = $('#pb-title').textContent;
    $('#car-artist', el).textContent = $('#pb-artist').textContent;
    const src = $('#np-cover').getAttribute('src'); if ($('#car-cover', el).getAttribute('src') !== src) $('#car-cover', el).src = src;
    $('#car-src', el).textContent = S.radio ? (S.radio.pod ? 'Podcast' : 'Rádio · ' + S.radio.name) : S.context ? 'Hrá z: ' + S.context : '';
    const live = S.radio && !S.radio.pod;
    const d = audio.duration && isFinite(audio.duration) ? audio.duration : (t && t.duration) || 0, c = audio.currentTime || 0;
    $('#car-bar', el).style.width = (!live && d ? Math.min(100, c / d * 100) : 0) + '%';
    $('#car-cur', el).textContent = live ? 'NAŽIVO' : fmtTime(c);
    $('#car-left', el).textContent = live || !d ? '' : '−' + fmtTime(Math.max(0, d - c));
    $('[data-car="toggle"]', el).innerHTML = `<i class="bi ${audio.paused ? 'bi-play-fill' : 'bi-pause-fill'}"></i>`;
    const fav = !!(t && !S.radio && t.fav);
    $('#car-fav', el).innerHTML = `<i class="bi ${fav ? 'bi-heart-fill' : 'bi-heart'}"></i>`; $('#car-fav', el).classList.toggle('on', fav);
    $('#car-fav', el).disabled = !!S.radio;
    el.dataset.st = audio.paused ? 'pause' : 'play';
    $('#car-clock', el).textContent = new Date().toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' });
  }
  ['timeupdate', 'play', 'pause', 'loadedmetadata', 'emptied', 'volumechange'].forEach(ev => audio.addEventListener(ev, () => { if (CAR.on) carRender(); }));
  setInterval(() => { if (CAR.on) carRender(); }, 5000);
  window.addEventListener('keydown', (e) => {
    if (!CAR.on || e.target.matches('input, textarea, select') || document.querySelector('.modal.show')) return;
    const map = { ' ': 'toggle', ArrowRight: 'next', ArrowLeft: 'prev', ArrowUp: 'volup', ArrowDown: 'voldown', Escape: 'close' };
    if (map[e.key]) { e.preventDefault(); e.stopImmediatePropagation(); carCmd(map[e.key]); }
  }, true);
  var STAGE = { on: false, stopEach: true, lock: null, raf: 0 };
  function stageOpen() {
    if (!current() && S.queue.length) playIndex(Math.max(0, S.qi), false);
    if (!current()) { P.toast('Najprv si pripravte program – pridajte skladby do fronty alebo spustite playlist.', 'warning', 6000); location.hash = '#queue'; return; }
    let el = $('#stage');
    if (!el) {
      el = document.createElement('div');
      el.id = 'stage'; el.className = 'stage'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Režim vystúpenia');
      el.innerHTML = `<div class="stage-top"><span class="stage-badge"><i class="bi bi-easel3"></i> Režim vystúpenia</span><span class="stage-clock" id="stg-clock"></span>
          <label class="stage-opt"><input type="checkbox" class="form-check-input" id="stg-each"> Zastaviť po každej skladbe</label>
          <button class="btn btn-icon" data-stg="close" title="Zavrieť (Esc)" aria-label="Zavrieť"><i class="bi bi-x-lg"></i></button></div>
        <div class="stage-main">
          <div class="stage-state" id="stg-state"></div>
          <div class="stage-title" id="stg-title"></div><div class="stage-artist" id="stg-artist"></div>
          <div class="stage-time" id="stg-left"></div>
          <div class="stage-bar"><span id="stg-bar"></span></div>
          <div class="stage-btns">
            <button class="stage-btn" data-stg="prev" title="Pripraviť predošlú (←)"><i class="bi bi-skip-start-fill"></i></button>
            <button class="stage-btn" data-stg="stop" title="Zastaviť a vrátiť na začiatok"><i class="bi bi-stop-fill"></i></button>
            <button class="stage-btn stage-play" data-stg="toggle" title="Hrať / pauza (medzerník)"><i class="bi bi-play-fill"></i></button>
            <button class="stage-btn" data-stg="fade" title="Plynulo stíšiť a zastaviť (F)"><i class="bi bi-volume-down"></i></button>
            <button class="stage-btn stage-nextbtn" data-stg="next" title="Spustiť ďalšiu (Enter / →)"><i class="bi bi-skip-end-fill"></i><span>Ďalšia</span></button>
          </div>
        </div>
        <div class="stage-side"><div class="stage-next-lbl">Ďalšia v programe</div><div class="stage-next" id="stg-next"></div>
          <ol class="stage-list" id="stg-list"></ol></div>`;
      document.body.appendChild(el);
      el.addEventListener('click', (e) => {
        const li = e.target.closest('[data-stg-i]');
        if (li) { playIndex(+li.dataset.stgI, false); stageRender(); return; }
        const b = e.target.closest('[data-stg]'); if (!b) return;
        stageCmd(b.dataset.stg);
      });
      $('#stg-each', el).onchange = (e) => { STAGE.stopEach = e.target.checked; try { localStorage.setItem('player.stage.each', e.target.checked ? '1' : '0'); } catch (er) { /* ignore */ } };
    }
    try { STAGE.stopEach = localStorage.getItem('player.stage.each') !== '0'; } catch (e) { /* ignore */ }
    $('#stg-each', el).checked = STAGE.stopEach;
    STAGE.on = true;
    closeNowPlaying(true);
    el.classList.add('open'); document.body.classList.add('stage-open');
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    stageWake();
    stageRender();
  }
  function stageClose() {
    STAGE.on = false;
    const el = $('#stage'); if (el) el.classList.remove('open');
    document.body.classList.remove('stage-open');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    if (STAGE.lock) { STAGE.lock.release().catch(() => {}); STAGE.lock = null; }
    if (route.name === 'stage') render();
  }
  async function stageWake() {
    if (!STAGE.on || !('wakeLock' in navigator) || STAGE.lock) return;
    try { STAGE.lock = await navigator.wakeLock.request('screen'); STAGE.lock.addEventListener('release', () => { STAGE.lock = null; }); } catch (e) { /* ignore */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && STAGE.on) stageWake(); });
  function stageCmd(c) {
    switch (c) {
      case 'close': stageClose(); break;
      case 'toggle': if (FADE.on) fadeCancel(); toggle(); break;
      case 'stop': fadeCancel(); audio.pause(); audio.currentTime = trimStart(current()); stageRender(); break;
      case 'fade': fadeStop(); break;
      case 'next':
        // pripravená skladba (zastavená na začiatku) sa spustí; inak sa prejde na ďalšiu
        if (current() && audio.paused && audio.currentTime <= trimStart(current()) + 0.3) { ensureEq(); audio.play().catch(() => {}); }
        else if (S.qi + 1 < S.queue.length) { fadeCancel(); playIndex(S.qi + 1, true); }
        else P.toast('Koniec programu – ďalšia skladba vo fronte nie je.', 'warning');
        break;
      case 'prev': if (S.qi > 0) { fadeCancel(); playIndex(S.qi - 1, false); } break;
    }
    stageRender();
  }
  /** Po dohraní skladby: zastaviť a pripraviť ďalšiu (spustí sa tlačidlom). */
  function stageAuto() {
    S.afterThis = '';
    if (S.qi + 1 < S.queue.length) { playIndex(S.qi + 1, false); P.toast('Pripravená ďalšia: ' + (current() ? current().title : ''), 'secondary', 4000); }
    else { audio.pause(); audio.currentTime = 0; P.toast('Koniec programu 👏'); }
    stageRender();
  }
  function stageRender() {
    if (!STAGE || !STAGE.on) return;
    const el = $('#stage'); if (!el) return;
    const t = current();
    const d = audio.duration && isFinite(audio.duration) ? audio.duration : (t && t.duration) || 0, c = audio.currentTime || 0;
    const end = (trimOf(t) && trimOf(t).e) || d;
    const left = Math.max(0, (end - c) / (audio.playbackRate || 1));
    $('#stg-title', el).textContent = t ? t.title : 'Program je prázdny';
    $('#stg-artist', el).textContent = t ? (t.artist || '') : '';
    $('#stg-left', el).textContent = t ? '−' + fmtTime(left) : '';
    $('#stg-bar', el).style.width = (end ? Math.min(100, c / end * 100) : 0) + '%';
    const st = !t ? 'Prázdne' : FADE.on ? 'Stišuje sa…' : !audio.paused ? 'Hrá' : c < 0.3 ? 'Pripravené – spustite ▶' : 'Pauza';
    $('#stg-state', el).textContent = st;
    el.dataset.st = !t ? 'stop' : FADE.on ? 'fade' : !audio.paused ? 'play' : c < 0.3 ? 'ready' : 'pause';
    el.classList.toggle('stage-warn', !audio.paused && left < 10 && left > 0);
    $('[data-stg="toggle"]', el).innerHTML = `<i class="bi ${audio.paused ? 'bi-play-fill' : 'bi-pause-fill'}"></i>`;
    const ready = el.dataset.st === 'ready';
    $('[data-stg="next"]', el).innerHTML = ready ? '<i class="bi bi-play-fill"></i><span>Spustiť</span>' : '<i class="bi bi-skip-end-fill"></i><span>Ďalšia</span>';
    $('[data-stg="next"]', el).title = ready ? 'Spustiť pripravenú skladbu (Enter)' : 'Spustiť ďalšiu (Enter / →)';
    const nx = T(S.queue[S.qi + 1]);
    $('#stg-next', el).innerHTML = nx ? `<b>${esc(nx.title)}</b> <span>${esc(nx.artist || '')}</span> <small>${fmtTime(nx.duration)}</small>` : '<span class="text-body-secondary">Koniec programu</span>';
    const list = S.queue.slice(S.qi + 1, S.qi + 13).map((id, k) => { const x = T(id); return x ? `<li data-stg-i="${S.qi + 1 + k}" title="Pripraviť túto skladbu"><span>${esc(x.title)}</span><small>${fmtTime(x.duration)}</small></li>` : ''; }).join('');
    $('#stg-list', el).innerHTML = list;
    const now = new Date(); $('#stg-clock', el).textContent = now.toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' });
  }
  ['timeupdate', 'play', 'pause', 'loadedmetadata', 'seeked'].forEach(ev => audio.addEventListener(ev, () => { if (STAGE.on) stageRender(); }));
  window.addEventListener('keydown', (e) => {
    if (!STAGE || !STAGE.on || e.target.matches('input, textarea, select') || document.querySelector('.modal.show')) return;
    const k = e.key;
    const map = { ' ': 'toggle', Enter: 'next', ArrowRight: 'next', n: 'next', N: 'next', ArrowLeft: 'prev', f: 'fade', F: 'fade', s: 'stop', S: 'stop', Escape: 'close' };
    if (!map[k]) return;
    e.preventDefault(); e.stopPropagation();
    stageCmd(map[k]);
  }, true);
  document.addEventListener('fullscreenchange', () => { if (STAGE.on && !document.fullscreenElement) stageRender(); });

  // ================================================================== rádio: čo práve hrá (ICY StreamTitle)
  var RNOW = { hist: [], timer: null };
  async function radioNowPoll() {
    clearTimeout(RNOW.timer);
    const r = S.radio;
    if (!r || r.pod || audio.paused || document.hidden) { RNOW.timer = setTimeout(radioNowPoll, 15000); return; }
    try {
      const x = await P.api('radio_now', undefined, { query: { id: r.id }, noQueue: true });
      if (S.radio === r && (x.title || '') !== (r.now || '')) {
        r.now = x.title || '';
        if (r.now && (!RNOW.hist.length || RNOW.hist[0].t !== r.now || RNOW.hist[0].r !== r.name)) { RNOW.hist.unshift({ t: r.now, r: r.name, at: Date.now() }); RNOW.hist = RNOW.hist.slice(0, 30); }
        updateNowPlaying();
        if (route.name === 'radio') drawRadioNow();
      }
    } catch (e) { /* ignore */ }
    RNOW.timer = setTimeout(radioNowPoll, 10000);
  }
  function drawRadioNow() {
    const box = $('#radio-now'); if (!box) return;
    box.innerHTML = RNOW.hist.length ? `<h2 class="section-title mt-4">Naposledy hrali</h2><div class="list-group list-group-flush small">${RNOW.hist.map(h => `<div class="list-group-item d-flex gap-2"><span class="text-body-secondary">${new Date(h.at).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' })}</span><b class="flex-grow-1">${esc(h.t)}</b><span class="text-body-secondary text-truncate">${esc(h.r)}</span></div>`).join('')}</div>` : '';
    $$('.radio-card').forEach(c => { const n = $('.radio-now', c); if (n) n.remove(); });
    if (S.radio && !S.radio.pod && S.radio.now) { const c = $(`.radio-card[data-radio="${S.radio.id}"] .radio-meta`); if (c) c.insertAdjacentHTML('beforeend', `<div class="radio-now small text-truncate"><i class="bi bi-music-note"></i> ${esc(S.radio.now)}</div>`); }
  }
  audio.addEventListener('playing', () => { if (S.radio && !S.radio.pod) { clearTimeout(RNOW.timer); RNOW.timer = setTimeout(radioNowPoll, 2500); } });

  // ================================================================== texty piesní z internetu
  async function lyricsFind(t, q) {
    const box = $('#lyr-found'); if (!box || !t) return;
    box.hidden = false;
    box.innerHTML = `<form class="row g-2 align-items-end mb-2" id="lyr-q"><div class="col-5"><label class="small w-100">Interpret<input class="form-control form-control-sm" name="artist" value="${esc(q ? q.artist : t.artist || '')}"></label></div>
      <div class="col-5"><label class="small w-100">Názov<input class="form-control form-control-sm" name="title" value="${esc(q ? q.title : t.title || '')}"></label></div>
      <div class="col-2"><button class="btn btn-sm btn-outline-primary w-100" aria-label="Hľadať"><i class="bi bi-search"></i></button></div></form>
      <div id="lyr-res"><div class="small text-body-secondary"><span class="spinner-border spinner-border-sm"></span> Hľadám v databáze LRCLIB…</div></div>`;
    $('#lyr-q', box).onsubmit = (e) => { e.preventDefault(); lyricsFind(t, { artist: e.target.artist.value.trim(), title: e.target.title.value.trim() }); };
    if (!isOn()) { $('#lyr-res', box).innerHTML = '<div class="small text-warning">Bez internetu sa texty hľadať nedajú.</div>'; return; }
    let res;
    try { res = (await P.api('lyrics_find', undefined, { query: Object.assign({ id: t.id }, q || {}), noQueue: true })).results || []; }
    catch (e) { $('#lyr-res', box).innerHTML = `<div class="small text-danger">${esc(e.message)}</div>`; return; }
    LYRF.list = res;
    $('#lyr-res', box).innerHTML = res.length ? `<div class="list-group">${res.map((r, i) => `<div class="list-group-item"><div class="d-flex gap-2 align-items-center flex-wrap">
        <div class="flex-grow-1 overflow-hidden"><b>${esc(r.title)}</b> <span class="text-body-secondary">${esc(r.artist)}${r.album ? ' · ' + esc(r.album) : ''}${r.duration ? ' · ' + fmtTime(r.duration) : ''}</span>
        ${r.synced ? ' <span class="badge text-bg-success">synchronizovaný</span>' : ''}${t.duration && r.duration && Math.abs(r.duration - t.duration) > 4 ? ' <span class="badge text-bg-warning" title="Iná dĺžka – časy nemusia sedieť">iná dĺžka</span>' : ''}
        <div class="small text-body-secondary text-truncate">${esc((r.plain || '').split('\n').slice(0, 2).join(' / '))}</div></div>
        ${r.synced ? `<button class="btn btn-sm btn-primary" data-lyrf="${i}" data-kind="synced">Použiť s časmi</button>` : ''}
        <button class="btn btn-sm btn-outline-primary" data-lyrf="${i}" data-kind="plain">Len text</button></div></div>`).join('')}</div>
        <div class="small text-body-secondary mt-1">Zdroj: LRCLIB (otvorená databáza textov). Po výbere text skontrolujte a kliknite Uložiť.</div>`
      : '<div class="small text-body-secondary">Nič sa nenašlo. Skúste upraviť interpreta alebo názov.</div>';
  }
  var LYRF = { list: [] };
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-lyr="find"]')) { lyricsFind(lyrTrack); return; }
    const b = e.target.closest('[data-lyrf]'); if (!b) return;
    const r = LYRF.list[+b.dataset.lyrf]; if (!r) return;
    $('#lyr-text').value = b.dataset.kind === 'synced' ? r.synced : (r.plain || r.synced.replace(/\[[\d:.]+\]\s?/g, ''));
    $('#lyr-found').hidden = true;
    P.toast('Text vložený – skontrolujte ho a kliknite Uložiť', 'success');
  });
  document.addEventListener('show.bs.modal', (e) => { if (e.target.id === 'modal-lyrics') { const f = $('#lyr-found'); if (f) { f.hidden = true; f.innerHTML = ''; } } });
  /** Automatické doplnenie chýbajúceho textu (ak je zapnuté v Nastaveniach). */
  const LYRAUTO = new Set();
  async function lyricsAuto(t) {
    if (!S.prefs.lyricsNet || !t || t.id < 0 || t.foreign || t.lyrics || LYRAUTO.has(t.id) || !isOn()) return;
    LYRAUTO.add(t.id);
    try {
      const res = (await P.api('lyrics_find', undefined, { query: { id: t.id }, noQueue: true })).results || [];
      const best = res.find(r => !t.duration || !r.duration || Math.abs(r.duration - t.duration) <= 4);
      if (!best || T(t.id) !== t || t.lyrics) return;
      const raw = best.synced || best.plain;
      const r = await P.api('lyrics_save', { id: t.id, lyrics: raw }, { noQueue: true });
      t.lyrics = r && r.track ? r.track.lyrics : (best.synced ? 'sync' : 'text');
      lyrCache.set(t.id, parseLrc(raw));
      if (current() === t) renderNote();
      P.toast('Text piesne doplnený z internetu', 'secondary', 2500);
    } catch (e) { /* ticho */ }
  }
  audio.addEventListener('playing', () => { const t = current(); if (t) setTimeout(() => { if (current() === t) lyricsAuto(t); }, 2000); });

  // ================================================================== budík
  var ALARM = { fired: '', snoozeAt: 0, iv: null, firing: false };
  try { ALARM.fired = localStorage.getItem('player.alarm.fired.' + USER.id) || ''; } catch (e) { /* ignore */ }
  const DAYS = ['Ne', 'Po', 'Ut', 'St', 'Št', 'Pi', 'So'];
  const DAYS_LONG = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
  function alarmNext() {
    const a = S.prefs.alarm; if (!a || !a.on || !(a.days || []).length) return null;
    const [h, m] = String(a.time || '07:00').split(':').map(Number);
    const now = new Date();
    for (let k = 0; k < 8; k++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k, h, m, 0);
      if (d > now && a.days.includes(d.getDay())) return d;
    }
    return null;
  }
  function alarmCheck() {
    const a = S.prefs.alarm;
    if (ALARM.snoozeAt && Date.now() >= ALARM.snoozeAt) { ALARM.snoozeAt = 0; alarmFire(true); return; }
    if (!a || !a.on || ALARM.firing) return;
    const now = new Date(), [h, m] = String(a.time || '07:00').split(':').map(Number);
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0);
    const key = at.toDateString() + ' ' + a.time;
    const late = (now - at) / 60000;
    // zariadenie mohlo chvíľu spať – zazvoniť aj do 5 minút po čase
    if (late < 0 || late > 5 || !(a.days || []).includes(now.getDay()) || ALARM.fired === key) return;
    ALARM.fired = key;
    try { localStorage.setItem('player.alarm.fired.' + USER.id, key); } catch (e) { /* ignore */ }
    alarmFire(false);
  }
  setInterval(alarmCheck, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) alarmCheck(); });
  function alarmIds(src) {
    if (src === 'lib') return shuffled(S.tracks.filter(canPlay).map(t => t.id)).slice(0, 60);
    if (src && src.startsWith('p:')) { const pl = S.playlists.find(p => p.id === +src.slice(2)); return pl ? pl.tracks.filter(id => S.byId.has(id)) : []; }
    if (src && src.startsWith('s:')) { const sm = smartLists().find(x => String(x.id) === src.slice(2)); return sm ? smartTracks(sm).map(t => t.id) : []; }
    const fav = S.tracks.filter(t => t.fav).map(t => t.id);
    return shuffled(fav.length ? fav : S.tracks.map(t => t.id)).slice(0, 60);
  }
  /** Spustí budík: hudba začne potichu a hlasitosť plynule stúpa. */
  async function alarmFire(snoozed) {
    const a = S.prefs.alarm || {};
    ALARM.firing = true;
    fadeCancel();
    const target = Math.max(0.05, Math.min(1, +a.vol || 0.6)), ramp = Math.max(0, +a.ramp || 0);
    audio.muted = false;
    if (Engine && Engine.supported() && !CAST.on && Engine.ensure()) { ensureEq(); audio.volume = target; Engine.ramp(Engine.mst, 1, ramp, ramp ? 0.0001 : 1); }
    else {
      audio.volume = ramp ? 0.02 : target;
      if (ramp) { const t0 = performance.now(); clearInterval(ALARM.iv); ALARM.iv = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / (ramp * 1000)); audio.volume = Math.max(0.02, target * k); if (k >= 1) clearInterval(ALARM.iv); }, 250); }
    }
    const src = String(a.src || 'fav');
    if (src.startsWith('r:')) { const l = await loadRadios(); const r = l.find(x => x.id === +src.slice(2)); if (r) playRadio(r); }
    else {
      const ids = alarmIds(src);
      if (snoozed && current() && audio.paused) { ensureEq(); audio.play().catch(() => {}); }
      else if (ids.length) playList(ids, 0, 'Budík');
    }
    const blocked = await new Promise(r => setTimeout(() => r(audio.paused), 1500));
    const m = htmlModal('modal-alarm', '<i class="bi bi-alarm"></i> Budík', `<div class="text-center alarm-ring">
        <div class="alarm-time">${new Date().toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' })}</div>
        <p class="text-body-secondary">${blocked ? 'Prehliadač nedovolil spustiť hudbu sám – ťuknite na Prehrať.' : 'Dobré ráno! ☀️'}</p>
        <div class="d-grid gap-2">
          ${blocked ? '<button class="btn btn-primary btn-lg" data-alarm="play"><i class="bi bi-play-fill"></i> Prehrať</button>' : ''}
          <button class="btn btn-outline-primary btn-lg" data-alarm="snooze"><i class="bi bi-clock-history"></i> Odložiť o ${+a.snooze || 10} min</button>
          <button class="btn btn-danger btn-lg" data-alarm="off"><i class="bi bi-stop-fill"></i> Vypnúť budík</button>
          <button class="btn btn-link" data-bs-dismiss="modal">Nechať hrať</button></div></div>`);
    $('.modal-body', m).onclick = (e) => {
      const b = e.target.closest('[data-alarm]'); if (!b) return;
      if (b.dataset.alarm === 'play') { ensureEq(); audio.play().catch(() => {}); b.remove(); return; }
      if (b.dataset.alarm === 'snooze') { ALARM.snoozeAt = Date.now() + (+a.snooze || 10) * 60000; fadeStop(2); P.toast(`Budík zazvoní znova o ${+a.snooze || 10} min`); }
      if (b.dataset.alarm === 'off') { ALARM.snoozeAt = 0; fadeStop(2); }
      bootstrap.Modal.getOrCreateInstance(m).hide();
    };
    m.addEventListener('hidden.bs.modal', () => { ALARM.firing = false; updateStatus(); }, { once: true });
    updateStatus();
  }

  // ================================================================== mini prehrávač (samostatné okno – Document Picture-in-Picture)
  var MINI = { win: null };
  async function miniOpen() {
    if (MINI.win) { try { MINI.win.focus(); } catch (e) { /* ignore */ } return; }
    if (!('documentPictureInPicture' in window)) {
      P.toast('Mini prehrávač v samostatnom okne funguje v Chrome a Edge na počítači. Na mobile ovládate hudbu z oznámení a zamknutej obrazovky.', 'warning', 8000);
      return;
    }
    let w;
    try { w = await window.documentPictureInPicture.requestWindow({ width: 380, height: 168 }); } catch (e) { P.toast('Mini prehrávač sa nepodarilo otvoriť: ' + e.message, 'warning'); return; }
    MINI.win = w;
    const d = w.document;
    d.documentElement.setAttribute('data-bs-theme', document.documentElement.getAttribute('data-bs-theme') || 'dark');
    d.documentElement.setAttribute('data-accent', document.documentElement.getAttribute('data-accent') || 'violet');
    const link = d.createElement('link'); link.rel = 'stylesheet'; link.href = new URL(BASE + 'assets/vendor/bootstrap-icons/bootstrap-icons.min.css', location.href).href; d.head.appendChild(link);
    const st = d.createElement('style');
    const cs = getComputedStyle(document.documentElement);
    st.textContent = `:root{--a:${cs.getPropertyValue('--pl-accent').trim() || '#7c5cff'};color-scheme:dark light}
      body{margin:0;font:14px system-ui,sans-serif;background:${getComputedStyle(document.body).backgroundColor};color:${getComputedStyle(document.body).color};display:flex;flex-direction:column;height:100vh;overflow:hidden}
      .m-top{display:flex;gap:10px;align-items:center;padding:10px 12px 4px}.m-cov{width:64px;height:64px;border-radius:8px;object-fit:cover;flex:none;background:#333}
      .m-meta{overflow:hidden;flex:1}.m-t{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.m-a{opacity:.7;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .m-bar{display:flex;align-items:center;gap:8px;padding:0 12px;font-size:11px;opacity:.85}.m-bar input{flex:1;accent-color:var(--a)}
      .m-btns{display:flex;justify-content:center;align-items:center;gap:6px;padding:2px 8px 8px}
      button{background:none;border:0;color:inherit;font-size:20px;width:40px;height:40px;border-radius:50%;cursor:pointer}button:hover{background:rgba(127,127,127,.2)}
      .m-play{background:var(--a);color:#fff;width:46px;height:46px;font-size:24px}.m-play:hover{background:var(--a);filter:brightness(1.1)}.on{color:var(--a)}`;
    d.head.appendChild(st);
    d.title = 'Prehrávač';
    d.body.innerHTML = `<div class="m-top"><img class="m-cov" id="m-cov" alt=""><div class="m-meta"><div class="m-t" id="m-t"></div><div class="m-a" id="m-a"></div></div></div>
      <div class="m-bar"><span id="m-c">0:00</span><input type="range" id="m-seek" min="0" max="1000" value="0" aria-label="Pozícia"><span id="m-d">0:00</span></div>
      <div class="m-btns"><button data-m="fav" id="m-fav" title="Obľúbené"><i class="bi bi-heart"></i></button><button data-m="prev" title="Predošlá"><i class="bi bi-skip-start-fill"></i></button>
      <button data-m="toggle" class="m-play" id="m-play" title="Hrať / pauza"><i class="bi bi-play-fill"></i></button><button data-m="next" title="Ďalšia"><i class="bi bi-skip-end-fill"></i></button>
      <button data-m="fade" title="Plynulo stíšiť a zastaviť"><i class="bi bi-volume-down"></i></button></div>`;
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      ({ toggle, next: () => next(), prev: () => prev(), fade: () => fadeStop(), fav: () => toggleFav(current()) })[b.dataset.m]();
      setTimeout(miniUpdate, 50);
    });
    const seek = d.getElementById('m-seek');
    seek.addEventListener('input', () => { seek._drag = true; });
    seek.addEventListener('change', () => { seek._drag = false; const dur = audio.duration; if (isFinite(dur) && dur) guard('seek', () => { audio.currentTime = seek.value / 1000 * dur; }); });
    d.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); toggle(); } });
    w.addEventListener('pagehide', () => { MINI.win = null; });
    miniUpdate();
  }
  function miniUpdate() {
    if (!MINI || !MINI.win) return;
    const d = MINI.win.document, t = current();
    const g = (id) => d.getElementById(id); if (!g('m-t')) return;
    const title = S.radio ? (S.radio.now || S.radio.name) : t ? t.title : 'Nič nehrá';
    const sub = S.radio ? S.radio.name : t ? (t.artist || '') : '';
    if (g('m-t').textContent !== title) g('m-t').textContent = title;
    if (g('m-a').textContent !== sub) g('m-a').textContent = sub;
    const cov = new URL(S.radio && S.radio.pod ? BASE + 'podcast.php?img=' + S.radio.pid : coverUrl(t), location.href).href;
    if (g('m-cov').src !== cov) g('m-cov').src = cov;
    g('m-play').innerHTML = `<i class="bi ${audio.paused ? 'bi-play-fill' : 'bi-pause-fill'}"></i>`;
    g('m-fav').innerHTML = `<i class="bi ${t && t.fav ? 'bi-heart-fill' : 'bi-heart'}"></i>`; g('m-fav').classList.toggle('on', !!(t && t.fav));
    const dur = audio.duration, c = audio.currentTime || 0;
    g('m-c').textContent = fmtTime(c); g('m-d').textContent = fmtTime(isFinite(dur) ? dur : (S.radio ? Infinity : 0));
    const sk = g('m-seek'); sk.disabled = !isFinite(dur) || !dur;
    if (!sk._drag) sk.value = isFinite(dur) && dur ? Math.round(c / dur * 1000) : 0;
    MINI.win.document.title = title;
  }
  ['play', 'pause', 'timeupdate', 'loadedmetadata', 'emptied'].forEach(ev => audio.addEventListener(ev, () => { if (MINI.win) miniUpdate(); }));

  // ================================================================== podcasty
  var POD = { list: null, cur: null, eps: [], saveAt: 0, found: [] };
  async function loadPods(force) {
    if (POD.list && !force) return POD.list;
    try { POD.list = (await P.api('podcasts', undefined, { noQueue: true })).podcasts || []; } catch (e) { POD.list = POD.list || []; throw e; }
    return POD.list;
  }
  const podImg = (id) => `${BASE}podcast.php?img=${id}`;
  const fmtDate = (s) => { if (!s) return ''; const d = new Date(s.replace(' ', 'T')); return isNaN(d) ? '' : d.toLocaleDateString('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric' }); };
  function playEpisode(ep, pod) {
    if (!isOn()) { P.toast('Podcasty potrebujú internet.', 'warning'); return; }
    bookLeave(); podSave(true);
    if (XF.on) xfadeStop();
    S.radio = { id: 'pod:' + ep.id, name: ep.title, genre: pod.title, pod: true, ep, pid: pod.id };
    TS.error = false;
    audio.src = `${BASE}podcast.php?ep=${ep.id}`;
    audio.playbackRate = S.rate;
    const start = !ep.done && ep.pos ? ep.pos : 0;
    if (start) audio.addEventListener('loadedmetadata', function once() { audio.removeEventListener('loadedmetadata', once); audio.currentTime = start; }, { once: true });
    ensureEq();
    audio.play().catch(err => { if (err.name !== 'AbortError') P.toast('Prehrávanie zablokované – ťuknite na ▶', 'warning'); });
    if (start) P.toast('Pokračujem od ' + fmtTime(start), 'secondary', 2500);
    updateNowPlaying(); renderRadioState();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: ep.title, artist: pod.title, album: 'Podcast', artwork: [{ src: new URL(podImg(pod.id), location.href).href, sizes: '600x600' }] });
    if (route.name === 'podcast') drawEpisodes();
  }
  /** Uloží pozíciu epizódy (pri pauze, každých 15 s, pri zatvorení). */
  function podSave(force, done) {
    const r = S.radio; if (!r || !r.pod) return;
    const ep = r.ep, p = Math.round(audio.currentTime || 0), dur = isFinite(audio.duration) ? audio.duration : ep.duration;
    if (!force && !done && Math.abs(p - (ep.pos || 0)) < 10) return;
    const fin = done || (dur && p > dur - 30);
    ep.pos = fin ? null : p; ep.done = !!fin;
    P.api('episode_pos', { id: ep.id, pos: ep.pos, done: ep.done }, { noQueue: true }).catch(() => {});
    if (route.name === 'podcast') drawEpisodes();
  }
  audio.addEventListener('timeupdate', () => { if (S.radio && S.radio.pod && Date.now() - POD.saveAt > 15000) { POD.saveAt = Date.now(); podSave(false); } });
  audio.addEventListener('pause', () => { if (S.radio && S.radio.pod && !audio.ended) podSave(true); });
  window.addEventListener('pagehide', () => podSave(true));
  function podStep(d, auto) {
    const r = S.radio; if (!r || !r.pod) return;
    if (auto) { podSave(true, true); audio.pause(); P.toast('Epizóda dohraná ✔', 'success'); return; }
    const list = POD.cur && POD.cur.id === r.pid ? POD.eps : [];
    const i = list.findIndex(e => e.id === r.ep.id);
    const nx = list[i + d];
    if (nx && POD.cur) playEpisode(nx, POD.cur); else if (d < 0) audio.currentTime = 0;
  }
  function drawEpisodes() {
    const box = $('#pod-eps'); if (!box) return;
    const playing = S.radio && S.radio.pod ? S.radio.ep.id : 0;
    box.innerHTML = POD.eps.length ? POD.eps.map((e, i) => {
      const prog = e.pos && e.duration ? Math.min(100, e.pos / e.duration * 100) : 0;
      return `<div class="pod-ep${e.id === playing ? ' playing' : ''}${e.done ? ' done' : ''}" data-ep="${i}">
        <button class="btn btn-icon pod-ep-play" data-ep-play="${i}" aria-label="Prehrať"><i class="bi ${e.id === playing && !audio.paused ? 'bi-pause-fill' : 'bi-play-fill'}"></i></button>
        <div class="pod-ep-main"><div class="pod-ep-title">${esc(e.title)}</div>
          <div class="small text-body-secondary">${fmtDate(e.pub)}${e.duration ? ' · ' + fmtTime(e.duration) : ''}${e.done ? ' · <i class="bi bi-check2-circle"></i> vypočuté' : e.pos ? ' · zostáva ' + fmtTime(Math.max(0, (e.duration || 0) - e.pos)) : ''}</div>
          ${prog ? `<div class="book-prog"><span style="width:${prog.toFixed(1)}%"></span></div>` : ''}
          ${e.description ? `<details class="small text-body-secondary"><summary>Popis</summary><div class="pod-desc">${esc(e.description)}</div></details>` : ''}</div>
        <button class="btn btn-icon" data-ep-done="${i}" title="${e.done ? 'Označiť ako nevypočuté' : 'Označiť ako vypočuté'}" aria-label="Vypočuté"><i class="bi ${e.done ? 'bi-check-circle-fill text-success' : 'bi-check-circle'}"></i></button></div>`;
    }).join('') : '<div class="empty"><i class="bi bi-mic"></i><p>Podcast zatiaľ nemá epizódy.</p></div>';
  }
  async function podAdd(url) {
    P.toast('Načítavam podcast…', 'secondary', 2500);
    try {
      const r = await P.api('podcast_add', { url }, { noQueue: true });
      await loadPods(true);
      P.toast(r.existing ? 'Tento podcast už odoberáte' : 'Podcast pridaný', 'success');
      location.hash = '#podcast/' + r.id;
    } catch (e) { P.toast(e.message, 'danger', 6000); }
  }

  // ================================================================== párty – hostia navrhujú skladby (QR kód)
  var PARTY = { p: null, reqs: [], all: [], poll: null, seen: new Set(), busy: false };
  function loadQr() {
    if (window.qrcode) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = BASE + 'assets/vendor/qrcode/qrcode.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  async function qrSvg(text) {
    await loadQr();
    const q = window.qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 6, margin: 3, scalable: true, alt: 'QR kód odkazu na párty' });
  }
  const nowLabel = () => { const t = current(); return S.radio ? (S.radio.now || S.radio.name) : t && !audio.paused ? `${t.title}${t.artist ? ' – ' + t.artist : ''}` : ''; };
  async function partyLoad() {
    if (!isOn()) return;
    try { const r = await P.api('party_get', undefined, { noQueue: true }); PARTY.p = r.party; PARTY.all = r.requests || []; PARTY.reqs = PARTY.all.filter(x => x.status === 0); PARTY.reqs.forEach(x => PARTY.seen.add(x.id)); }
    catch (e) { /* ignore */ }
    updateStatus(); partySchedule(1000);
  }
  function partySchedule(ms) { clearTimeout(PARTY.poll); if (PARTY.p) PARTY.poll = setTimeout(partyPoll, ms || (document.hidden ? 15000 : 5000)); }
  async function partyPoll() {
    if (!PARTY.p || !isOn()) { partySchedule(); return; }
    try {
      const r = await P.api('party_poll', { now: nowLabel() }, { noQueue: true });
      PARTY.p = r.party; PARTY.reqs = r.requests || [];
      const fresh = PARTY.reqs.filter(x => !PARTY.seen.has(x.id));
      fresh.forEach(x => PARTY.seen.add(x.id));
      if (PARTY.p && PARTY.p.auto && PARTY.reqs.length) await partyDecide(PARTY.reqs.map(x => x.id), 'end', true);
      else if (fresh.length) P.toast(`🎉 ${fresh[0].guest || 'Hosť'} navrhuje: ${fresh[0].title}${fresh.length > 1 ? ` (+${fresh.length - 1})` : ''}`, 'secondary', 6000);
    } catch (e) { /* ignore */ }
    updateStatus();
    if (route.name === 'party') drawParty();
    partySchedule();
  }
  async function partyDecide(ids, how, quiet) {
    const reqs = PARTY.reqs.filter(x => ids.includes(x.id));
    if (!reqs.length) return;
    await P.api('party_decide', { ids, status: how === 'no' ? 'no' : 'ok' }, { noQueue: true });
    PARTY.reqs = PARTY.reqs.filter(x => !ids.includes(x.id));
    if (how !== 'no') {
      const tids = [...new Set(reqs.map(x => x.track))].filter(id => S.byId.has(id));
      if (tids.length) {
        if (!current() || !S.queue.length) playList(tids, 0, 'Párty');
        else addToQueue(tids, how === 'next');
        if (!quiet) P.toast(how === 'next' ? 'Zaradené ako ďalšie' : 'Pridané na koniec fronty', 'success');
        else P.toast(`🎉 Zaradené návrhy hostí: ${reqs.length}`, 'secondary', 4000);
      }
    }
    const all = await P.api('party_get', undefined, { noQueue: true }).catch(() => null);
    if (all) PARTY.all = all.requests || [];
    updateStatus();
    if (route.name === 'party') drawParty();
  }
  async function drawParty() {
    const box = $('#party-body'); if (!box) return;
    const p = PARTY.p;
    if (!p) {
      const pls = S.playlists.filter(x => !x.shared);
      box.innerHTML = `<div class="card"><div class="card-body"><form id="party-form" class="row g-2">
        <p class="small text-body-secondary mb-1">Hostia naskenujú QR kód mobilom (bez účtu a bez aplikácie), vyhľadajú skladbu vo vašej hudbe a navrhnú ju. Vy návrh schválite a zaradí sa do fronty. Hostia hudbu nesťahujú ani neprehrávajú – len navrhujú.</p>
        <div class="col-md-6"><label class="small w-100">Názov párty<input class="form-control" name="name" maxlength="120" placeholder="napr. Oslava u Richarda" required></label></div>
        <div class="col-md-3"><label class="small w-100">Platnosť odkazu<select class="form-select" name="hours" data-native><option value="4">4 hodiny</option><option value="8">8 hodín</option><option value="12" selected>12 hodín</option><option value="24">1 deň</option><option value="72">3 dni</option></select></label></div>
        <div class="col-md-3"><label class="small w-100">Hostia vyberajú z<select class="form-select" name="pl" data-native><option value="0">Celej knižnice</option>${pls.map(x => `<option value="${x.id}">Playlist: ${esc(x.name)}</option>`).join('')}</select></label></div>
        <div class="col-12"><div class="form-check form-switch"><input class="form-check-input" type="checkbox" name="auto" id="party-auto"><label class="form-check-label" for="party-auto">Schvaľovať automaticky (návrhy idú rovno na koniec fronty)</label></div></div>
        <div class="col-12"><button class="btn btn-primary btn-pill"><i class="bi bi-balloon-heart"></i> Spustiť párty a zobraziť QR kód</button></div></form></div></div>`;
      $('#party-form', box).onsubmit = async (e) => {
        e.preventDefault(); const f = e.target;
        try { const r = await P.api('party_create', { name: f.name.value.trim(), hours: +f.hours.value, playlist_id: +f.pl.value, auto: f.auto.checked }, { noQueue: true }); PARTY.p = r.party; PARTY.reqs = []; PARTY.all = []; partySchedule(); drawParty(); updateStatus(); }
        catch (er) { P.toast(er.message, 'danger'); }
      };
      return;
    }
    const pending = PARTY.reqs, done = PARTY.all.filter(x => x.status !== 0).slice(-30).reverse();
    const src = p.playlist ? (S.playlists.find(x => x.id === p.playlist) || {}).name : '';
    box.innerHTML = `<div class="row g-3"><div class="col-lg-5"><div class="card"><div class="card-body text-center">
        <div class="party-qr" id="party-qr" data-action="party-qr-big" title="Zväčšiť QR kód"></div>
        <div class="fw-semibold mt-2">${esc(p.name)}</div>
        <div class="small text-body-secondary">Platí do ${esc(new Date(p.expires.replace(' ', 'T')).toLocaleString('sk-SK', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}${src ? ' · len z playlistu ' + esc(src) : ''}</div>
        <div class="input-group input-group-sm mt-2"><input class="form-control" readonly value="${esc(p.url)}" id="party-url" aria-label="Odkaz"><button class="btn btn-outline-secondary" data-action="party-copy"><i class="bi bi-clipboard"></i> Kopírovať</button></div>
        <div class="d-flex flex-wrap gap-2 justify-content-center mt-2"><button class="btn btn-sm btn-outline-primary btn-pill" data-action="party-qr-big"><i class="bi bi-fullscreen"></i> QR na celú obrazovku</button>
          ${navigator.share ? '<button class="btn btn-sm btn-outline-secondary btn-pill" data-action="party-share"><i class="bi bi-share"></i> Poslať</button>' : ''}
          <button class="btn btn-sm btn-outline-danger btn-pill" data-action="party-close"><i class="bi bi-stop-circle"></i> Ukončiť párty</button></div>
        <div class="form-check form-switch text-start mt-3"><input class="form-check-input" type="checkbox" id="party-auto2" ${p.auto ? 'checked' : ''}><label class="form-check-label small" for="party-auto2">Schvaľovať automaticky (na koniec fronty)</label></div>
      </div></div></div>
      <div class="col-lg-7"><div class="card"><div class="card-body">
        <div class="d-flex align-items-center gap-2 mb-2"><h2 class="h5 mb-0"><i class="bi bi-inbox"></i> Návrhy hostí</h2><span class="badge text-bg-primary">${pending.length}</span>
          ${pending.length > 1 ? '<button class="btn btn-sm btn-primary btn-pill ms-auto" data-party-all="end"><i class="bi bi-check2-all"></i> Schváliť všetky</button>' : ''}</div>
        ${pending.length ? `<div class="list-group">${pending.map(x => `<div class="list-group-item d-flex align-items-center gap-2 flex-wrap"><div class="flex-grow-1 overflow-hidden"><b>${esc(x.title)}</b> <span class="text-body-secondary">${esc(x.artist || '')}</span>
            <div class="small text-body-secondary"><i class="bi bi-person"></i> ${esc(x.guest || 'Hosť')} · ${new Date(x.at.replace(' ', 'T')).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' })}</div></div>
            <div class="btn-group btn-group-sm"><button class="btn btn-success" data-party="${x.id}" data-how="next" title="Zaradiť ako ďalšiu"><i class="bi bi-skip-end"></i> Ďalšia</button><button class="btn btn-outline-success" data-party="${x.id}" data-how="end" title="Na koniec fronty"><i class="bi bi-check2"></i> Na koniec</button><button class="btn btn-outline-danger" data-party="${x.id}" data-how="no" aria-label="Zamietnuť"><i class="bi bi-x-lg"></i></button></div></div>`).join('')}</div>`
          : '<div class="text-body-secondary small">Zatiaľ žiadne návrhy. Ukážte hosťom QR kód.</div>'}
        ${done.length ? `<h3 class="h6 mt-3">Vybavené</h3><div class="list-group list-group-flush small">${done.map(x => `<div class="list-group-item d-flex gap-2"><i class="bi ${x.status === 1 ? 'bi-check-circle text-success' : 'bi-x-circle text-danger'}"></i><span class="flex-grow-1 text-truncate">${esc(x.title)} <span class="text-body-secondary">${esc(x.artist || '')}</span></span><span class="text-body-secondary">${esc(x.guest || '')}</span></div>`).join('')}</div>` : ''}
      </div></div></div></div>`;
    $('#party-auto2', box).onchange = async (e) => { try { const r = await P.api('party_update', { auto: e.target.checked }, { noQueue: true }); PARTY.p = r.party; P.toast(e.target.checked ? 'Návrhy sa schvaľujú automaticky' : 'Návrhy schvaľujete vy'); } catch (er) { P.toast(er.message, 'danger'); } };
    try { $('#party-qr', box).innerHTML = await qrSvg(p.url); } catch (e) { $('#party-qr', box).textContent = 'QR kód sa nepodarilo vytvoriť.'; }
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-party]');
    if (b) { b.disabled = true; try { await partyDecide([+b.dataset.party], b.dataset.how); } catch (er) { b.disabled = false; P.toast(er.message, 'danger'); } return; }
    const all = e.target.closest('[data-party-all]');
    if (all) { try { await partyDecide(PARTY.reqs.map(x => x.id), 'end'); } catch (er) { P.toast(er.message, 'danger'); } return; }
    const a = e.target.closest('[data-action]'), act = a && a.dataset.action;
    if (act === 'party-copy') { try { await navigator.clipboard.writeText(PARTY.p.url); P.toast('Odkaz skopírovaný', 'success'); } catch (er) { $('#party-url').select(); } }
    if (act === 'party-share') { navigator.share({ title: PARTY.p.name, text: 'Navrhni pesničku na párty 🎉', url: PARTY.p.url }).catch(() => {}); }
    if (act === 'party-close') {
      if (!await confirmDlg('Ukončiť párty?', 'Odkaz a QR kód prestanú fungovať. Nevybavené návrhy sa zahodia.', 'Ukončiť')) return;
      await P.api('party_close', {}, { noQueue: true }).catch(() => {});
      PARTY.p = null; PARTY.reqs = []; clearTimeout(PARTY.poll); updateStatus(); drawParty();
    }
    if (act === 'party-qr-big' && PARTY.p) {
      const svg = await qrSvg(PARTY.p.url);
      const m = htmlModal('modal-qr', `<i class="bi bi-qr-code"></i> ${esc(PARTY.p.name)}`, `<div class="party-qr-big">${svg}</div><p class="text-center fs-5 mt-3 mb-0">Naskenujte mobilom a navrhnite pesničku 🎶</p>`, { size: 'modal-lg' });
      m.querySelector('.modal-dialog').classList.add('modal-fullscreen');
    }
  });

  // ================================================================== nové stránky (podcasty, budík, párty, vystúpenie, návod)
  Object.assign(VIEWS, {
    async podcasts(view) {
      viewTitle = 'Podcasty';
      view.innerHTML = headerHtml({ title: 'Podcasty', sub: 'Odoberajte podcasty cez RSS – nové epizódy sa načítajú samé a prehrávač si pamätá, kde ste skončili',
        actions: '<button class="btn btn-primary btn-pill" data-action="pod-add"><i class="bi bi-plus-lg"></i> Pridať adresu RSS</button><button class="btn btn-outline-secondary btn-pill" data-action="pod-refresh"><i class="bi bi-arrow-clockwise"></i> Skontrolovať nové</button>' })
        + `<div id="pod-list"><div class="text-center py-4"><div class="spinner-border"></div></div></div>
        <h2 class="section-title mt-4">Nájsť podcast</h2>
        <form class="d-flex gap-2 mb-2" id="pod-search"><input class="form-control" style="max-width:360px" name="q" placeholder="Názov, téma, napr. história, Dobré ráno…" aria-label="Hľadať podcast"><button class="btn btn-outline-primary"><i class="bi bi-search"></i> Hľadať</button></form>
        <div class="small text-body-secondary mb-2">Katalóg: Apple Podcasts (posiela sa len hľadaný text). Epizódy aj obrázky idú cez váš server.</div>
        <div id="pod-results"></div>`;
      let list;
      try { list = await loadPods(); } catch (e) { $('#pod-list', view).innerHTML = `<div class="alert alert-warning small">${esc(e.message)}</div>`; list = null; }
      if (route.name !== 'podcasts') return;
      if (list) $('#pod-list', view).innerHTML = list.length ? `<div class="pod-grid">${list.map(p => `<a class="pod-card" href="#podcast/${p.id}"><img src="${podImg(p.id)}" alt="" loading="lazy"><div class="pod-meta"><div class="fw-semibold text-truncate">${esc(p.title)}</div>
          <div class="small text-body-secondary text-truncate">${esc(p.author || '')}</div><div class="small">${p.unplayed ? `<span class="badge text-bg-primary">${p.unplayed} nových</span>` : `<span class="text-body-secondary">${p.count} epizód</span>`}</div></div></a>`).join('')}</div>`
        : '<div class="empty"><i class="bi bi-mic"></i><p>Zatiaľ neodoberáte žiadny podcast. Nájdite ho nižšie alebo vložte adresu RSS.</p></div>';
      $('#pod-search', view).onsubmit = async (e) => {
        e.preventDefault();
        const out = $('#pod-results', view); out.innerHTML = '<div class="spinner-border spinner-border-sm"></div>';
        try {
          POD.found = (await P.api('podcast_search', undefined, { query: { q: e.target.q.value.trim() }, noQueue: true })).results || [];
          out.innerHTML = POD.found.length ? `<div class="list-group">${POD.found.map((s, i) => `<div class="list-group-item d-flex align-items-center gap-2"><div class="flex-grow-1 overflow-hidden"><div class="fw-semibold text-truncate">${esc(s.title)}</div>
            <div class="small text-body-secondary text-truncate">${esc([s.author, s.genre, s.count ? s.count + ' epizód' : ''].filter(Boolean).join(' · '))}</div></div>
            <button class="btn btn-sm btn-outline-primary" data-pod-found="${i}"><i class="bi bi-plus-lg"></i> Odoberať</button></div>`).join('')}</div>` : '<div class="text-body-secondary small">Nič sa nenašlo.</div>';
        } catch (err) { out.innerHTML = `<div class="alert alert-warning small">${esc(err.message)}</div>`; }
      };
    },
    async podcast(view, arg) {
      const id = +arg;
      view.innerHTML = '<div class="text-center py-5"><div class="spinner-border"></div></div>';
      let r;
      try { r = await P.api('podcast_episodes', undefined, { query: { id }, noQueue: true }); } catch (e) { view.innerHTML = `<div class="empty"><i class="bi bi-mic"></i><p>${esc(e.message)}</p><a href="#podcasts" class="btn btn-outline-secondary btn-pill">Podcasty</a></div>`; return; }
      if (route.name !== 'podcast' || +route.arg !== id) return;
      POD.cur = r.podcast; POD.eps = r.episodes;
      viewTitle = r.podcast.title;
      view.innerHTML = headerHtml({ kicker: 'Podcast', title: r.podcast.title, sub: [r.podcast.author, r.episodes.length + ' epizód'].filter(Boolean).join(' · '), cover: podImg(id),
        actions: `${r.episodes.length ? '<button class="btn btn-primary btn-pill" data-action="pod-play-new"><i class="bi bi-play-fill"></i> Prehrať najnovšiu nevypočutú</button>' : ''}
          <button class="btn btn-outline-secondary btn-pill" data-action="pod-refresh" data-id="${id}"><i class="bi bi-arrow-clockwise"></i> Nové epizódy</button>
          <button class="btn btn-outline-danger btn-pill" data-action="pod-del" data-id="${id}"><i class="bi bi-trash"></i> Zrušiť odber</button>` })
        + (r.podcast.description ? `<details class="small text-body-secondary mb-3"><summary>O podcaste</summary><div class="pod-desc">${esc(r.podcast.description)}</div></details>` : '')
        + '<div id="pod-eps" class="pod-eps"></div>';
      drawEpisodes();
    },
    alarm(view) {
      viewTitle = 'Budík';
      const a = S.prefs.alarm, nx = alarmNext();
      const pls = S.playlists.filter(p => p.tracks.length), sm = smartLists();
      view.innerHTML = headerHtml({ title: 'Budík', sub: 'Ráno pustí hudbu potichu a hlasitosť pomaly zvyšuje' })
        + `<div class="row g-3"><div class="col-lg-7"><div class="card"><div class="card-body">
          <div class="form-check form-switch fs-5 mb-2"><input class="form-check-input" type="checkbox" id="al-on" ${a.on ? 'checked' : ''}><label class="form-check-label" for="al-on">Budík zapnutý</label></div>
          <div class="alarm-next mb-3" id="al-next">${nx ? `<i class="bi bi-alarm"></i> Zazvoní <b>${DAYS_LONG[nx.getDay()]} ${String(nx.getHours()).padStart(2, '0')}:${String(nx.getMinutes()).padStart(2, '0')}</b> (o ${fmtLong((nx - Date.now()) / 1000)})` : '<span class="text-body-secondary">Budík je vypnutý.</span>'}</div>
          <div class="row g-2">
            <div class="col-sm-4"><label class="small w-100">Čas<input type="time" class="form-control form-control-lg" id="al-time" value="${esc(a.time)}"></label></div>
            <div class="col-sm-8"><div class="small mb-1">Dni</div><div class="btn-group flex-wrap" role="group" aria-label="Dni">${[1, 2, 3, 4, 5, 6, 0].map(d => `<input type="checkbox" class="btn-check" id="al-d${d}" data-al-day="${d}" ${a.days.includes(d) ? 'checked' : ''}><label class="btn btn-outline-primary" for="al-d${d}">${DAYS[d]}</label>`).join('')}</div></div>
            <div class="col-12"><label class="small w-100">Čo hrať<select class="form-select" id="al-src" data-native>
              <option value="fav">Obľúbené (náhodne)</option><option value="lib">Celá knižnica (náhodne)</option>
              ${pls.map(p => `<option value="p:${p.id}">Playlist: ${esc(p.name)}</option>`).join('')}${sm.map(x => `<option value="s:${esc(x.id)}">Inteligentný: ${esc(x.name)}</option>`).join('')}
              ${(RADIO.list || []).map(r => `<option value="r:${r.id}">Rádio: ${esc(r.name)}</option>`).join('')}</select></label></div>
            <div class="col-sm-6"><label class="small w-100">Konečná hlasitosť <b id="al-vol-out">${Math.round(a.vol * 100)} %</b><input type="range" class="form-range" id="al-vol" min="0.05" max="1" step="0.05" value="${a.vol}"></label></div>
            <div class="col-sm-6"><label class="small w-100">Postupné zosilnenie<select class="form-select" id="al-ramp" data-native>${[[0, 'Hneď naplno'], [30, '30 sekúnd'], [60, '1 minúta'], [120, '2 minúty'], [300, '5 minút'], [600, '10 minút']].map(([v, l]) => `<option value="${v}"${+a.ramp === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
            <div class="col-sm-6"><label class="small w-100">Odložiť o<select class="form-select" id="al-snooze" data-native>${[5, 10, 15, 20, 30].map(v => `<option value="${v}"${+a.snooze === v ? ' selected' : ''}>${v} minút</option>`).join('')}</select></label></div>
            <div class="col-sm-6 d-flex align-items-end"><button class="btn btn-outline-primary w-100" data-action="alarm-test"><i class="bi bi-play-circle"></i> Vyskúšať teraz</button></div>
          </div></div></div></div>
          <div class="col-lg-5"><div class="card"><div class="card-body small">
            <h2 class="h6"><i class="bi bi-info-circle"></i> Aby budík naozaj zazvonil</h2>
            <ul class="mb-0 ps-3"><li>Prehrávač musí byť <b>otvorený</b> (karta v prehliadači alebo nainštalovaná aplikácia) – webová stránka sa nevie zobudiť sama.</li>
            <li>Počítač / mobil nesmie zaspať. Zapnite <a href="#settings">Nastavenia → Prehrávanie → „Nechať obrazovku zapnutú“</a> alebo nechajte zariadenie v nabíjačke.</li>
            <li>Nechajte hlasitosť zariadenia zapnutú. Hudba začne potichu a zosilňuje sa do nastavenej hlasitosti.</li>
            <li>Ak prehliadač nedovolí spustiť hudbu sám, zobrazí sa veľké tlačidlo <b>Prehrať</b>. Pomôže, keď ste predtým na stránke aspoň raz klikli.</li>
            <li>Ráno sa zobrazí okno s tlačidlami <b>Odložiť</b> a <b>Vypnúť</b>.</li></ul></div></div></div></div>`;
      $('#al-src', view).value = a.src;
      if (!RADIO.list) loadRadios().then(() => { if (route.name === 'alarm') { const v = $('#al-src', view).value; render(); $('#al-src').value = v; } });
      const save = (patch) => { setPref('alarm', Object.assign({}, S.prefs.alarm, patch)); const n = alarmNext(); $('#al-next', view).innerHTML = n ? `<i class="bi bi-alarm"></i> Zazvoní <b>${DAYS_LONG[n.getDay()]} ${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}</b> (o ${fmtLong((n - Date.now()) / 1000)})` : '<span class="text-body-secondary">Budík je vypnutý.</span>'; updateStatus(); };
      $('#al-on', view).onchange = (e) => { save({ on: e.target.checked }); if (e.target.checked) P.toast('Budík zapnutý – nechajte prehrávač otvorený'); };
      $('#al-time', view).onchange = (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) save({ time: e.target.value }); };
      $$('[data-al-day]', view).forEach(c => { c.onchange = () => save({ days: $$('[data-al-day]', view).filter(x => x.checked).map(x => +x.dataset.alDay) }); });
      $('#al-src', view).onchange = (e) => save({ src: e.target.value });
      $('#al-vol', view).oninput = (e) => { $('#al-vol-out', view).textContent = Math.round(e.target.value * 100) + ' %'; };
      $('#al-vol', view).onchange = (e) => save({ vol: +e.target.value });
      $('#al-ramp', view).onchange = (e) => save({ ramp: +e.target.value });
      $('#al-snooze', view).onchange = (e) => save({ snooze: +e.target.value });
    },
    party(view) {
      viewTitle = 'Párty';
      view.innerHTML = headerHtml({ title: 'Párty pre hostí', sub: 'Hostia navrhujú pesničky cez QR kód, vy rozhodujete, čo zahrá' }) + '<div id="party-body"><div class="text-center py-4"><div class="spinner-border"></div></div></div>';
      // párty mohla byť spustená na inom zariadení – načítať aktuálny stav
      partyLoad().then(() => { if (route.name === 'party') drawParty(); });
    },
    stage(view) {
      viewTitle = 'Režim vystúpenia';
      const q = S.queue.slice(Math.max(0, S.qi)).map(T).filter(Boolean);
      view.innerHTML = headerHtml({ title: 'Režim vystúpenia', sub: 'Pre koncerty, divadlo, tanečné vystúpenia a prezentácie',
        actions: `<button class="btn btn-primary btn-pill btn-lg" data-action="stage-open"><i class="bi bi-easel3"></i> Spustiť režim vystúpenia</button>` })
        + `<div class="row g-3"><div class="col-lg-6"><div class="card"><div class="card-body">
          <h2 class="h6">Ako to funguje</h2>
          <ol class="small ps-3 mb-0"><li>Pripravte si <b>program</b> – spustite playlist alebo pridajte skladby do <a href="#queue">fronty</a> v poradí vystúpenia.</li>
          <li>Kliknite na <b>Spustiť režim vystúpenia</b>. Otvorí sa celá obrazovka s veľkými tlačidlami a obrazovka nezhasne.</li>
          <li>Po každej skladbe sa prehrávač <b>zastaví</b> a pripraví ďalšiu. Spustíte ju tlačidlom <b>Ďalšia</b> (alebo Enter), keď je javisko pripravené.</li>
          <li>Veľké číslo ukazuje <b>zostávajúci čas</b>; posledných 10 sekúnd bliká na červeno.</li>
          <li><b>Plynulo stíšiť</b> (F) ukončí skladbu jemne, ak treba skončiť skôr.</li></ol>
          <h2 class="h6 mt-3">Klávesy</h2>
          <div class="small">${[['Medzerník', 'hrať / pauza'], ['Enter alebo →', 'spustiť ďalšiu'], ['←', 'pripraviť predošlú'], ['F', 'plynulo stíšiť a zastaviť'], ['S', 'zastaviť a vrátiť na začiatok'], ['Esc', 'zavrieť']].map(([k, l]) => `<div><kbd>${k}</kbd> ${l}</div>`).join('')}</div>
        </div></div></div><div class="col-lg-6"><div class="card"><div class="card-body"><h2 class="h6">Program (${q.length})</h2>
          ${q.length ? `<ol class="small mb-0">${q.slice(0, 40).map(t => `<li>${esc(t.title)} <span class="text-body-secondary">${esc(t.artist || '')} · ${fmtTime(t.duration)}</span></li>`).join('')}</ol><div class="small text-body-secondary mt-2">Spolu ${fmtLong(q.reduce((s, t) => s + (t.duration || 0), 0))}</div>`
            : '<div class="small text-body-secondary">Fronta je prázdna. Otvorte playlist a kliknite Prehrať, potom sa vráťte sem.</div>'}</div></div></div></div>`;
    },
    car(view) {
      viewTitle = 'Režim do auta';
      view.innerHTML = headerHtml({ title: 'Režim do auta', sub: 'Len to podstatné a veľké tlačidlá – hrať / pauza, ďalšia, predošlá, hlasitosť, obľúbená. Potiahnutím doľava alebo doprava prepnete skladbu.' }) +
        `<div class="text-center py-4"><button class="btn btn-primary btn-lg" data-action="car-open"><i class="bi bi-car-front-fill"></i> Otvoriť režim do auta</button>
        <div class="small text-body-secondary mt-3">Obrazovka nezhasne, kým je režim otvorený. Zavriete ho krížikom alebo tlačidlom Späť.<br>V Nastaveniach → Prehrávanie môžete zapnúť, aby sa prehrávač otváral rovno v tomto režime.</div></div>`;
      setTimeout(() => { if (route.name === 'car') carOpen(); }, 50);
    },
    async help(view, arg) {
      viewTitle = 'Návod';
      view.innerHTML = '<div class="text-center py-5"><div class="spinner-border"></div></div>';
      if (!window.PlayerHelp) {
        try { await new Promise((res, rej) => { const s = document.createElement('script'); s.src = BASE + 'assets/js/help.js?v=' + encodeURIComponent(window.PLAYER_VERSION || ''); s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
        catch (e) { view.innerHTML = '<div class="empty"><i class="bi bi-question-circle"></i><p>Návod sa nepodarilo načítať (bez internetu?).</p></div>'; return; }
      }
      if (route.name !== 'help') return;
      window.PlayerHelp.render(view, arg, { BASE, esc, admin: !!USER.is_admin });
    },
  });
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-action]'), act = a && a.dataset.action;
    switch (act) {
      case 'fade-stop': fadeStop(); return;
      case 'ab-loop': abStep(); return;
      case 'ab-clear': abClear(); return;
      case 'tempo-open': openTempo(); return;
      case 'stage-open': stageOpen(); return;
      case 'car-open': carOpen(); return;
      case 'mini-player': miniOpen(); return;
      case 'alarm-test': alarmFire(false); return;
      case 'go-alarm': location.hash = '#alarm'; return;
      case 'go-party': navFromOverlay('#party'); return;
      case 'pod-add': { const url = await promptDlg('Adresa RSS kanála podcastu', 'https://', 'Pridať'); if (url && url !== 'https://') podAdd(url.trim()); return; }
      case 'pod-refresh': {
        P.toast('Kontrolujem nové epizódy…', 'secondary', 2000);
        try { const r = await P.api('podcast_refresh', a.dataset.id ? { id: +a.dataset.id } : {}, { noQueue: true }); POD.list = r.podcasts; P.toast(r.new ? `Nové epizódy: ${r.new}` : 'Žiadne nové epizódy', r.new ? 'success' : 'secondary'); if (r.errors && r.errors.length) P.toast(r.errors[0], 'warning', 6000); render(); }
        catch (er) { P.toast(er.message, 'danger'); }
        return;
      }
      case 'pod-del': {
        if (!POD.cur || !await confirmDlg('Zrušiť odber podcastu?', POD.cur.title + ' – epizódy a uložené pozície sa vymažú.', 'Zrušiť odber')) return;
        if (S.radio && S.radio.pod && S.radio.pid === POD.cur.id) stopRadio();
        await P.api('podcast_delete', { id: POD.cur.id }, { noQueue: true }); await loadPods(true); location.hash = '#podcasts'; return;
      }
      case 'pod-play-new': { const ep = POD.eps.find(x => !x.done) || POD.eps[0]; if (ep && POD.cur) playEpisode(ep, POD.cur); return; }
    }
    const pf = e.target.closest('[data-pod-found]');
    if (pf) { const s = POD.found[+pf.dataset.podFound]; if (s) { pf.disabled = true; podAdd(s.url); } return; }
    const pp = e.target.closest('[data-ep-play]');
    if (pp) {
      const ep = POD.eps[+pp.dataset.epPlay]; if (!ep || !POD.cur) return;
      if (S.radio && S.radio.pod && S.radio.ep.id === ep.id) toggle(); else playEpisode(ep, POD.cur);
      setTimeout(drawEpisodes, 100); return;
    }
    const pd = e.target.closest('[data-ep-done]');
    if (pd) {
      const ep = POD.eps[+pd.dataset.epDone]; if (!ep) return;
      ep.done = !ep.done; ep.pos = null;
      await P.api('episode_pos', { id: ep.id, pos: null, done: ep.done }, { noQueue: true }).catch(er => P.toast(er.message, 'danger'));
      drawEpisodes(); POD.list = null;
    }
  });
  audio.addEventListener('play', () => { if (route.name === 'podcast') drawEpisodes(); });
  audio.addEventListener('pause', () => { if (route.name === 'podcast') drawEpisodes(); });

  /** Doplnky volané z updateNowPlaying / updateStatus (definované až tu). */
  function npHooks() {
    miniUpdate(); stageRender();
    if (route.name === 'radio') drawRadioNow();
  }
  function statusHooks(set) {
    if (!TP) return;
    const tl = S.rate !== 1 || TP.semis ? tempoLabel() : '';
    $$('[data-st="tempo"]').forEach(b => { b.hidden = !tl; b.querySelector('b').textContent = tl; b.classList.toggle('on', !!tl); });
    const ab = AB.a !== null ? fmtTime(AB.a) + ' – ' + (AB.b === null ? '?' : fmtTime(AB.b)) : '';
    $$('[data-st="ab"]').forEach(b => { b.hidden = !ab; b.querySelector('b').textContent = ab; b.classList.toggle('on', !!ab); });
    const al = S.prefs.alarm && S.prefs.alarm.on && alarmNext() ? S.prefs.alarm.time : ALARM.snoozeAt ? 'odložený' : '';
    $$('[data-st="alarm"]').forEach(b => { b.hidden = !al; b.querySelector('b').textContent = al; b.classList.toggle('on', !!al); });
    const pt = PARTY.p ? (PARTY.reqs.length ? 'návrhy: ' + PARTY.reqs.length : 'beží') : '';
    $$('[data-st="party"]').forEach(b => { b.hidden = !pt; b.querySelector('b').textContent = pt; b.classList.toggle('on', !!PARTY.reqs.length); });
  }

  // Úvodná obrazovka: všetky hlavné stránky + konkrétny playlist + „posledná otvorená“.
  const START_PAGES = [
    ['Knižnica', [['library', 'Skladby'], ['albums', 'Albumy'], ['artists', 'Interpreti'], ['genres', 'Žánre'], ['favorites', 'Obľúbené'], ['recent', 'Nedávno hrané'], ['playlists', 'Playlisty'], ['books', 'Audioknihy'], ['year', 'Môj rok v hudbe']]],
    ['Počúvanie', [['radio', 'Rádiá'], ['podcasts', 'Podcasty'], ['queue', 'Fronta'], ['visualizer', 'Vizualizácia'], ['stage', 'Režim vystúpenia'], ['car', 'Režim do auta'], ['party', 'Párty pre hostí'], ['mix', 'Tempo a mix'], ['local', 'Zo zariadenia (bez nahrávania)'], ['offline', 'Offline']]],
    ['Ostatné', [['notes', 'Poznámky'], ['stats', 'Štatistiky'], ['alarm', 'Budík'], ['remote', 'Diaľkové ovládanie'], ['upload', 'Nahrať'], ['help', 'Návod'], ['last', 'Posledná otvorená stránka']]],
  ];
  function startViewOptions() {
    const cur = S.prefs.startView || 'library';
    const o = (v, t) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`;
    let h = START_PAGES.map(([g, items]) => `<optgroup label="${esc(g)}">${items.map(([v, t]) => o(v, t)).join('')}</optgroup>`).join('');
    const pls = (S.playlists || []).filter(p => !p.shared);
    if (pls.length) h += `<optgroup label="Konkrétny playlist">${pls.map(p => o('playlist/' + p.id, p.name)).join('')}</optgroup>`;
    return h;
  }
  // Každé otvorenie aplikácie (nové okno, obnovená karta, F5, PWA) začne na úvodnej obrazovke.
  function startHash() {
    let v = S.prefs.startView || 'library';
    if (v === 'last') { try { v = (localStorage.getItem('player.lastPage.' + USER.id) || '').replace(/^#/, ''); } catch (e) { v = ''; } }
    const m = /^playlist\/(\d+)$/.exec(v);
    if (m && !(S.playlists || []).some(p => p.id === +m[1])) return '';
    if (!v || v === 'library' || /^(settings|login)/.test(v)) return '';
    return '#' + v;
  }
  let searchT = null;
  $('#search').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(render, 150); });

  window.addEventListener('hashchange', () => { try { if (location.hash.length > 1) localStorage.setItem('player.lastPage.' + USER.id, location.hash); } catch (e) { /* ignore */ } parseHash(); closeCtx(); closeNowPlaying(true); render(); $('#view').scrollTop = 0; window.scrollTo(0, 0); });

  // ------------------------------------------------------------------ štart
  const topbar = $('.topbar');
  const setTopbarH = () => document.documentElement.style.setProperty('--pl-topbar-h', topbar.offsetHeight + 'px');
  // poznámky vpravo začínajú pod hornými pásmi (vizualizácia, ekvalizér), ktoré idú cez celú šírku
  let noteTopRaf = 0;
  const updNoteTop = () => {
    noteTopRaf = 0;
    const tb = topbar.getBoundingClientRect().bottom; let b = tb;
    ['now-dock', 'eq-dock'].forEach(id => { const el = document.getElementById(id); if (el && !el.hidden && el.offsetParent) b = Math.max(b, el.getBoundingClientRect().bottom); });
    document.documentElement.style.setProperty('--pl-note-top', Math.round(b + (b > tb + 1 ? 14 : 18)) + 'px');
  };
  const qNoteTop = () => { if (!noteTopRaf) noteTopRaf = requestAnimationFrame(updNoteTop); };
  window.addEventListener('scroll', qNoteTop, { passive: true });
  window.addEventListener('resize', qNoteTop);
  window.addEventListener('hashchange', () => setTimeout(qNoteTop, 50));
  if (window.ResizeObserver) { const ro = new ResizeObserver(qNoteTop); ['now-dock', 'eq-dock', 'view'].forEach(id => { const el = document.getElementById(id); if (el) ro.observe(el); }); }
  setTimeout(qNoteTop, 300);
  if (window.ResizeObserver) new ResizeObserver(setTopbarH).observe(topbar); else setTopbarH();

  (async function init() {
    parseHash();
    applyPrefs();
    const st = loadState();
    if (st) {
      audio.volume = typeof st.vol === 'number' ? st.vol : 1; audio.muted = !!st.muted;
      S.shuffle = !!st.shuffle; S.repeat = st.repeat || 'off'; S.rate = st.rate || 1; S.sort = st.sort || 'artist';
    }
    updateButtons();
    try { await OFF.scan(); } catch (e) { /* ignore */ }
    try { await loadAll(); } catch (e) { $('#view').innerHTML = `<div class="alert alert-danger m-3">${esc(e.message)}</div>`; return; }
    await LOCAL.init().catch(() => {});
    if (st && Array.isArray(st.queue) && S.prefs.resume) {
      S.queue = st.queue.filter(id => S.byId.has(id)); S.orig = (st.orig || st.queue).filter(id => S.byId.has(id)); S.context = st.context || ''; S.src = st.src || '';
      const curId = st.queue[st.qi];
      S.qi = S.queue.indexOf(curId);
      if (S.qi >= 0) playIndex(S.qi, false, st.pos || 0);
    }
    renderSidePlaylists();
    if (S.offerPasskey && P.webauthn.supported() && !location.hash) location.hash = '#settings';
    else if (startHash() && location.hash !== startHash()) { history.replaceState(history.state, '', startHash()); parseHash(); }
    render();
    updateNowPlaying();
    updateNetBadge();
    if (isOn() && OFF.pending()) OFF.flush();
    restoreUploads();
    scheduleAutoSync(4000);
    setTimeout(() => { if (OFF.refreshStale) OFF.refreshStale(S.tracks).catch(() => {}); }, 6000);
    loadAllNotes();
    applyRate();
    partyLoad();
    setTimeout(() => runTour(false), 1200);
  })();
})();
