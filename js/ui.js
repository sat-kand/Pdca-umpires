// Tiny DOM helpers. Everything is built with textContent, never innerHTML,
// so team names or notes can never inject markup.

// An error from not reaching the server (a request that got no answer, a dropped connection), as opposed to a real fault.
export const isNetworkError = e => /did not answer|failed to fetch|load failed|networkerror|network request failed|fetch failed|aborterror|timeouterror/i.test(String((e && e.message) || e || ''));

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  let deferredValue;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'value') deferredValue = v;           // set after <option>s exist
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'open') el[k] = true;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = kid => {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) kid.forEach(add);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  };
  kids.forEach(add);
  if (deferredValue !== undefined) el.value = deferredValue;
  return el;
}

// Replace a parent's children using the same rules as h() (arrays, null and false are fine).
export function setChildren(parent, ...kids) {
  const tmp = h('div', {}, ...kids);
  parent.replaceChildren(...tmp.childNodes);
}

export function toast(msg, kind = 'ok') {
  if (!msg) return;                                     // an error already handled (Reload after a clash): nothing to say
  let box = document.getElementById('toasts');
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h('div', { class: 'toast ' + kind }, msg);
  box.append(t);
  // In the top layer, so a message is never hidden behind an open window (like Add a Member); at the top of the screen then.
  const overModal = !!document.querySelector('dialog[open]');
  box.classList.toggle('over-modal', overModal);
  if (overModal) {
    // Only over an open window does it need the top layer; elsewhere a plain fixed box (Safari on iPhone stretched it to the full height).
    try { if (!box.hasAttribute('popover')) box.setAttribute('popover', 'manual'); if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); } catch { /* an older browser: the fixed box is enough */ }
  } else if (box.hasAttribute('popover')) { try { box.hidePopover(); } catch { /* not shown */ } box.removeAttribute('popover'); }
  setTimeout(() => { t.remove(); if (!box.children.length) try { box.hidePopover(); } catch { /* not shown */ } }, kind === 'err' ? 7000 : 3500);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' }, text);
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); return ok;
  }
}

// One loading look everywhere: a small ring that only appears if loading takes a moment (no flash for quick pages).
export const spinner = (msg = 'Loading…') => h('div', { class: 'loading', role: 'status' }, h('span', { class: 'ring', 'aria-hidden': 'true' }), h('span', { class: 'sr-only' }, msg));

// Wrap an async click handler: disables the button, shows errors as toasts.
export function busy(btn, fn) {
  return async (...a) => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('is-busy');                          // a spinner on the button straight away, so the tap shows
    btn.setAttribute('aria-busy', 'true');
    try { await fn(...a); } catch (e) { console.error(e); toast(e.message || String(e), 'err'); } finally { if (btn.dataset.done !== '1') btn.disabled = false; btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); }       // data-done: it did its job (a report sent), so it stays off
  };
}

