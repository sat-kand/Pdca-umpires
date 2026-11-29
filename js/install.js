// "Install app": Chrome, Edge and Samsung Internet on Android (and Chrome or Edge on a computer) can add the app in one tap.
// Safari on iPhone and iPad cannot be asked from a web page, so there the button shows the two taps it takes instead.
// Nothing shows once the app is installed and opened from the home screen.
import { h } from './ui.js';

let deferred = null;
const listeners = new Set();
const changed = () => listeners.forEach(fn => { try { fn(); } catch { /* a removed banner */ } });
const HIDE_KEY = 'tu-install-hidden-until';

export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const canInstall = () => !isInstalled() && (!!deferred || isIOS());

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; changed(); });   // our own button instead of the browser's bar
window.addEventListener('appinstalled', () => { deferred = null; changed(); });

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // After the first screen is up, so it never slows the first visit.
  addEventListener('load', () => setTimeout(() => navigator.serviceWorker.register('/sw.js').catch(() => {}), 1500));
}

// Signing out removes the data kept for offline use, so the next person on this phone never sees it.
export function clearOfflineData() {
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
      h('h2', { id: 'install-title' }, 'Add Third Umpire to Your Home Screen'),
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

// The card umpires see at the top of their page in a browser. "Not now" hides it for a month.
export function installBanner() {
  const hidden = () => { try { return Number(localStorage.getItem(HIDE_KEY) || 0) > Date.now(); } catch { return false; } };
  const card = h('section', { class: 'install-card', 'aria-label': 'Install the app' },
    h('img', { src: '/img/icon-192.png', alt: '', width: 44, height: 44 }),
    h('div', { class: 'install-text' }, h('strong', {}, 'Get the Third Umpire App'),
      h('span', { class: 'muted small' }, 'Opens from your home screen and shows your appointments even without signal.')),
    h('div', { class: 'install-actions' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => install() }, isIOS() && !deferred ? 'How to Install' : 'Install'),
      h('button', { type: 'button', class: 'btn link-btn', onclick: () => { try { localStorage.setItem(HIDE_KEY, String(Date.now() + 30 * 864e5)); } catch { /* private mode */ } card.hidden = true; card.classList.remove('card'); } }, 'Not now')));
  let seen = false;
  const sync = () => {
    if (card.isConnected) seen = true; else if (seen) { listeners.delete(sync); return; }
    card.hidden = hidden() || !canInstall();
    card.classList.toggle('card', !card.hidden);          // only a card (and counted as one) while it shows
    const b = card.querySelector('.btn.primary'); if (b) b.textContent = isIOS() && !deferred ? 'How to Install' : 'Install';
  };
  listeners.add(sync); sync();
  return card;
}
