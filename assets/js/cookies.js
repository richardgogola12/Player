/* Stránka Súkromie a cookies: vymazanie údajov uložených v tomto prehliadači. */
(function () {
  'use strict';
  const b = document.getElementById('clear-local'); if (!b) return;
  b.addEventListener('click', async () => {
    if (!confirm('Vymazať nastavenia, cache a offline skladby v tomto prehliadači? Údaje na serveri ostanú.')) return;
    b.disabled = true;
    const out = document.getElementById('clear-out');
    const theme = (() => { try { return localStorage.getItem('player.theme'); } catch (e) { return null; } })();
    try { localStorage.clear(); sessionStorage.clear(); if (theme) localStorage.setItem('player.theme', theme); } catch (e) { /* ignore */ }
    try { if (window.caches) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); } } catch (e) { /* ignore */ }
    try {
      if (indexedDB.databases) { const dbs = await indexedDB.databases(); await Promise.all(dbs.filter(d => d.name).map(d => new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); }))); }
    } catch (e) { /* ignore */ }
    try { if (navigator.serviceWorker) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); } } catch (e) { /* ignore */ }
    out.textContent = '✔ Vymazané. Pri ďalšom otvorení sa aplikácia načíta nanovo.';
    out.className = 'small ms-2 text-success';
  });
})();
