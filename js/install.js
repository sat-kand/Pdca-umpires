// "Install app": Chrome, Edge and Samsung Internet on Android (and Chrome or Edge on a computer) can add the app in one tap.
// Safari on iPhone and iPad cannot be asked from a web page, so there the button shows the two taps it takes instead.
// Nothing shows once the app is installed and opened from the home screen.
import { h } from './ui.js';

const ICON = '/img/brand/app-icon-192.png';
const NAME = 'Square Ump';

let deferred = null;
const listeners = new Set();
const changed = () => listeners.forEach(fn => { try { fn(); } catch { /* a removed banner */ } });
const HIDE_KEY = 'tu-install-hidden-until';

export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Phones and tablets only: on a computer the website is the way to use it.
export const isMobileDevice = () => isIOS() || /android|mobile/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && matchMedia('(max-width: 1100px)').matches);
export const canInstall = () => !isInstalled() && isMobileDevice() && (!!deferred || isIOS());

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; changed(); });   // our own button instead of the browser's bar
window.addEventListener('appinstalled', () => { deferred = null; changed(); });

// True once the check below has found a newer version being saved (the app then reloads itself onto it).
let checked = Promise.resolve(false);
export const newVersionComing = () => checked;

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const had = !!navigator.serviceWorker.controller, openedAt = Date.now();
  // Opened before (so it has a saved copy): look for a newer version at once, while the launch screen is still showing, so the
  // switch to it happens behind that screen. A first visit registers after the first screen is up, so it never slows it.
  // register() alone does not look for a newer copy of an app that is already registered (the browser does that later, on its own),
  // so ask now and wait for the answer; otherwise a new version turned up a few seconds after the launch screen had gone.
  if (had) checked = navigator.serviceWorker.register('/sw.js').then(async reg => { try { await reg.update(); } catch { /* offline: no newer copy to find */ } return !!(reg.installing || reg.waiting); }, () => false);
  else {
    // After the page has loaded (boot.js loads the app, so the load event may well have gone by already).
    const reg = () => setTimeout(() => navigator.serviceWorker.register('/sw.js').catch(() => {}), 1500);
    if (document.readyState === 'complete') reg(); else addEventListener('load', reg);
  }
  // A newer version arrives while the app is still starting up: start again on it. Later on it waits for the next launch. The
  // installed app only restarts behind its launch screen, never once the person is looking at a page (all its code is loaded by then).
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const inApp = document.documentElement.classList.contains('app');
    if (had && Date.now() - openedAt < 20000 && (!inApp || document.getElementById('launch'))) location.reload();
  });
}

// Signing out removes the data kept for offline use, so the next person on this phone never sees it.
export function clearOfflineData() {
  try { Object.keys(localStorage).filter(k => k.startsWith('tu-member-filters')).forEach(k => localStorage.removeItem(k)); } catch { /* nothing kept */ }
  try { if ('caches' in window) caches.delete('tu-data-v1'); } catch { /* nothing kept */ }
  try { navigator.serviceWorker && navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage('clear-data'); } catch { /* none */ }
}

export async function install() {
  if (deferred) {
    const ev = deferred; deferred = null;
    try { await ev.prompt(); await ev.userChoice; } catch { /* the browser said no */ }
    changed();
    return;
  }
  if (isIOS()) iosSheet();
}

function iosSheet() {
  const share = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const icon = s => { const t = document.createElement('template'); t.innerHTML = s; return t.content.firstChild; };
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  const back = h('div', { class: 'install-sheet-back', onclick: e => { if (e.target === back) close(); } },
    h('div', { class: 'install-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'install-title' },
      h('h2', { id: 'install-title' }, 'Add Square Ump App'),
      h('ol', {},
        h('li', {}, 'Tap ', h('span', { class: 'ios-share' }, icon(share)), ' ', h('strong', {}, 'Share'), ' in Safari’s toolbar.'),
        h('li', {}, 'Scroll down and tap ', h('strong', {}, 'Add to Home Screen'), ', then ', h('strong', {}, 'Add'), '.')),
      h('p', { class: 'muted small' }, 'It then opens like an app, without the browser around it. Using Chrome on iPhone? The Share button is at the top right.'),
      h('button', { type: 'button', class: 'btn primary', onclick: close }, 'Got it')));
  document.body.append(back);
  document.addEventListener('keydown', onKey);
  back.querySelector('button').focus();
}

// The account-menu item: there for everyone while the app can be installed.
export function installMenuItem() {
  const btn = h('button', { type: 'button', class: 'nav-link menu-install', onclick: () => { btn.closest('details') && btn.closest('details').removeAttribute('open'); install(); } }, 'Install App');
  let seen = false;
  const sync = () => { if (btn.isConnected) seen = true; else if (seen) { listeners.delete(sync); return; } btn.hidden = !canInstall(); btn.classList.toggle('nav-link', !btn.hidden); };
  listeners.add(sync); sync();
  return btn;
}

const cross = () => { const t = document.createElement('template'); t.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'; return t.content.firstChild; };

// What umpires see in a phone's browser: it slides up from the bottom like an app-store listing (icon, name,
// one big Install button).
// The cross ("Not now") hides it for a month.
export function installBanner() {
  const hidden = () => { try { return Number(localStorage.getItem(HIDE_KEY) || 0) > Date.now(); } catch { return false; } };
  const dismiss = () => { try { localStorage.setItem(HIDE_KEY, String(Date.now() + 30 * 864e5)); } catch { /* private mode */ } card.classList.remove('shown'); card.hidden = true; card.classList.remove('card'); };
  const label = () => 'Install App';
  const card = h('section', { class: 'install-card', 'aria-label': 'Install the app' },
    h('div', { class: 'install-head' },
      h('img', { class: 'install-icon', src: ICON, alt: '', width: 56, height: 56 }),
      h('div', { class: 'install-title' }, h('strong', {}, NAME),
        h('span', { class: 'install-sub' }, 'Free · no app store needed')),
      h('button', { type: 'button', class: 'install-close', 'aria-label': 'Not now', title: 'Not now', onclick: dismiss }, cross())),
    h('button', { type: 'button', class: 'btn primary install-go', onclick: () => install() }, label()));
  let seen = false, ready = false, timer = 0;
  const sync = () => {
    if (card.isConnected) seen = true; else if (seen) { listeners.delete(sync); return; }
    // Never with the first paint: it waits until the page has settled, so nothing jumps.
    if (!ready) {
      card.hidden = true; card.classList.remove('card');
      if (!timer) timer = setTimeout(() => { ready = true; sync(); }, 1200);
      return;
    }
    const show = !hidden() && canInstall();
    card.hidden = !show;
    card.classList.toggle('card', show);          // only a card (and counted as one) while it shows
    card.querySelector('.install-go').textContent = label();
    if (show && !card.classList.contains('shown')) requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('shown')));   // slides up
  };
  listeners.add(sync); sync();
  return card;
}
