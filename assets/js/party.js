/* Párty stránka pre hostí: vyhľadanie skladby a návrh hostiteľovi. */
(function () {
  'use strict';
  const box = document.querySelector('.party-wrap'); if (!box) return;
  const token = box.dataset.token;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return v; };
  // náhodný kľúč hosťa – podľa neho uvidí stav svojich návrhov (nie je to cookie)
  let key = ls('party.key');
  if (!key || !/^[a-z0-9]{16,40}$/.test(key)) { key = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 24); ls('party.key', key); }
  const guest = $('#party-guest');
  guest.value = ls('party.guest') || '';
  guest.addEventListener('change', () => ls('party.guest', guest.value.trim()));
  const url = (api, q = {}) => location.pathname + '?' + new URLSearchParams(Object.assign({ t: token, api }, q)).toString();
  let ended = false;
  async function call(api, q, body) {
    const res = await fetch(url(api, q), body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const j = await res.json().catch(() => ({}));
    if (j.ended) { ended = true; document.querySelector('.party-wrap').innerHTML = '<div class="text-center py-5"><i class="bi bi-balloon display-4 text-body-secondary"></i><h1 class="h4 mt-2">Párty už skončila</h1><p class="text-body-secondary">Ďakujeme, že ste boli s nami!</p></div>'; }
    if (!res.ok) throw new Error(j.error || 'Chyba ' + res.status);
    return j;
  }
  function toast(msg, ok = true) {
    let t = document.getElementById('party-toast');
    if (!t) { t = document.createElement('div'); t.id = 'party-toast'; t.className = 'party-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = 'party-toast show ' + (ok ? 'ok' : 'err');
    clearTimeout(t._h); t._h = setTimeout(() => { t.className = 'party-toast'; }, 3500);
  }
  let timer = null, seq = 0;
  async function search() {
    const q = $('#party-q').value.trim(), my = ++seq;
    try {
      const r = await call('search', { q });
      if (my !== seq) return;
      $('#party-results').innerHTML = r.tracks.length ? r.tracks.map(t => `<div class="list-group-item d-flex align-items-center gap-2">
        <div class="flex-grow-1 overflow-hidden"><div class="fw-semibold text-truncate">${esc(t.title)}</div><div class="small text-body-secondary text-truncate">${esc([t.artist, t.album].filter(Boolean).join(' · '))}${t.duration ? ' · ' + fmt(t.duration) : ''}</div></div>
        <button class="btn btn-sm btn-primary btn-pill" data-suggest="${t.id}"><i class="bi bi-hand-thumbs-up"></i> Navrhnúť</button></div>`).join('')
        : `<div class="list-group-item text-body-secondary small">${q.length >= 2 ? 'Nič sa nenašlo.' : 'Napíšte aspoň 2 písmená.'}</div>`;
      if (q.length < 2 && r.tracks.length) $('#party-results').insertAdjacentHTML('afterbegin', '<div class="list-group-item small text-body-secondary">Obľúbené skladby hostiteľa:</div>');
    } catch (e) { if (!ended) $('#party-results').innerHTML = `<div class="list-group-item text-danger small">${esc(e.message)}</div>`; }
  }
  $('#party-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 250); });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-suggest]'); if (!b) return;
    if (!guest.value.trim()) { guest.focus(); toast('Najprv napíšte svoje meno', false); return; }
    ls('party.guest', guest.value.trim());
    b.disabled = true;
    try {
      const r = await call('suggest', {}, { track: +b.dataset.suggest, guest: guest.value.trim(), key });
      b.innerHTML = '<i class="bi bi-check2"></i> Navrhnuté';
      toast(r.dupe ? 'Túto skladbu už niekto navrhol 👍' : 'Návrh odoslaný hostiteľovi 🎉');
      status();
    } catch (err) { b.disabled = false; toast(err.message, false); }
  });
  const ST = { 0: ['bi-hourglass-split', 'čaká na schválenie', 'text-body-secondary'], 1: ['bi-check-circle-fill', 'zaradená do hrania', 'text-success'], 2: ['bi-x-circle', 'tentoraz nie', 'text-danger'] };
  async function status() {
    if (ended) return;
    try {
      const r = await call('status', { k: key });
      $('#party-now').textContent = r.now || '–';
      $('#party-mine').innerHTML = r.mine.length ? r.mine.map(m => { const s = ST[m.status] || ST[0]; return `<div class="list-group-item d-flex gap-2 align-items-center"><i class="bi ${s[0]} ${s[2]}"></i><span class="flex-grow-1 text-truncate"><b>${esc(m.title)}</b> ${esc(m.artist)}</span><span class="${s[2]}">${s[1]}</span></div>`; }).join('')
        : '<div class="list-group-item text-body-secondary">Zatiaľ nič.</div>';
    } catch (e) { /* ignore */ }
  }
  search(); status();
  setInterval(() => { if (!document.hidden) status(); }, 8000);
})();
