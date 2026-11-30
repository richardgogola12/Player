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
  const coverUrl = (t) => t && t.cover ? `${BASE}cover.php?id=${t.id}&v=${t.cover}` : `${BASE}assets/icons/cover-default.svg`;
  const DEFAULT_COVER = `${BASE}assets/icons/cover-default.svg`;

  // ------------------------------------------------------------------ stav
  const S = {
    tracks: [], byId: new Map(), playlists: [], history: [], formats: {}, ffmpeg: false, maxUpload: 0,
    queue: [], orig: [], qi: -1, shuffle: false, repeat: 'off', context: '',
    countedPlay: false, sleepAt: 0, sleepEndOfTrack: false, sleepTimer: null, rate: 1,
    sort: 'artist', loaded: false
  };
  const audio = $('#audio');
  const STORE_KEY = 'player.state.' + USER.id;

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        queue: S.queue, orig: S.orig, qi: S.qi, pos: audio.currentTime || 0, vol: audio.volume, muted: audio.muted,
        shuffle: S.shuffle, repeat: S.repeat, context: S.context, rate: S.rate, sort: S.sort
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
    S.formats = state.formats; S.ffmpeg = state.ffmpeg; S.maxUpload = state.maxUpload; S.offerPasskey = state.offerPasskey;
    setTracks(tr.tracks);
    S.playlists = pl.playlists;
    S.loaded = true;
  }
  function setTracks(list) {
    S.tracks = list;
    S.byId = new Map(list.map(t => [t.id, t]));
  }
  async function reloadTracks() { setTracks((await P.api('tracks')).tracks); }
  async function reloadPlaylists() { S.playlists = (await P.api('playlists')).playlists; renderSidePlaylists(); }

  const T = (id) => S.byId.get(id);
  const current = () => T(S.queue[S.qi]);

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

  function playList(ids, start = 0, context = '') {
    ids = ids.filter(id => S.byId.has(id));
    if (!ids.length) return;
    S.orig = ids.slice();
    S.context = context;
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
    S.qi = i;
    const t = current();
    if (!t) return;
    S.countedPlay = false;
    audio.src = `${BASE}stream.php?id=${t.id}`;
    audio.playbackRate = S.rate;
    if (startAt) {
      audio.addEventListener('loadedmetadata', function once() { audio.currentTime = startAt; audio.removeEventListener('loadedmetadata', once); });
    }
    if (autoplay) {
      ensureEq();
      audio.play().catch(err => { if (err.name !== 'AbortError') P.toast('Prehrávanie zablokované – ťuknite na ▶', 'warning'); });
    }
    updateNowPlaying();
    saveState();
  }

  function toggle() {
    if (!current()) {
      const ids = visibleTrackIds();
      if (ids.length) playList(ids, 0, currentViewTitle());
      return;
    }
    if (audio.paused) { ensureEq(); audio.play().catch(() => {}); } else audio.pause();
  }

  function next(auto = false) {
    if (!S.queue.length) return;
    if (auto && S.repeat === 'one') { audio.currentTime = 0; audio.play(); return; }
    if (auto && S.sleepEndOfTrack) { S.sleepEndOfTrack = false; updateSleepLabel(); audio.pause(); return; }
    if (S.qi + 1 < S.queue.length) playIndex(S.qi + 1, true);
    else if (S.repeat === 'all' || !auto) {
      if (S.repeat === 'all' && S.shuffle) { S.queue = shuffled(S.orig); }
      if (S.repeat === 'all') playIndex(0, true);
      else if (!auto) P.toast('Koniec fronty');
    } else {
      audio.pause(); audio.currentTime = 0;
    }
  }

  function prev() {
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

  // ------------------------------------------------------------------ UI prehrávača
  function updateNowPlaying() {
    const t = current();
    const title = t ? t.title : 'Nič nehrá';
    const artist = t ? (t.artist || 'Neznámy interpret') + (t.album ? ' · ' + t.album : '') : 'Vyberte skladbu';
    $('#pb-title').textContent = title; $('#pb-artist').textContent = artist;
    $('#np-title').textContent = title; $('#np-artist').textContent = artist;
    const c = coverUrl(t);
    $('#pb-cover').src = c; $('#np-cover').src = c;
    $('#np-bg').style.backgroundImage = `url("${c}")`;
    $('#np-context').textContent = S.context ? 'Hrá z: ' + S.context : 'Práve hrá';
    document.title = t ? `${t.title} – ${t.artist || ''}` : 'Prehrávač';
    updateFav();
    $$('.track-row').forEach(r => r.classList.toggle('playing', t && +r.dataset.id === t.id));
    if ('mediaSession' in navigator && t) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: t.artist, album: t.album,
        artwork: [{ src: new URL(c, location.href).href, sizes: '600x600', type: t.cover ? 'image/jpeg' : 'image/svg+xml' }]
      });
    }
    if (t && !canPlay(t)) P.toast(`Formát ${t.format.toUpperCase()} tento prehliadač možno neprehrá.`, 'warning', 5000);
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
    $('#np-speed').textContent = S.rate + '×';
    document.body.classList.toggle('is-playing', !audio.paused);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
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

  audio.addEventListener('play', updateButtons);
  audio.addEventListener('pause', () => { updateButtons(); saveState(); });
  audio.addEventListener('volumechange', updateButtons);
  audio.addEventListener('timeupdate', () => {
    updateProgress();
    const t = current();
    if (t && !S.countedPlay && audio.currentTime > Math.min(30, (audio.duration || 60) / 2)) {
      S.countedPlay = true;
      t.plays++; t.last_played = new Date().toISOString();
      P.api('played', { id: t.id, duration: audio.duration || 0 }).catch(() => {});
    }
  });
  audio.addEventListener('loadedmetadata', () => {
    const t = current();
    if (t && !t.duration && isFinite(audio.duration)) t.duration = audio.duration;
    updateProgress();
  });
  audio.addEventListener('ended', () => next(true));
  audio.addEventListener('error', () => {
    const t = current();
    if (!t || !audio.src) return;
    P.toast(`Skladbu „${t.title}“ sa nepodarilo prehrať (${t.format.toUpperCase()}).`, 'danger', 5000);
    if (S.qi + 1 < S.queue.length) setTimeout(() => next(true), 800);
  });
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
      const d = audio.duration || 0;
      if (d) audio.currentTime = d * el.value / 1000;
      seeking = false;
    });
  }
  bindSeek($('#seek')); bindSeek($('#np-seek'));
  [$('#volume'), $('#np-volume')].forEach(el => el.addEventListener('input', () => {
    audio.volume = +el.value; audio.muted = audio.volume === 0; saveState();
  }));

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    const h = (a, f) => { try { ms.setActionHandler(a, f); } catch (e) { /* ignore */ } };
    h('play', () => audio.play()); h('pause', () => audio.pause());
    h('previoustrack', prev); h('nexttrack', () => next());
    h('seekbackward', (d) => { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); });
    h('seekforward', (d) => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10)); });
    h('seekto', (d) => { audio.currentTime = d.seekTime; });
  }

  // ------------------------------------------------------------------ ekvalizér
  const EQ_BANDS = [60, 230, 910, 3600, 14000];
  const EQ_PRESETS = {
    'Plochý': [0, 0, 0, 0, 0], 'Basy': [6, 4, 0, 0, 0], 'Výšky': [0, 0, 0, 3, 6], 'Vokály': [-2, 0, 4, 3, 0],
    'Rock': [4, 2, -2, 2, 4], 'Pop': [-1, 2, 4, 2, -1], 'Elektronika': [5, 3, 0, 2, 4], 'Klasika': [3, 1, -1, 1, 3], 'Akustika': [2, 1, 2, 2, 1]
  };
  const EQ = { ctx: null, filters: [], on: false, gains: [0, 0, 0, 0, 0] };
  try { Object.assign(EQ, JSON.parse(localStorage.getItem('player.eq') || '{}')); } catch (e) { /* ignore */ }
  function ensureEq() {
    if (!EQ.on) { applyEq(); return; }
    if (!EQ.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      EQ.ctx = new AC();
      const src = EQ.ctx.createMediaElementSource(audio);
      let node = src;
      EQ.filters = EQ_BANDS.map((f, i) => {
        const b = EQ.ctx.createBiquadFilter();
        b.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
        b.frequency.value = f; b.Q.value = 1;
        node.connect(b); node = b; return b;
      });
      node.connect(EQ.ctx.destination);
    }
    if (EQ.ctx.state === 'suspended') EQ.ctx.resume();
    applyEq();
  }
  function applyEq() {
    EQ.filters.forEach((f, i) => { f.gain.value = EQ.on ? EQ.gains[i] : 0; });
    try { localStorage.setItem('player.eq', JSON.stringify({ on: EQ.on, gains: EQ.gains })); } catch (e) { /* ignore */ }
  }
  function openEq() {
    const sel = $('#eq-preset');
    sel.innerHTML = '<option value="">Vlastné</option>' + Object.keys(EQ_PRESETS).map(n => `<option>${esc(n)}</option>`).join('');
    const match = Object.entries(EQ_PRESETS).find(([, g]) => g.every((v, i) => v === EQ.gains[i]));
    sel.value = match ? match[0] : '';
    $('#eq-on').checked = EQ.on;
    const labels = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '14 kHz'];
    $('#eq-bands').innerHTML = EQ_BANDS.map((f, i) => `<div class="eq-band"><output>${EQ.gains[i] > 0 ? '+' : ''}${EQ.gains[i]}</output>
      <input type="range" min="-12" max="12" step="1" value="${EQ.gains[i]}" data-band="${i}" aria-label="${labels[i]}"><small>${labels[i]}</small></div>`).join('');
    bootstrap.Modal.getOrCreateInstance('#modal-eq').show();
  }
  $('#eq-on').addEventListener('change', (e) => { EQ.on = e.target.checked; ensureEq(); });
  $('#eq-preset').addEventListener('change', (e) => {
    const g = EQ_PRESETS[e.target.value]; if (!g) return;
    EQ.gains = g.slice();
    $$('#eq-bands input').forEach((inp, i) => { inp.value = g[i]; inp.previousElementSibling.textContent = (g[i] > 0 ? '+' : '') + g[i]; });
    ensureEq();
  });
  $('#eq-bands').addEventListener('input', (e) => {
    const i = +e.target.dataset.band; if (isNaN(i)) return;
    EQ.gains[i] = +e.target.value;
    e.target.previousElementSibling.textContent = (EQ.gains[i] > 0 ? '+' : '') + EQ.gains[i];
    $('#eq-preset').value = '';
    ensureEq();
  });

  // ------------------------------------------------------------------ časovač vypnutia, rýchlosť
  function updateSleepLabel() {
    const el = $('#np-sleep');
    if (S.sleepEndOfTrack) el.textContent = '🌙 Zastaví sa po tejto skladbe';
    else if (S.sleepAt) el.textContent = '🌙 Zastaví sa o ' + fmtTime((S.sleepAt - Date.now()) / 1000);
    else el.textContent = '';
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
  function dialog({ title, text = '', input = null, ok = 'OK', danger = false, html = null }) {
    return new Promise(resolve => {
      dlgResolve = resolve;
      $('#dlg-title').textContent = title;
      if (html) $('#dlg-text').innerHTML = html; else $('#dlg-text').textContent = text;
      const inp = $('#dlg-input');
      inp.classList.toggle('d-none', input === null);
      inp.value = input || '';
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
  const choose = (title, options) => dialog({
    title, html: '<div class="list-group">' + options.map(([v, l]) => `<button type="button" class="list-group-item list-group-item-action" data-choice="${esc(v)}">${esc(l)}</button>`).join('') + '</div>'
  });

  // ------------------------------------------------------------------ kontextové menu skladby
  const ctxMenu = document.createElement('div');
  ctxMenu.className = 'ctx-menu dropdown-menu shadow';
  document.body.appendChild(ctxMenu);
  let ctxTrack = null, ctxOpts = {};
  function openCtx(btn, trackId, opts = {}) {
    ctxTrack = T(trackId); ctxOpts = opts;
    if (!ctxTrack) return;
    const items = [
      ['play-next', 'bi-arrow-return-right', 'Prehrať ako ďalšie'],
      ['queue', 'bi-list-ol', 'Pridať do fronty'],
      ['playlist', 'bi-plus-square', 'Pridať do playlistu'],
      ['fav', ctxTrack.fav ? 'bi-heart-fill' : 'bi-heart', ctxTrack.fav ? 'Odobrať z obľúbených' : 'Pridať do obľúbených'],
      ['-'],
      ['artist', 'bi-person', 'Prejsť na interpreta'],
      ['album', 'bi-disc', 'Prejsť na album'],
      ['edit', 'bi-pencil', 'Upraviť údaje'],
      ['download', 'bi-download', 'Stiahnuť'],
      ['-'],
    ];
    if (opts.playlistId) items.push(['pl-remove', 'bi-x-circle', 'Odstrániť z playlistu']);
    items.push(['delete', 'bi-trash', 'Zmazať z knižnice', 'text-danger']);
    ctxMenu.innerHTML = `<div class="ctx-head text-truncate">${esc(ctxTrack.title)}</div>` + items.map(([cmd, icon, label, cls]) => cmd === '-'
      ? '<hr class="dropdown-divider">'
      : `<button class="dropdown-item ${cls || ''}" data-cmd="${cmd}"><i class="bi ${icon}"></i> ${label}</button>`).join('');
    ctxMenu.classList.add('show');
    const mobile = window.innerWidth < 768;
    ctxMenu.classList.toggle('sheet', mobile);
    if (!mobile) {
      const r = btn.getBoundingClientRect();
      const mh = ctxMenu.offsetHeight, mw = ctxMenu.offsetWidth;
      let top = r.bottom + 4; if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
      let left = r.right - mw; if (left < 8) left = 8;
      ctxMenu.style.top = top + 'px'; ctxMenu.style.left = left + 'px';
    } else { ctxMenu.style.top = ''; ctxMenu.style.left = ''; }
    document.body.classList.add('ctx-open');
  }
  function closeCtx() { ctxMenu.classList.remove('show'); document.body.classList.remove('ctx-open'); }
  document.addEventListener('click', (e) => { if (!e.target.closest('.ctx-menu') && !e.target.closest('[data-ctx]')) closeCtx(); }, true);
  window.addEventListener('scroll', closeCtx, true);
  ctxMenu.addEventListener('click', async (e) => {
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
      case 'download': location.href = `${BASE}stream.php?id=${t.id}&download=1`; break;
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
    t.fav = !t.fav;
    updateFav();
    $$(`.track-row[data-id="${t.id}"] .fav-btn`).forEach(b => { b.innerHTML = favIcon(t); b.classList.toggle('on', t.fav); });
    try { await P.api('favorite', { id: t.id, on: t.fav }); } catch (e) { t.fav = !t.fav; updateFav(); P.toast(e.message, 'danger'); }
    if (route.name === 'favorites') render();
  }

  // ------------------------------------------------------------------ playlist výber
  let pickIds = [];
  function pickPlaylist(ids) {
    pickIds = ids;
    $('#pl-pick').innerHTML = S.playlists.length ? S.playlists.map(p => `<button class="list-group-item list-group-item-action d-flex justify-content-between" data-pl="${p.id}">
      <span><i class="bi bi-music-note-list me-2"></i>${esc(p.name)}</span><span class="text-body-secondary small">${p.tracks.length}</span></button>`).join('')
      : '<div class="text-body-secondary small">Zatiaľ nemáte žiadny playlist.</div>';
    bootstrap.Modal.getOrCreateInstance('#modal-playlist').show();
  }
  $('#pl-pick').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pl]'); if (!b) return;
    const pl = S.playlists.find(p => p.id === +b.dataset.pl);
    const r = await P.api('playlist_add', { id: +b.dataset.pl, track_ids: pickIds });
    bootstrap.Modal.getInstance('#modal-playlist').hide();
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
  async function newPlaylist() {
    const name = await promptDlg('Nový playlist', '', 'Vytvoriť');
    if (!name) return;
    const r = await P.api('playlist_create', { name });
    await reloadPlaylists();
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
      default: return s.sort((a, b) => cmp(a.artist || '￿', b.artist || '￿') || cmp(a.album, b.album) || (a.track_no || 999) - (b.track_no || 999) || cmp(a.title, b.title));
    }
  }

  // ------------------------------------------------------------------ vykresľovanie zoznamov
  const favIcon = (t) => `<i class="bi ${t.fav ? 'bi-heart-fill' : 'bi-heart'}"></i>`;
  let listState = null;

  function trackRowHtml(t, i, opts) {
    const cur = current();
    const unsupported = !canPlay(t);
    return `<div class="track-row${cur && cur.id === t.id ? ' playing' : ''}" data-id="${t.id}" data-i="${i}" role="button" tabindex="0">
      <div class="tr-num">${opts.numbers ? (opts.numbers === 'track' ? (t.track_no || '–') : i + 1) : ''}<i class="bi bi-play-fill"></i><span class="eq-anim"><span></span><span></span><span></span></span></div>
      <img class="tr-cover" loading="lazy" src="${esc(coverUrl(t))}" alt="">
      <div class="tr-main"><div class="tr-title text-truncate">${esc(t.title)}${unsupported ? ' <span class="badge text-bg-warning" title="Prehliadač tento formát možno neprehrá">' + esc(t.format) + '</span>' : ''}</div>
        <div class="tr-sub text-truncate">${esc(t.artist || 'Neznámy interpret')}<span class="d-md-none">${t.album ? ' · ' + esc(t.album) : ''}</span></div></div>
      <div class="tr-album d-none d-md-block text-truncate">${esc(t.album)}</div>
      <button class="btn btn-icon fav-btn${t.fav ? ' on' : ''}" data-fav aria-label="Obľúbené">${favIcon(t)}</button>
      <div class="tr-dur">${t.duration ? fmtTime(t.duration) : ''}</div>
      ${opts.reorder ? `<div class="tr-move d-flex flex-column"><button class="btn btn-icon btn-xs" data-move="-1" aria-label="Posunúť hore"><i class="bi bi-chevron-up"></i></button><button class="btn btn-icon btn-xs" data-move="1" aria-label="Posunúť dole"><i class="bi bi-chevron-down"></i></button></div>` : ''}
      <button class="btn btn-icon" data-ctx aria-label="Možnosti"><i class="bi bi-three-dots-vertical"></i></button>
    </div>`;
  }

  /** Vykreslí zoznam skladieb s postupným načítavaním (pri tisíckach skladieb). */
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
    box.addEventListener('click', (e) => {
      const row = e.target.closest('.track-row'); if (!row) return;
      const id = +row.dataset.id, i = +row.dataset.i;
      if (e.target.closest('[data-ctx]')) { e.stopPropagation(); openCtx(e.target.closest('[data-ctx]'), id, { playlistId: opts.playlistId, index: i }); return; }
      if (e.target.closest('[data-fav]')) { toggleFav(T(id)); return; }
      const mv = e.target.closest('[data-move]');
      if (mv) { opts.onMove && opts.onMove(i, +mv.dataset.move); return; }
      if (opts.onPlay) { opts.onPlay(i); return; }
      const cur = current();
      if (cur && cur.id === id && S.context === opts.context) { toggle(); return; }
      playList(list.map(t => t.id), i, opts.context || '');
    });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('track-row')) e.target.click(); });
  }

  function headerHtml({ title, sub = '', cover = null, actions = '', kicker = '' }) {
    return `<div class="view-header${cover ? ' with-cover' : ''}">
      ${cover ? `<img class="vh-cover" src="${esc(cover)}" alt="">` : ''}
      <div class="vh-text">${kicker ? `<div class="vh-kicker">${esc(kicker)}</div>` : ''}<h1 class="vh-title">${esc(title)}</h1>${sub ? `<div class="vh-sub">${sub}</div>` : ''}
      <div class="vh-actions">${actions}</div></div></div>`;
  }
  const playBtns = (extra = '') => `<button class="btn btn-primary btn-pill" data-action="play-all"><i class="bi bi-play-fill"></i> Prehrať</button>
    <button class="btn btn-outline-secondary btn-pill" data-action="shuffle-all"><i class="bi bi-shuffle"></i> Náhodne</button>${extra}`;
  const summary = (list) => `${list.length} ${plural(list.length, 'skladba', 'skladby', 'skladieb')} · ${fmtLong(list.reduce((a, t) => a + (t.duration || 0), 0))}`;

  function gridHtml(items) {
    return `<div class="card-grid">${items.map(it => `<a class="media-card" href="${esc(it.href)}">
      <div class="mc-img${it.round ? ' round' : ''}"><img loading="lazy" src="${esc(it.img)}" alt=""><button class="mc-play" data-play-group="${esc(it.play)}" aria-label="Prehrať"><i class="bi bi-play-fill"></i></button></div>
      <div class="mc-title text-truncate">${esc(it.title)}</div><div class="mc-sub text-truncate">${esc(it.sub)}</div></a>`).join('')}</div>`;
  }

  // ------------------------------------------------------------------ router a pohľady
  const route = { name: '', arg: '' };
  let currentList = [];
  const visibleTrackIds = () => currentList.map(t => t.id);
  let viewTitle = '';
  const currentViewTitle = () => viewTitle;

  function parseHash() {
    const h = decodeURIComponent(location.hash.replace(/^#/, ''));
    const [name, ...rest] = h.split('/');
    route.name = name || 'library'; route.arg = rest.join('/');
  }

  function setActiveNav() {
    const map = { artist: 'artists', album: 'albums', genre: 'genres', playlist: 'playlists' };
    const n = map[route.name] || route.name;
    $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === n));
    $$('#side-playlists [data-pl-link]').forEach(a => a.classList.toggle('active', route.name === 'playlist' && a.dataset.plLink === route.arg));
  }

  function renderSidePlaylists() {
    const box = $('#side-playlists');
    if (!box) return;
    box.innerHTML = S.playlists.map(p => `<a class="nav-link text-truncate" data-pl-link="${p.id}" href="#playlist/${p.id}"><i class="bi bi-music-note-list"></i> ${esc(p.name)}</a>`).join('')
      || '<div class="small text-body-secondary px-3">Zatiaľ žiadne playlisty</div>';
    setActiveNav();
  }

  function render() {
    if (!S.loaded) return;
    const view = $('#view');
    const q = $('#search').value.trim();
    currentList = [];
    if (q && !['upload', 'settings', 'queue', 'more'].includes(route.name)) { renderSearch(view, q); setActiveNav(); return; }
    const fn = VIEWS[route.name] || VIEWS.library;
    fn(view, route.arg);
    setActiveNav();
  }

  const libEmpty = `<div class="empty"><i class="bi bi-music-note-beamed"></i><h2 class="h5">Vaša knižnica je prázdna</h2>
    <p>Nahrajte svoje skladby a začnite počúvať.</p><a class="btn btn-primary btn-pill" href="#upload"><i class="bi bi-cloud-arrow-up"></i> Nahrať hudbu</a></div>`;

  const VIEWS = {
    library(view) {
      viewTitle = 'Všetky skladby';
      currentList = sortTracks(S.tracks, S.sort);
      const sorts = { artist: 'Interpret', title: 'Názov', album: 'Album', added: 'Naposledy pridané', plays: 'Najhranejšie', duration: 'Dĺžka', year: 'Rok' };
      view.innerHTML = headerHtml({ title: 'Skladby', sub: summary(S.tracks), actions: S.tracks.length ? playBtns(`
        <select class="form-select form-select-sm w-auto ms-auto" id="sort" aria-label="Zoradiť">${Object.entries(sorts).map(([k, v]) => `<option value="${k}"${k === S.sort ? ' selected' : ''}>${v}</option>`).join('')}</select>`) : '' })
        + '<div id="list"></div>';
      trackList($('#list', view), currentList, { context: 'Knižnica', empty: libEmpty });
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
        actions: playBtns(`<button class="btn btn-outline-secondary btn-pill" data-action="add-all-playlist"><i class="bi bi-plus-square"></i> Do playlistu</button>`) })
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
      view.innerHTML = headerHtml({ title: 'Obľúbené', sub: summary(list), actions: list.length ? playBtns() : '' }) + '<div id="list"></div>';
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
      view.innerHTML = headerHtml({ title: 'Nedávno hrané', sub: summary(list), actions: list.length ? playBtns(`<button class="btn btn-outline-danger btn-pill ms-auto" data-action="clear-history"><i class="bi bi-trash"></i> Vymazať históriu</button>`) : '' })
        + (top.length ? '<h2 class="section-title">Najhranejšie</h2><div id="top"></div>' : '') + '<h2 class="section-title">História</h2><div id="list"></div>';
      if (top.length) trackList($('#top', view), top, { context: 'Najhranejšie', numbers: true });
      trackList($('#list', view), list, { context: 'Nedávno hrané', empty: '<div class="empty"><i class="bi bi-clock-history"></i><p>Zatiaľ ste nič nepočúvali.</p></div>' });
    },
    playlists(view) {
      viewTitle = 'Playlisty';
      view.innerHTML = headerHtml({ title: 'Playlisty', sub: `${S.playlists.length} ${plural(S.playlists.length, 'playlist', 'playlisty', 'playlistov')}`,
        actions: '<button class="btn btn-primary btn-pill" data-action="new-playlist"><i class="bi bi-plus-lg"></i> Nový playlist</button>' })
        + (S.playlists.length ? gridHtml(S.playlists.map(p => {
          const first = p.tracks.map(T).find(t => t && t.cover) || T(p.tracks[0]);
          return { href: '#playlist/' + p.id, img: first ? coverUrl(first) : DEFAULT_COVER, title: p.name, sub: `${p.tracks.length} ${plural(p.tracks.length, 'skladba', 'skladby', 'skladieb')}`, play: 'playlist:' + p.id };
        })) : '<div class="empty"><i class="bi bi-collection-play"></i><p>Vytvorte si prvý playlist.</p></div>');
    },
    playlist(view, id) {
      const pl = S.playlists.find(p => p.id === +id);
      if (!pl) { view.innerHTML = '<div class="empty">Playlist neexistuje.</div>'; return; }
      const list = pl.tracks.map(T).filter(Boolean);
      viewTitle = pl.name; currentList = list;
      const first = list.find(t => t.cover) || list[0];
      view.innerHTML = headerHtml({ kicker: 'Playlist', title: pl.name, sub: summary(list), cover: first ? coverUrl(first) : DEFAULT_COVER,
        actions: (list.length ? playBtns() : '') + `<div class="dropdown d-inline-block"><button class="btn btn-outline-secondary btn-pill" data-bs-toggle="dropdown" aria-label="Možnosti"><i class="bi bi-three-dots"></i></button>
          <ul class="dropdown-menu shadow"><li><button class="dropdown-item" data-action="pl-rename" data-id="${pl.id}"><i class="bi bi-pencil"></i> Premenovať</button></li>
          <li><button class="dropdown-item" data-action="pl-queue" data-id="${pl.id}"><i class="bi bi-list-ol"></i> Pridať do fronty</button></li>
          <li><button class="dropdown-item text-danger" data-action="pl-delete" data-id="${pl.id}"><i class="bi bi-trash"></i> Zmazať playlist</button></li></ul></div>` })
        + '<div id="list"></div>';
      trackList($('#list', view), list, {
        context: pl.name, numbers: true, reorder: true, playlistId: pl.id,
        empty: '<div class="empty"><p>Playlist je prázdny. Skladby pridáte cez menu <i class="bi bi-three-dots-vertical"></i> pri skladbe.</p></div>',
        onMove: async (i, dir) => {
          const j = i + dir; if (j < 0 || j >= pl.tracks.length) return;
          [pl.tracks[i], pl.tracks[j]] = [pl.tracks[j], pl.tracks[i]];
          render();
          await P.api('playlist_set', { id: pl.id, track_ids: pl.tracks }).catch(e => P.toast(e.message, 'danger'));
        }
      });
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
        reorder: true, numbers: true,
        empty: '<div class="empty"><p>Fronta je prázdna. Pridajte skladby cez „Pridať do fronty“.</p></div>',
        onPlay: (i) => playIndex(S.qi + 1 + i),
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
    upload(view) { renderUpload(view); },
    settings(view) { renderSettings(view); },
    more(view) {
      viewTitle = 'Viac';
      const links = [['#artists', 'bi-person-video2', 'Interpreti'], ['#genres', 'bi-tags', 'Žánre'], ['#favorites', 'bi-heart', 'Obľúbené'],
        ['#recent', 'bi-clock-history', 'Nedávno hrané'], ['#queue', 'bi-list-ol', 'Fronta'], ['#settings', 'bi-gear', 'Nastavenia']];
      if (USER.is_admin) links.push([BASE + 'admin.php', 'bi-shield-lock', 'Administrácia']);
      view.innerHTML = headerHtml({ title: 'Viac' }) + '<div class="list-group list-group-flush more-list">' +
        links.map(([h, i, l]) => `<a class="list-group-item list-group-item-action" href="${h}"><i class="bi ${i}"></i> ${l}</a>`).join('') + '</div>';
    }
  };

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
    return [[], ''];
  }

  // ------------------------------------------------------------------ upload
  function renderUpload(view) {
    viewTitle = 'Nahrať hudbu';
    const fm = S.formats;
    const native = Object.keys(fm).filter(k => fm[k].native);
    const other = Object.keys(fm).filter(k => !fm[k].native);
    view.innerHTML = headerHtml({ title: 'Nahrať hudbu', sub: `Max. veľkosť súboru: ${fmtBytes(S.maxUpload)}` }) + `
      <label class="drop-zone" id="drop">
        <input type="file" id="file-input" multiple accept="audio/*,${Object.keys(fm).map(e => '.' + e).join(',')}" hidden>
        <i class="bi bi-cloud-arrow-up"></i>
        <div class="fs-5 fw-semibold">Pretiahnite sem súbory alebo kliknite</div>
        <div class="text-body-secondary small">Názov, interpret, album a obal sa načítajú automaticky z tagov (ID3, Vorbis, MP4).</div>
      </label>
      <div class="d-flex gap-2 flex-wrap my-3">
        <button class="btn btn-outline-secondary btn-pill" id="pick-folder"><i class="bi bi-folder2-open"></i> Nahrať celý priečinok</button>
        <input type="file" id="folder-input" webkitdirectory multiple hidden>
      </div>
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
    input.addEventListener('change', () => { queueUploads([...input.files]); input.value = ''; });
    $('#pick-folder', view).addEventListener('click', () => $('#folder-input', view).click());
    $('#folder-input', view).addEventListener('change', (e) => { queueUploads([...e.target.files]); e.target.value = ''; });
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => queueUploads([...e.dataTransfer.files]));
    drawUploads();
  }

  const uploads = [];
  let uploadsRunning = 0;
  function queueUploads(files) {
    const exts = Object.keys(S.formats);
    files.forEach(f => {
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (!exts.includes(ext)) { if (!/^(jpe?g|png|txt|nfo|m3u8?|cue|log|ini|db)$/i.test(ext)) P.toast(`Preskakujem ${f.name} – nepodporovaný formát`, 'warning'); return; }
      const item = { file: f, ext, status: 'čaká', progress: 0, error: null, warn: null };
      if (f.size > S.maxUpload) { item.status = 'chyba'; item.error = 'Príliš veľký súbor (' + fmtBytes(f.size) + ')'; }
      else if (!S.formats[ext].native && !S.ffmpeg) item.warn = 'Tento formát prehliadač možno neprehrá.';
      uploads.push(item);
    });
    drawUploads();
    pumpUploads();
  }
  function drawUploads() {
    const box = $('#upload-list'); if (!box) return;
    if (!uploads.length) { box.innerHTML = ''; return; }
    const done = uploads.filter(u => u.status === 'hotovo').length;
    box.innerHTML = `<div class="d-flex justify-content-between align-items-center mb-2"><strong>Nahrané ${done} / ${uploads.length}</strong>
      <button class="btn btn-sm btn-link" id="clear-uploads">Vyčistiť zoznam</button></div>` + uploads.map((u, i) => `
      <div class="upload-item ${u.status === 'chyba' ? 'err' : u.status === 'hotovo' ? 'ok' : ''}">
        <div class="d-flex justify-content-between gap-2"><span class="text-truncate">${esc(u.title || u.file.name)}</span><small class="text-nowrap">${esc(u.status)}</small></div>
        ${u.error ? `<small class="text-danger">${esc(u.error)}</small>` : u.warn ? `<small class="text-warning">${esc(u.warn)}</small>` : ''}
        <div class="progress mt-1" style="height:4px"><div class="progress-bar" style="width:${u.progress}%"></div></div></div>`).join('');
    $('#clear-uploads').onclick = () => { for (let i = uploads.length - 1; i >= 0; i--) if (!['nahráva sa', 'čítam tagy'].includes(uploads[i].status)) uploads.splice(i, 1); drawUploads(); };
  }
  function pumpUploads() {
    while (uploadsRunning < 2) {
      const item = uploads.find(u => u.status === 'čaká');
      if (!item) break;
      uploadsRunning++;
      uploadOne(item).finally(() => { uploadsRunning--; drawUploads(); pumpUploads(); if (!uploads.some(u => u.status === 'čaká' || u.status === 'nahráva sa')) render(); });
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
    const fields = { title: tags.title, artist: tags.artist, album: tags.album, genre: tags.genre, year: String(tags.year || '').slice(0, 4), track_no: tn, duration };
    Object.entries(fields).forEach(([k, v]) => { if (v) fd.append(k, typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : v); });
    if (tags.title) item.title = (tags.artist ? tags.artist + ' – ' : '') + tags.title;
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
        xhr.onerror = () => reject(new Error('Chyba siete'));
        xhr.send(fd);
      });
      S.tracks.push(res.track); S.byId.set(res.track.id, res.track);
      item.status = 'hotovo'; item.progress = 100; item.title = (res.track.artist ? res.track.artist + ' – ' : '') + res.track.title;
    } catch (e) {
      item.status = 'chyba'; item.error = e.message;
    }
  }

  // ------------------------------------------------------------------ nastavenia
  async function renderSettings(view) {
    viewTitle = 'Nastavenia';
    const totalSize = S.tracks.reduce((a, t) => a + t.size, 0), totalDur = S.tracks.reduce((a, t) => a + (t.duration || 0), 0);
    const theme = document.documentElement.getAttribute('data-bs-theme');
    view.innerHTML = headerHtml({ title: 'Nastavenia', sub: esc(USER.username) }) + `
      <div class="row g-3">
        <div class="col-lg-6">
          <div class="card h-100"><div class="card-body">
            <h2 class="h5"><i class="bi bi-fingerprint"></i> Prihlásenie odtlačkom prsta</h2>
            <p class="small text-body-secondary">Používa passkeys (WebAuthn): odtlačok prsta, Face ID, Windows Hello alebo bezpečnostný kľúč. Funguje len cez HTTPS.</p>
            ${S.offerPasskey ? '<div class="alert alert-info small py-2">Účet je vytvorený 🎉 Pridajte si teraz odtlačok prsta, nabudúce sa prihlásite jedným dotykom.</div>' : ''}
            <div id="wa-msg"></div>
            <div class="input-group mb-3"><input class="form-control" id="wa-name" placeholder="Názov zariadenia" value="${esc(guessDevice())}"><button class="btn btn-primary" id="wa-add"><i class="bi bi-plus-lg"></i> Pridať</button></div>
            <ul class="list-group" id="wa-list"><li class="list-group-item text-body-secondary small">Načítavam…</li></ul>
          </div></div>
        </div>
        <div class="col-lg-6">
          <div class="card mb-3"><div class="card-body">
            <h2 class="h5"><i class="bi bi-palette"></i> Vzhľad</h2>
            <div class="btn-group" role="group">
              <button class="btn btn-outline-secondary${theme === 'dark' ? ' active' : ''}" data-theme="dark"><i class="bi bi-moon"></i> Tmavý</button>
              <button class="btn btn-outline-secondary${theme === 'light' ? ' active' : ''}" data-theme="light"><i class="bi bi-sun"></i> Svetlý</button>
            </div>
            <button class="btn btn-outline-primary ms-2 ${P.canInstall() ? '' : 'd-none'}" data-pwa-install data-action="install"><i class="bi bi-download"></i> Nainštalovať aplikáciu</button>
          </div></div>
          <div class="card mb-3"><div class="card-body">
            <h2 class="h5"><i class="bi bi-key"></i> Zmena hesla</h2>
            <form id="pw-form" class="vstack gap-2">
              <input type="text" autocomplete="username" value="${esc(USER.username)}" hidden>
              <input class="form-control" type="password" name="current" placeholder="Aktuálne heslo" autocomplete="current-password" required>
              <input class="form-control" type="password" name="new" placeholder="Nové heslo (min. 8 znakov)" minlength="8" autocomplete="new-password" required>
              <button class="btn btn-outline-primary align-self-start">Zmeniť heslo</button>
            </form>
          </div></div>
          <div class="card"><div class="card-body">
            <h2 class="h5"><i class="bi bi-bar-chart"></i> Knižnica</h2>
            <p class="mb-2">${S.tracks.length} ${plural(S.tracks.length, 'skladba', 'skladby', 'skladieb')} · ${fmtBytes(totalSize)} · ${fmtLong(totalDur)} hudby · ${S.playlists.length} ${plural(S.playlists.length, 'playlist', 'playlisty', 'playlistov')}</p>
            <button class="btn btn-sm btn-outline-danger" data-action="clear-history"><i class="bi bi-clock-history"></i> Vymazať históriu počúvania</button>
          </div></div>
        </div>
        <div class="col-12"><div class="card"><div class="card-body small">
          <h2 class="h5"><i class="bi bi-keyboard"></i> Klávesové skratky</h2>
          <div class="shortcuts"><span><kbd>Medzerník</kbd> prehrať/pauza</span><span><kbd>N</kbd> / <kbd>Shift</kbd>+<kbd>→</kbd> ďalšia</span><span><kbd>P</kbd> / <kbd>Shift</kbd>+<kbd>←</kbd> predchádzajúca</span>
          <span><kbd>←</kbd> <kbd>→</kbd> pretáčanie ±10 s</span><span><kbd>↑</kbd> <kbd>↓</kbd> hlasitosť</span><span><kbd>M</kbd> stlmiť</span><span><kbd>S</kbd> náhodne</span><span><kbd>R</kbd> opakovanie</span><span><kbd>F</kbd> obľúbené</span><span><kbd>/</kbd> hľadať</span></div>
        </div></div></div>
      </div>`;
    $$('[data-theme]', view).forEach(b => b.addEventListener('click', () => { P.setTheme(b.dataset.theme); render(); }));
    $('#pw-form', view).addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await P.api('change_password', { current: e.target.current.value, new: e.target.new.value }); e.target.reset(); P.toast('Heslo zmenené', 'success'); }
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
  }
  async function loadKeys(view) {
    const box = $('#wa-list', view); if (!box) return;
    const { keys } = await P.api('wa_list');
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

  // ------------------------------------------------------------------ globálne akcie
  function openNowPlaying() { $('#now-playing').classList.add('open'); $('#now-playing').setAttribute('aria-hidden', 'false'); document.body.classList.add('np-open'); }
  function closeNowPlaying() { $('#now-playing').classList.remove('open'); $('#now-playing').setAttribute('aria-hidden', 'true'); document.body.classList.remove('np-open'); }

  document.addEventListener('click', async (e) => {
    const pg = e.target.closest('[data-play-group]');
    if (pg) {
      e.preventDefault(); e.stopPropagation();
      const [list, name] = groupTracks(pg.dataset.playGroup);
      playList(list.map(t => t.id), 0, name);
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
        case 'mute': audio.muted = !audio.muted; if (!audio.muted && audio.volume === 0) audio.volume = 0.5; saveState(); break;
        case 'fav-current': toggleFav(current()); break;
        case 'open-now-playing': if (!e.target.closest('button')) openNowPlaying(); break;
        case 'close-now-playing': closeNowPlaying(); break;
        case 'go-queue': closeNowPlaying(); location.hash = '#queue'; break;
        case 'speed': cycleSpeed(); break;
        case 'sleep-timer': sleepTimer(); break;
        case 'equalizer': openEq(); break;
        case 'np-add-playlist': if (current()) pickPlaylist([current().id]); break;
        case 'np-edit': if (current()) editTrack(current()); break;
        case 'np-download': if (current()) location.href = `${BASE}stream.php?id=${current().id}&download=1`; break;
        case 'play-all': playList(visibleTrackIds(), 0, viewTitle); break;
        case 'shuffle-all': {
          const ids = visibleTrackIds(); if (!ids.length) break;
          if (!S.shuffle) { S.shuffle = true; updateButtons(); }
          playList(ids, Math.floor(Math.random() * ids.length), viewTitle); break;
        }
        case 'add-all-playlist': pickPlaylist(visibleTrackIds()); break;
        case 'new-playlist': newPlaylist(); break;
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

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) {
      if (e.key === 'Escape' && e.target.id === 'search') { e.target.value = ''; e.target.blur(); render(); }
      return;
    }
    if (document.querySelector('.modal.show')) return;
    const k = e.key;
    if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
    else if (k === 'n' || (k === 'ArrowRight' && e.shiftKey)) next();
    else if (k === 'p' || (k === 'ArrowLeft' && e.shiftKey)) prev();
    else if (k === 'ArrowRight') audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10);
    else if (k === 'ArrowLeft') audio.currentTime = Math.max(0, audio.currentTime - 10);
    else if (k === 'ArrowUp') { e.preventDefault(); audio.muted = false; audio.volume = Math.min(1, audio.volume + 0.05); saveState(); }
    else if (k === 'ArrowDown') { e.preventDefault(); audio.volume = Math.max(0, audio.volume - 0.05); saveState(); }
    else if (k === 'm') audio.muted = !audio.muted;
    else if (k === 's') setShuffle(!S.shuffle);
    else if (k === 'r') cycleRepeat();
    else if (k === 'f') toggleFav(current());
    else if (k === '/') { e.preventDefault(); $('#search').focus(); }
    else if (k === 'Escape') { closeNowPlaying(); closeCtx(); }
  });

  let searchT = null;
  $('#search').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(render, 150); });

  window.addEventListener('hashchange', () => { parseHash(); closeCtx(); closeNowPlaying(); render(); $('#view').scrollTop = 0; window.scrollTo(0, 0); });

  // ------------------------------------------------------------------ štart
  (async function init() {
    parseHash();
    const st = loadState();
    if (st) {
      audio.volume = typeof st.vol === 'number' ? st.vol : 1; audio.muted = !!st.muted;
      S.shuffle = !!st.shuffle; S.repeat = st.repeat || 'off'; S.rate = st.rate || 1; S.sort = st.sort || 'artist';
    }
    updateButtons();
    try { await loadAll(); } catch (e) { $('#view').innerHTML = `<div class="alert alert-danger m-3">${esc(e.message)}</div>`; return; }
    if (st && Array.isArray(st.queue)) {
      S.queue = st.queue.filter(id => S.byId.has(id)); S.orig = (st.orig || st.queue).filter(id => S.byId.has(id)); S.context = st.context || '';
      const curId = st.queue[st.qi];
      S.qi = S.queue.indexOf(curId);
      if (S.qi >= 0) playIndex(S.qi, false, st.pos || 0);
    }
    renderSidePlaylists();
    if (S.offerPasskey && P.webauthn.supported() && !location.hash) location.hash = '#settings';
    render();
    updateNowPlaying();
  })();
})();