export function nowLocal() { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
export function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function mapsLink(g) {
  if (g.lat != null && g.lng != null) return `https://www.google.com/maps?q=${g.lat},${g.lng}`;
  return g.ground ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(g.ground + ' ' + (g.address || ''))}` : null;
}

// Pages are real paths (/members, /join/bcdca). The server sends every path to index.html and this runs the screen.
export const routePath = () => location.pathname.replace(/\/+$/, '') || '/';
// Pages only an officer can open.
export const OFFICER_PATH = /^\/(allocate|availability|reports|members|member|settings|past|round)(\/|$)/;
export function navigate(path, { replace = false } = {}) {
  // inApp marks pages reached from inside the app, so the installed app's Back arrow knows it can go back.
  if (location.pathname + location.search !== path) history[replace ? 'replaceState' : 'pushState'](replace ? history.state : { inApp: true, from: location.pathname }, '', path);     // from: the page it was opened from
  window.dispatchEvent(new Event('route'));
}

// A name must have something in it: a space alone is not a name. Spread onto first and last name fields.
export const NAME_RULE = { pattern: '.*\\S.*', title: 'Please enter a name (a space alone is not a name)' };

// Accreditation provider: a drop-down of the usual ones, with "Other…" to type any other. (A typed list of
// suggestions does not show in an installed app on some phones, so this is a real drop-down.) The returned element
// has a .value like an input, so forms read and set it the same way.
export const PROVIDERS = ['Cricket NSW', 'Cricket Australia', 'NSW Cricket Umpires & Scorers Association'];
export function providerInput(value = '', attrs = {}) {
  const { required, ...rest } = attrs;
  const other = h('input', { type: 'text', placeholder: 'Type the provider', 'aria-label': 'Other accreditation provider', autocomplete: 'off' });
  const sel = h('select', { 'aria-label': 'Accreditation provider', required: !!required },
    h('option', { value: '' }, required ? 'Choose…' : 'None'), PROVIDERS.map(p => h('option', { value: p }, p)), h('option', { value: '__other' }, 'Other…'));
  const wrap = h('div', { class: 'provider-pick', ...rest }, sel, other);
  const sync = () => { other.hidden = sel.value !== '__other'; other.required = !!required && sel.value === '__other'; };
  Object.defineProperty(wrap, 'value', {
    get: () => (sel.value === '__other' ? other.value : sel.value),
    set: v => { v = (v || '').trim(); if (!v || PROVIDERS.includes(v)) { sel.value = v; other.value = ''; } else { sel.value = '__other'; other.value = v; } sync(); },
  });
  sel.addEventListener('change', () => { sync(); if (!other.hidden) other.focus(); });
  wrap.value = value;
  return wrap;
}

// A confirmation. In the website: the browser's own. In the installed app: a sheet from the bottom, like a native one
// (iPhone action sheet, Android dialog): the question, a clear action button (red when it removes something) and Cancel.
export function ask(message, { ok = 'OK', cancel = 'Cancel', danger = false, title = '' } = {}) {
  if (!document.documentElement.classList.contains('app')) return Promise.resolve(window.confirm(message));
  return new Promise(resolve => {
    const prev = document.activeElement;
    const done = v => { back.classList.remove('in'); setTimeout(() => back.remove(), 180); document.removeEventListener('keydown', onKey); if (prev && prev.focus) try { prev.focus({ preventScroll: true }); } catch { /* gone */ } resolve(v); };
    const onKey = e => { if (e.key === 'Escape') done(false); };
    const [first, ...rest] = String(message).split('\n\n');
    const okBtn = h('button', { type: 'button', class: 'ask-btn ask-ok' + (danger ? ' danger' : ''), onclick: () => done(true) }, ok);
    const back = h('div', { class: 'ask-back', onclick: e => { if (e.target === back) done(false); } },
      h('div', { class: 'ask-sheet', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title || first },
        h('div', { class: 'ask-text' }, title ? h('strong', {}, title) : null, h('p', {}, first), ...rest.map(t => h('p', { class: 'muted' }, t))),
        okBtn,
        h('button', { type: 'button', class: 'ask-btn ask-cancel', onclick: () => done(false) }, cancel)));
    document.body.append(back);
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => { back.classList.add('in'); okBtn.focus({ preventScroll: true }); });
  });
}

// A dismissable pop-up (tap outside, ×, or Escape closes it).
export function popup(cls, label, ...body) {
  const dlg = h('dialog', { class: `modal rep-pop ${cls}`, 'aria-label': label });
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.append(h('div', { class: 'rep-pop-head' }, h('h2', {}, label), h('button', { type: 'button', class: 'todo-x', 'aria-label': 'Close', onclick: close }, '×')),
    h('div', { class: 'rep-pop-body' }, ...body));
  dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
  return { dlg, close };
}

// The Filter button used above lists: shows how many filters are on.
export function filterButton(nOn, onclick, label = 'Filter') {
  return h('button', { type: 'button', class: 'btn rep-filter-btn' + (nOn ? ' on' : ''), onclick }, label, nOn ? h('span', { class: 'rep-filter-n' }, String(nOn)) : null);
}

// One Filter pop-up for a list: groups of pills, each with its count; tick as many as you like (nothing ticked = everyone).
// groups() is asked again after every tick, so the counts follow the other choices. A group with single: true is a
// pick-one (e.g. a sort order). onChange redraws the list behind the pop-up as the person ticks.
export function filterPopup({ title = 'Filter', groups, onChange, onClear, hint = 'Pick one or more. Nothing picked shows everyone.' }) {
  const box = h('div', {});
  const fill = () => {
    const gs = groups().filter(g => g && g.items && g.items.length);
    const anyOn = gs.some(g => !g.single && g.items.some(i => i.on));
    setChildren(box,
      gs.map(g => [h('h3', { class: g.cls || null }, g.title),
        h('div', { class: 'rep-pills' + (g.cls ? ' ' + g.cls : '') }, g.items.map(i => h('button', { type: 'button', class: 'rep-pill' + (i.on ? ' on' : ''), 'aria-pressed': String(!!i.on),
          onclick: () => { i.toggle(); onChange(); fill(); } },
          i.on && h('span', { class: 'rep-pill-tick', 'aria-hidden': 'true' }, '✓'), i.label, i.n != null && h('span', { class: 'rep-pill-n' }, String(i.n)))))]),
      hint && h('p', { class: 'muted small rep-filter-hint' }, hint),
      h('div', { class: 'rep-filter-foot' },
        h('button', { type: 'button', class: 'btn small', disabled: !anyOn, onclick: () => { onClear(); onChange(); fill(); } }, 'Clear all'),
        h('button', { type: 'button', class: 'btn small primary', onclick: () => pop.close() }, 'Done')));
  };
  fill();
  const pop = popup('rep-filter', title, box);
  return pop;
}

// The top of every page, as on Allocate and Availabilities: a small grey line (what the page belongs to,
// or a link back), the title, and on the right anything about the whole page (a button, when it was updated).
export function pageHead({ eyebrow, under, back, title, sub, actions, cls = '' } = {}) {
  const top = back ? h('a', { class: 'eyebrow page-back back-btn', href: back.href }, '← ', back.label)
    : eyebrow ? h('div', { class: 'eyebrow' }, eyebrow) : null;
  const acts = [].concat(actions || []).filter(Boolean);
  return h('div', { class: ('page-head ' + cls).trim() },
    h('div', { class: 'page-title' }, top,
      h('div', { class: 'title-line' }, h('h1', {}, title), sub ? h('span', { class: 'muted small' }, sub) : null),
      under ? h('div', { class: 'muted small page-under' }, under) : null),
    acts.length ? h('div', { class: 'page-actions' }, acts) : null);
}

// A heading over a run of cards, as "This Week" on Allocate: the name, a grey note beside it, a line under.
export function sectionHead(title, note, cls = '') {
  return h('div', { class: ('section-head ' + cls).trim() }, h('h2', {}, title), note ? h('span', { class: 'muted' }, note) : null);
}
