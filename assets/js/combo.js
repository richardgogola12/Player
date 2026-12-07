/*
 * Vyhľadávacie rozbaľovacie zoznamy (ako Select2, bez jQuery).
 * Každý <select class="form-select"> sa automaticky nahradí tlačidlom s vlastným zoznamom:
 * vyhľadávanie bez diakritiky, šípky, Enter, Esc, skupiny (optgroup), zakázané položky.
 * Pôvodný <select> zostáva v stránke (skrytý) – hodnota, udalosti change/input aj odosielanie formulára fungujú ako predtým.
 * Výnimky: atribút data-native, multiple, size > 1.
 */
(function () {
  'use strict';
  if (window.PlayerCombo) return;
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const escH = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SEARCH_MIN = 6; // od koľkých položiek sa zobrazí vyhľadávanie
  let openCx = null, uid = 0;

  function eligible(sel) {
    return sel instanceof HTMLSelectElement && !sel._cbx && !sel.multiple && !(sel.size > 1)
      && !sel.hasAttribute('data-native') && sel.classList.contains('form-select');
  }

  function enhance(sel) {
    if (!eligible(sel)) return;
    const id = 'cbx' + (++uid);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cbx ' + sel.className.replace(/\bcbx-native\b/g, '').trim();
    btn.setAttribute('role', 'combobox');
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', id + '-list');
    const lab = sel.getAttribute('aria-label') || (sel.labels && sel.labels[0] ? sel.labels[0].textContent.trim() : '');
    if (lab) btn.setAttribute('aria-label', lab);
    if (sel.title) btn.title = sel.title;
    btn.innerHTML = '<span class="cbx-text"></span>';
    sel.classList.add('cbx-native');
    sel.tabIndex = -1;
    sel.setAttribute('aria-hidden', 'true');
    sel.insertAdjacentElement('afterend', btn);
    const cx = { sel, btn, id, sync: () => sync(cx) };
    sel._cbx = cx; btn._cbx = cx;
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (openCx === cx) close(); else open(cx); });
    btn.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['ArrowDown', 'ArrowUp', 'Enter', ' ', 'F4'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); open(cx); return; }
      if (e.key.length === 1 && /\S/.test(e.key)) { e.preventDefault(); e.stopPropagation(); open(cx, e.key); }
    });
    // zmena možností alebo atribútov <select>
    new MutationObserver(() => sync(cx)).observe(sel, { childList: true, subtree: true, attributes: true, characterData: true, attributeFilter: ['disabled', 'hidden', 'class', 'style', 'label', 'selected'] });
    sel.addEventListener('change', () => sync(cx));
    sync(cx);
  }

  function sync(cx) {
    const { sel, btn } = cx;
    if (!sel.isConnected) { btn.remove(); return; }
    const o = sel.options[sel.selectedIndex];
    btn.querySelector('.cbx-text').textContent = o ? (o.label || o.textContent) : '';
    btn.disabled = sel.disabled;
    btn.hidden = sel.hidden;
    const cls = 'cbx ' + sel.className.replace(/\bcbx-native\b/g, '').trim();
    if (btn.className.replace(/\s*cbx-open/, '') !== cls) btn.className = cls + (openCx === cx ? ' cbx-open' : '');
    if (sel.style.display === 'none') btn.style.display = 'none'; else btn.style.removeProperty('display');
    if (openCx === cx) renderList(cx);
  }

  let panel = null, input = null, list = null, items = [], hi = -1;
  function ensurePanel() {
    if (panel) return;
    panel = document.createElement('div');
    panel.className = 'cbx-panel';
    panel.innerHTML = '<div class="cbx-search"><i class="bi bi-search"></i><input type="search" autocomplete="off" spellcheck="false" placeholder="Hľadať…" aria-label="Hľadať v zozname"></div><div class="cbx-list" role="listbox"></div>';
    input = panel.querySelector('input');
    list = panel.querySelector('.cbx-list');
    input.addEventListener('input', () => { renderList(openCx); });
    input.addEventListener('keydown', onKey);
    panel.addEventListener('keydown', (e) => { if (e.target !== input) onKey(e); });
    list.addEventListener('mousedown', (e) => e.preventDefault());
    list.addEventListener('click', (e) => { const it = e.target.closest('.cbx-opt'); if (it && !it.classList.contains('disabled')) choose(+it.dataset.i); });
    list.addEventListener('mousemove', (e) => { const it = e.target.closest('.cbx-opt'); if (it) setHi(items.findIndex(x => x.el === it), false); });
  }

  function onKey(e) {
    if (!openCx) return;
    e.stopPropagation();
    const move = (d) => {
      if (!items.length) return;
      let i = hi;
      for (let n = 0; n < items.length; n++) { i = (i + d + items.length) % items.length; if (!items[i].dis) break; }
      setHi(i, true);
    };
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'PageDown') { e.preventDefault(); for (let k = 0; k < 8; k++) move(1); }
    else if (e.key === 'PageUp') { e.preventDefault(); for (let k = 0; k < 8; k++) move(-1); }
    else if (e.key === 'Home' && e.target !== input) { e.preventDefault(); hi = -1; move(1); }
    else if (e.key === 'End' && e.target !== input) { e.preventDefault(); hi = 0; move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (hi >= 0 && items[hi] && !items[hi].dis) choose(items[hi].idx); }
    else if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'Tab') { close(true); }
  }

  function setHi(i, scroll) {
    if (items[hi]) items[hi].el.classList.remove('hi');
    hi = i;
    const it = items[hi];
    if (!it) return;
    it.el.classList.add('hi');
    input.setAttribute('aria-activedescendant', it.el.id);
    if (scroll) it.el.scrollIntoView({ block: 'nearest' });
  }

  function renderList(cx) {
    if (!cx) return;
    const sel = cx.sel, q = norm(input.value.trim());
    const out = []; items = [];
    let lastGroup = null, n = 0;
    Array.from(sel.options).forEach((o, idx) => {
      if (o.hidden) return;
      const text = o.label || o.textContent;
      if (q && !norm(text).includes(q) && !norm(o.value).includes(q)) return;
      const g = o.parentElement && o.parentElement.tagName === 'OPTGROUP' ? o.parentElement : null;
      if (g !== lastGroup) { lastGroup = g; if (g) out.push(`<div class="cbx-group">${escH(g.label)}</div>`); }
      let html = escH(text);
      if (q) {
        const nt = norm(text), at = nt.indexOf(q);
        if (at >= 0 && nt.length === text.length) html = escH(text.slice(0, at)) + '<mark>' + escH(text.slice(at, at + q.length)) + '</mark>' + escH(text.slice(at + q.length));
      }
      const dis = o.disabled || (g && g.disabled);
      out.push(`<div class="cbx-opt${idx === sel.selectedIndex ? ' sel' : ''}${dis ? ' disabled' : ''}${g ? ' in-group' : ''}" role="option" id="${cx.id}-o${idx}" data-i="${idx}" aria-selected="${idx === sel.selectedIndex}"${dis ? ' aria-disabled="true"' : ''}>${idx === sel.selectedIndex ? '<i class="bi bi-check2"></i>' : '<i></i>'}<span>${html}</span></div>`);
      n++;
    });
    list.innerHTML = n ? out.join('') : '<div class="cbx-empty">Nič sa nenašlo</div>';
    list.id = cx.id + '-list';
    items = Array.from(list.querySelectorAll('.cbx-opt')).map(el => ({ el, idx: +el.dataset.i, dis: el.classList.contains('disabled') }));
    hi = -1;
    let start = items.findIndex(x => x.idx === sel.selectedIndex);
    if (q || start < 0) start = items.findIndex(x => !x.dis);
    if (start >= 0) setHi(start, true);
  }

  function place(cx) {
    const r = cx.btn.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const w = Math.min(Math.max(r.width, 220), vw - 16);
    let left = Math.min(Math.max(8, r.left), vw - w - 8);
    panel.style.width = w + 'px';
    panel.style.left = left + 'px';
    const below = vh - r.bottom - 8, above = r.top - 8;
    const want = Math.min(360, panel.scrollHeight || 360);
    const up = below < Math.min(want, 220) && above > below;
    const maxH = Math.max(140, Math.min(360, up ? above - 4 : below - 4));
    panel.style.maxHeight = maxH + 'px';
    if (up) { panel.style.top = ''; panel.style.bottom = (vh - r.top + 4) + 'px'; panel.classList.add('up'); }
    else { panel.style.bottom = ''; panel.style.top = (r.bottom + 4) + 'px'; panel.classList.remove('up'); }
  }

  function open(cx, typed) {
    if (cx.btn.disabled) return;
    ensurePanel();
    if (openCx && openCx !== cx) close();
    openCx = cx;
    // v modálnom okne musí byť zoznam vnútri modalu, inak by mu Bootstrap bral fokus
    const host = cx.btn.closest('.modal, .offcanvas, dialog') || document.body;
    if (panel.parentElement !== host) host.appendChild(panel);
    const many = cx.sel.options.length >= SEARCH_MIN;
    panel.classList.toggle('no-search', !many && !typed);
    input.value = typed || '';
    panel.hidden = false;
    cx.btn.classList.add('cbx-open');
    cx.btn.setAttribute('aria-expanded', 'true');
    renderList(cx);
    place(cx);
    requestAnimationFrame(() => { if (openCx === cx) { place(cx); (panel.classList.contains('no-search') ? list : input).focus({ preventScroll: true }); } });
    list.tabIndex = -1;
  }

  function close(refocus) {
    if (!openCx) return;
    const cx = openCx; openCx = null;
    if (panel) panel.hidden = true;
    cx.btn.classList.remove('cbx-open');
    cx.btn.setAttribute('aria-expanded', 'false');
    if (refocus && cx.btn.isConnected) cx.btn.focus({ preventScroll: true });
  }

  function choose(idx) {
    const cx = openCx; if (!cx) return;
    const sel = cx.sel;
    close(true);
    if (sel.selectedIndex === idx) return;
    sel.selectedIndex = idx;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    sync(cx);
  }

  // programové nastavenie hodnoty (sel.value = …) sa hneď prejaví aj na tlačidle
  ['value', 'selectedIndex'].forEach(prop => {
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
    if (!d || !d.set) return;
    Object.defineProperty(HTMLSelectElement.prototype, prop, {
      configurable: true, enumerable: d.enumerable, get: d.get,
      set(v) { d.set.call(this, v); if (this._cbx) this._cbx.sync(); }
    });
  });
  document.addEventListener('reset', (e) => { setTimeout(() => e.target.querySelectorAll && e.target.querySelectorAll('select').forEach(s => s._cbx && s._cbx.sync()), 0); }, true);

  document.addEventListener('mousedown', (e) => { if (openCx && panel && !panel.contains(e.target) && !openCx.btn.contains(e.target)) close(); }, true);
  document.addEventListener('touchstart', (e) => { if (openCx && panel && !panel.contains(e.target) && !openCx.btn.contains(e.target)) close(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => { if (openCx) place(openCx); });
  document.addEventListener('scroll', (e) => { if (openCx && panel && !panel.contains(e.target)) { if (!openCx.btn.isConnected) close(); else place(openCx); } }, true);
  document.addEventListener('hide.bs.modal', () => close());
  document.addEventListener('hashchange', () => close());

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.tagName === 'SELECT') enhance(root);
    root.querySelectorAll('select.form-select').forEach(enhance);
  }
  let pending = new Set(), timer = 0;
  new MutationObserver((muts) => {
    muts.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) pending.add(n); }));
    if (pending.size && !timer) timer = requestAnimationFrame(() => { timer = 0; const l = [...pending]; pending = new Set(); l.forEach(scan); if (openCx && !openCx.btn.isConnected) close(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => scan(document)); else scan(document);

  window.PlayerCombo = { enhance, scan, close, isOpen: () => !!openCx };
})();
