/* Spoločné pomocné funkcie (API, WebAuthn, téma, PWA). */
(function () {
  'use strict';
  const BASE = window.PLAYER_BASE || '/';

  let queueHandler = null;
  /** Skutočný stav pripojenia nastaví offline modul (P.isOnline); dovtedy platí údaj prehliadača. */
  const isOnline = () => (window.Player && window.Player.isOnline ? window.Player.isOnline() : navigator.onLine);
  /** Bez internetu môže offline modul niektoré akcie odložiť na neskôr (vráti náhradnú odpoveď). */
  function setQueueHandler(fn) { queueHandler = fn; }
  async function api(action, data, opts = {}) {
    const init = { method: data === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers: {} };
    if (data !== undefined) {
      init.headers['X-CSRF-Token'] = window.PLAYER_CSRF || '';
      if (data instanceof FormData) {
        init.body = data;
      } else {
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(data);
      }
      if (queueHandler && !opts.noQueue && !isOnline()) {
        const q = queueHandler(action, data, null);
        if (q) return q;
      }
    }
    const qs = opts.query ? '&' + new URLSearchParams(opts.query).toString() : '';
    let res;
    try {
      res = await fetch(BASE + 'api.php?action=' + encodeURIComponent(action) + qs, init);
    } catch (e) {
      const err = new Error(isOnline() ? 'Server je nedostupný.' : 'Bez internetu – táto akcia nie je dostupná offline.');
      err.network = true;
      if (window.Player && window.Player.netFail) window.Player.netFail();
      if (data !== undefined && queueHandler && !opts.noQueue) { const q = queueHandler(action, data, err); if (q) return q; }
      throw err;
    }
    let json = null;
    try { json = await res.json(); } catch (e) { /* ignore */ }
    if (res.status === 401 && !opts.noRedirect) { if (window.PLAYER_ALLOW_LEAVE) window.PLAYER_ALLOW_LEAVE(); location.href = BASE + 'login.php'; }
    // citlivá akcia – server chce znova overiť heslo
    if (res.status === 403 && json && json.reauth && window.PLAYER_REAUTH && !opts.noReauth) {
      if (await window.PLAYER_REAUTH()) return api(action, data, { ...opts, noReauth: true });
      const err = new Error('Akcia zrušená – heslo nebolo overené.'); err.status = 403; throw err;
    }
    if (!res.ok || !json || json.error) {
      const err = new Error((json && json.error) || ('Chyba ' + res.status));
      err.status = res.status;
      if (res.status === 503 && json && json.offline) {
        err.network = true;
        if (data !== undefined && queueHandler && !opts.noQueue) { const q = queueHandler(action, data, err); if (q) return q; }
      }
      throw err;
    }
    return json;
  }

  const b64u = {
    enc(buf) {
      const bytes = new Uint8Array(buf);
      let s = '';
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    dec(str) {
      str = str.replace(/-/g, '+').replace(/_/g, '/');
      while (str.length % 4) str += '=';
      const bin = atob(str);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    }
  };

  const webauthn = {
    supported() {
      return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
    },
    async platformAvailable() {
      try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
    },
    async register(name) {
      const { publicKey } = await api('wa_register_options', {});
      publicKey.challenge = b64u.dec(publicKey.challenge);
      publicKey.user.id = b64u.dec(publicKey.user.id);
      publicKey.excludeCredentials = (publicKey.excludeCredentials || []).map(c => ({ ...c, id: b64u.dec(c.id) }));
      const cred = await navigator.credentials.create({ publicKey });
      return api('wa_register_verify', {
        name,
        id: cred.id,
        clientDataJSON: b64u.enc(cred.response.clientDataJSON),
        attestationObject: b64u.enc(cred.response.attestationObject)
      });
    },
    async login(username) {
      const { publicKey } = await api('wa_login_options', { username: username || '' }, { noRedirect: true });
      publicKey.challenge = b64u.dec(publicKey.challenge);
      publicKey.allowCredentials = (publicKey.allowCredentials || []).map(c => ({ ...c, id: b64u.dec(c.id) }));
      const cred = await navigator.credentials.get({ publicKey });
      return api('wa_login_verify', {
        id: cred.id,
        clientDataJSON: b64u.enc(cred.response.clientDataJSON),
        authenticatorData: b64u.enc(cred.response.authenticatorData),
        signature: b64u.enc(cred.response.signature),
        userHandle: cred.response.userHandle ? b64u.enc(cred.response.userHandle) : null
      }, { noRedirect: true });
    },
    friendlyError(e) {
      if (!e) return 'Neznáma chyba';
      if (e.name === 'NotAllowedError') return 'Overenie bolo zrušené alebo vypršal čas.';
      if (e.name === 'InvalidStateError') return 'Toto zariadenie už je zaregistrované.';
      if (e.name === 'SecurityError') return 'Odtlačok prsta funguje len cez HTTPS.';
      return e.message || String(e);
    }
  };

  function setTheme(t) { if (window.PLAYER_THEME) window.PLAYER_THEME.set(t); }
  function toggleTheme() {
    setTheme(document.documentElement.getAttribute('data-bs-theme') === 'light' ? 'dark' : 'light');
  }
  function markTheme() {
    const mode = window.PLAYER_THEME ? window.PLAYER_THEME.get() : 'auto';
    document.querySelectorAll('[data-set-theme]').forEach(b => {
      const on = b.dataset.setTheme === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-set-theme]');
    if (b) { setTheme(b.dataset.setTheme); }
  });
  document.addEventListener('player:theme', markTheme);
  document.addEventListener('DOMContentLoaded', markTheme);

  function toast(msg, type = 'dark', delay = 3500) {
    const box = document.getElementById('toasts');
    if (!box || !window.bootstrap) { console.log(msg); return; }
    const el = document.createElement('div');
    el.className = 'toast align-items-center border-0 text-bg-' + type;
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="d-flex"><div class="toast-body"></div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Zavrieť"></button></div>';
    el.querySelector('.toast-body').textContent = msg;
    box.appendChild(el);
    const t = new bootstrap.Toast(el, { delay });
    el.addEventListener('hidden.bs.toast', () => el.remove());
    t.show();
  }

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(BASE + 'sw.js', { scope: BASE }).catch(() => {});
    });
  }

  // Potvrdenie formulárov a „vybrať všetko“ (bez vložených onsubmit/onclick – kvôli Content-Security-Policy)
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (!(f instanceof HTMLFormElement)) return;
    if (f.dataset.confirm && !window.confirm(f.dataset.confirm)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (f.dataset.busy) {
      const b = f.querySelector('button[type="submit"], button:not([type])');
      if (b) setTimeout(() => { b.disabled = true; b.textContent = f.dataset.busy; }, 0);
    }
  });
  document.addEventListener('click', (e) => {
    const sa = e.target.closest('[data-select-all]');
    if (sa) { sa.select(); try { navigator.clipboard.writeText(sa.value); toast('Skopírované do schránky', 'success'); } catch (err) { /* ignore */ } }
    const cb = e.target.closest('[data-check-all]');
    if (cb) document.querySelectorAll(cb.dataset.checkAll).forEach(c => { c.checked = cb.checked; });
  });

  // PWA inštalácia
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    document.querySelectorAll('[data-pwa-install]').forEach(b => b.classList.remove('d-none'));
  });
  async function installPwa() {
    if (!deferredPrompt) return false;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    return true;
  }

  window.Player = { markTheme, BASE, api, setQueueHandler, b64u, webauthn, toast, setTheme, toggleTheme, installPwa, canInstall: () => !!deferredPrompt };
})();

