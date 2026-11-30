// The installed app on a phone looks and behaves like a native app ("app mode"); the website is unchanged.
// - a bottom tab bar with icons, and a slim top bar: a back arrow on inner pages, the page title once the
//   page's own big title has scrolled away, and the account button;
// - menus open as sheets from the bottom; pages slide in; a skeleton while loading; pull down to refresh;
// - native touch: no grey tap flash, no double-tap zoom, no long-press link menu on the bars, no zoom on typing.
// App mode is on when the app is opened from the home screen on a phone-sized screen. To preview it in a
// browser, open any page with ?app=1 (and ?app=0 to switch the preview off again).
import { h } from './ui.js';

const PHONE = '(max-width: 640px)';
const STANDALONE = '(display-mode: standalone)';
const PREVIEW_KEY = 'tu-app-preview';

export function isAppMode() {
  let preview = false;
  try { preview = sessionStorage.getItem(PREVIEW_KEY) === '1'; } catch { /* private mode */ }
  const installed = matchMedia(STANDALONE).matches || navigator.standalone === true;
  return (installed || preview) && matchMedia(PHONE).matches;
}

export function setupAppMode(onChange) {
  try {
    const q = new URLSearchParams(location.search).get('app');
    if (q === '1') sessionStorage.setItem(PREVIEW_KEY, '1');
    if (q === '0') sessionStorage.removeItem(PREVIEW_KEY);
  } catch { /* private mode */ }
  let was = null;
  const sync = () => {
    const on = isAppMode();
    document.documentElement.classList.toggle('app', on);
    if (was !== null && on !== was) onChange();
    was = on;
  };
  sync();
  matchMedia(PHONE).addEventListener('change', sync);
  matchMedia(STANDALONE).addEventListener('change', sync);
  pullToRefresh();
  // The page title moves into the top bar once the page's own big title has scrolled under it.
  addEventListener('scroll', titleOnScroll, { passive: true });
}

const svg = paths => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`; return t.content.firstChild; };
export const ICONS = {
  allocate: () => svg('<path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1Z"/><path d="M16 5h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2"/><path d="m9 13 2 2 4-4"/>'),
  availability: () => svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="m9.5 15 1.8 1.8 3.4-3.6"/>'),
  members: () => svg('<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M15.8 14.6c2.3.2 4 1.8 4.6 4.9"/>'),
  profile: () => svg('<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.8-3.8 3.7-6 7.5-6s6.7 2.2 7.5 6"/>'),
  more: () => svg('<circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none"/>'),
  back: () => svg('<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>'),
};

// The tabs: officers get Allocate, Availability, Members and More; umpires get Availability and Profile.
const TOP = { '/admin': 1, '/admin/availability': 1, '/admin/members': 1, '/admin/umpires': 1, '/': 1, '/my': 1, '/profile': 1 };
export const isTopPage = path => !!TOP[path];

// Where Back goes when there is nothing to go back to (the app was opened straight onto an inner page).
export function parentOf(path) {
  if (/^\/admin\/member\//.test(path)) return '/admin/members';
  if (/^\/admin\/round\/[^/]+\/(availability|report)$/.test(path)) return path.replace(/\/(availability|report)$/, '');
  if (/^\/admin\//.test(path)) return '/admin';
  if (path === '/profile/edit') return '/profile';
  return '/';
}

export function tabBar({ path, isAdmin, pending, moreItems }) {
  const on = re => re.test(path);
  const tab = (href, label, icon, active, badge) => h('a', { href, class: 'tab' + (active ? ' on' : ''), 'aria-current': active ? 'page' : null },
    h('span', { class: 'tab-icon' }, icon(), badge > 0 && h('span', { class: 'tab-badge', 'aria-label': `${badge} waiting` }, badge > 9 ? '9+' : badge)), h('span', { class: 'tab-label' }, label));
  const tabs = isAdmin
    ? [tab('/admin', 'Allocate', ICONS.allocate, on(/^\/admin(\/round\/|\/past$|$)/)),
      tab('/admin/availability', 'Availability', ICONS.availability, on(/^\/admin\/availability$/)),
      tab('/admin/members', 'Members', ICONS.members, on(/^\/admin\/(members|umpires|member\/)/), pending),
      h('details', { class: 'menu tab-more' + (on(/^\/admin\/settings/) ? ' on' : '') },
        h('summary', { class: 'tab' + (on(/^\/admin\/settings/) ? ' on' : '') }, h('span', { class: 'tab-icon' }, ICONS.more()), h('span', { class: 'tab-label' }, 'More')),
        h('div', { class: 'menu-items' }, ...moreItems))]
    : [tab('/my', 'Availability', ICONS.availability, on(/^\/(my)?$/)),
      tab('/profile', 'Profile', ICONS.profile, on(/^\/profile/))];
  return h('nav', { id: 'tabbar', class: 'tabbar', 'aria-label': 'Main' }, ...tabs);
}

export function backButton(path, go) {
  return h('button', { type: 'button', class: 'app-back', 'aria-label': 'Back', onclick: () => {
    if (history.state && history.state.inApp) history.back(); else go(parentOf(path));
  } }, ICONS.back());
}

// After a page is drawn: its title goes into the top bar (shown once the big title scrolls away).
export function afterRender(main, header) {
  const t = header.querySelector('.app-title');
  const h1 = main.querySelector('h1');
  if (t) t.textContent = h1 ? h1.textContent.trim() : '';
  titleOnScroll();
}
function titleOnScroll() {
  if (!document.documentElement.classList.contains('app')) return;
  const header = document.getElementById('top'), h1 = document.querySelector('main h1');
  const past = !!h1 && h1.getBoundingClientRect().bottom < header.getBoundingClientRect().bottom + 4;
  header.classList.toggle('titled', past);
}

// Pull down at the top of a page to refresh it (an installed app on iPhone has no browser refresh).
function pullToRefresh() {
  let y0 = null, dy = 0, ind = null;
  const reset = () => { y0 = null; dy = 0; if (ind) { ind.style.transform = ''; ind.classList.remove('ready', 'pulling'); } };
  addEventListener('touchstart', e => {
    if (!document.documentElement.classList.contains('app') || scrollY > 0 || e.touches.length !== 1) return;
    if (e.target.closest('input, textarea, select, .tabbar, details[open], .install-sheet, .col-pop')) return;
    y0 = e.touches[0].clientY;
    if (!ind) { ind = h('div', { class: 'ptr', 'aria-hidden': 'true' }, h('span', { class: 'ptr-ring' })); document.body.append(ind); }
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (scrollY > 0) { reset(); return; }
    const pull = Math.min(dy * 0.5, 80);
    ind.style.transform = `translate(-50%, ${pull}px) rotate(${pull * 4}deg)`;
    ind.classList.toggle('ready', pull >= 60);
    ind.classList.toggle('pulling', pull > 6);      // hidden until they actually pull
  }, { passive: true });
  addEventListener('touchend', () => {
    if (y0 === null) return;
    const go = Math.min(dy * 0.5, 80) >= 60;
    if (go) { ind.classList.add('spinning'); location.reload(); } else reset();
  });
}