// Dialóg otvorený nad iným dialógom (napr. potvrdenie v editore) musí byť navrchu aj so svojím pozadím.
document.addEventListener('show.bs.modal', (e) => {
  const open = document.querySelectorAll('.modal.show').length;
  e.target.style.zIndex = open ? String(1055 + open * 10) : '';
  if (open) setTimeout(() => { const bd = document.querySelectorAll('.modal-backdrop'); const last = bd[bd.length - 1]; if (last) { last.style.zIndex = String(1050 + open * 10); } }, 0);
});
document.addEventListener('hidden.bs.modal', () => { if (document.querySelector('.modal.show')) document.body.classList.add('modal-open'); });

// Informácia o cookies (len nevyhnutné – súhlas netreba, zobrazí sa raz).
(function () {
  let seen = false;
  try { seen = !!localStorage.getItem('player.cookieInfo'); } catch (e) { seen = true; }
  if (seen || document.body.classList.contains('cookie-body')) return;
  const show = () => {
    const base = window.PLAYER_BASE || '/';
    const el = document.createElement('div');
    el.className = 'cookie-note'; el.setAttribute('role', 'note');
    el.innerHTML = '<i class="bi bi-cookie"></i><div class="flex-grow-1">Používame len <b>nevyhnutné cookies</b> na prihlásenie a bezpečnosť. Žiadne sledovanie ani reklamy. <a href="' + base + 'cookies.php">Viac informácií</a></div><button type="button" class="btn btn-sm btn-primary">Rozumiem</button>';
    el.querySelector('button').addEventListener('click', () => { try { localStorage.setItem('player.cookieInfo', '1'); } catch (e) { /* ignore */ } el.remove(); });
    if (document.body.classList.contains('app-page')) document.body.appendChild(el); else document.body.insertBefore(el, document.body.firstChild);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();
