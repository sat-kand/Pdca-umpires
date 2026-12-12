import { viewLegal } from './legal.js';
import { canOpen, adminHome } from './perms.js';
const LEGAL_PATH = /^\/(terms|privacy)$/;
import { registerServiceWorker, newVersionComing, installMenuItem, clearOfflineData, canInstall, install as installApp } from './install.js';
import { applyOrg } from './org-setup.js';
import { setupAppMode, isAppMode, tabBar, backButton, afterRender, restoreTitle, isTopPage, rememberTab, viewMore, accountList, navDrawer, ICONS, isInstalled } from './app-shell.js';
import { viewMember, viewMyProfile, viewPersonProfile } from './views-member.js';
import { CONFIG, DEMO_ORG } from './config.js';
import { logo } from './brand.js';
import { h, setChildren, spinner, toast, navigate, routePath, ask, isNetworkError, OFFICER_PATH, todayLocal } from './ui.js';
import { createDemoStore } from './store-demo.js';
import { seedDemo } from './demo-seed.js';
import { viewLogin, viewProfile, viewMy, viewAppointments } from './views-umpire.js';
import { viewStats, warmStats } from './views-stats.js';
import { viewOrgSettings } from './views-org.js';
import { viewAssociations, viewJoin } from './views-join.js';
import { membershipOf } from './logic.js';
import { newDatesAcross, totalOf, unviewed, markViewed } from './notify.js';
import { viewReports, viewReportPreview, viewUmpireReport } from './views-reports.js';
import { viewAdminHome, viewPastAllocations, viewBoard, viewAvailabilityOverview, viewSeasonAvailability, viewReport, viewUmpires } from './views-admin.js';

const S = { store: null, user: null, org: null, isAdmin: false, umpire: null };
const ORG_KEY = 'pdca-org';            // the association this browser last used
const PICK_KEY = 'pdca-org-picked';   // the one they chose themselves (an automatic choice is not remembered over an association they officiate)
const pickedOrg = () => { try { const id = localStorage.getItem(ORG_KEY); return id && localStorage.getItem(PICK_KEY) === id ? id : null; } catch (e) { return null; } };
// Links shared before pages had real paths (/#/join/bcdca) still work.
if (/^#\/./.test(location.hash)) history.replaceState(null, '', location.hash.slice(1));
const NEXT_KEY = 'pdca-join-next';      // an association's join link opened before signing in: where to go once they have
const main = document.getElementById('app');
const header = document.getElementById('top');
let renderId = 0;

const go = (path, opts) => navigate(path, opts);

async function loadUser(user) {
  S.user = user; S.landing = undefined; S.isAdmin = false; S.umpire = null; S.org = null; S.myOrgs = []; S.officerIn = []; S.pending = 0;
  await S.store.useOrg(null);
  if (!user) return;
  if (S.store.startContext) await S.store.startContext(user.email);          // everything about who they are, in one request (the store drops it again afterwards)
  try {
    // Someone is only ever "in" an association they have asked to join (or are an officer of): a link or a
    // remembered choice for any other one means nothing until they have joined it.
    // The two reads that need only the email go out together, not one after the other.
    const standingsP = (S.store.listStandings ? S.store.listStandings(user.email) : Promise.resolve([])).catch(() => []);
    S.myOrgs = await S.store.listMyOrgs(user.email);             // every association they are an officer or member of (or waiting to join): the switcher
    const mine = S.myOrgs.map(o => o.id);
    const standings = await standingsP;
    S.officerIn = standings.filter(st => st.officer).map(st => st.orgId);
    let id = pickedOrg();
    // Nobody has to pick one: My page shows them all. Open one they officiate first (by name), else the first by name, until they choose another.
    S.myOrgs.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    if (!mine.includes(id)) { const o = S.myOrgs.find(x => S.officerIn.includes(x.id)) || S.myOrgs[0]; id = o ? o.id : null; }
    // An umpire's page is built around an association they are a member of, never one they are still waiting to
    // join (the others, waiting ones included, show on the same page below it).
    const memberOf = standings.filter(st => st.u && membershipOf(st.u) === 'member').map(st => st.orgId);
    const st = standings.find(x => x.orgId === id);
    if (id && memberOf.length && !memberOf.includes(id) && !(st && st.officer)) id = S.myOrgs.map(o => o.id).find(x => memberOf.includes(x)) || id;
    S.org = id ? await S.store.useOrg(id) : null;
    applyOrg(S.org);
    if (id && !S.org) localStorage.removeItem(ORG_KEY);
  } catch (e) { console.warn('association load failed', e); }
  if (!S.org) return;
  localStorage.setItem(ORG_KEY, S.org.id);
  // Who they are here: all three reads go out together (permissions are null for anyone who is not an officer).
  const [isAdmin, umpire, perms] = await Promise.all([
    S.store.isAdmin(user.email).catch(e => { console.warn('admin check failed', e); return false; }),
    S.store.getUmpire(user.email).catch(e => { console.warn('umpire load failed', e); return null; }),
    S.store.getMyPerms ? S.store.getMyPerms(user.email).catch(e => { console.warn('permissions', e); return null; }) : null]);
  S.isAdmin = !!isAdmin; S.umpire = umpire;
  S.perms = S.isAdmin ? perms || null : null;           // what this admin may do: null is a Full Admin
  if (S.isAdmin) await refreshPending(true);
}
// People waiting to join the open association, for the officer's badge and banner.
async function refreshPending(quiet) {
  if (!S.isAdmin || !S.store.listJoinRequests) { S.pending = 0; return; }
  try { S.pending = (await S.store.listJoinRequests()).filter(u => membershipOf(u) === 'applied').length; } catch (e) { console.warn('join requests', e); S.pending = 0; }
  if (!quiet) drawHeader();
}
// New dates a member has not answered (see notify.js): the count on their availability tab and menu item, and, the first
// time they open My Appointments or My Availability after the officer added dates, a pop-up.
// Every association this person is a member of, read as a member: the open one first.
async function memberPlaces() {
  const email = S.user && S.user.email, out = [];
  if (!email) return out;
  if (S.umpire && S.org && membershipOf(S.umpire) === 'member') out.push({ orgId: S.org.id, orgName: S.org.name, org: null, view: S.store, email: S.umpire.email || email });
  try {
    for (const st of (S.store.listStandings ? await S.store.listStandings(email) : [])) {
      if (!st.u || membershipOf(st.u) !== 'member' || (S.org && st.orgId === S.org.id) || !S.store.memberView) continue;
      const view = S.store.memberView(st.orgId);
      const org = view.getOrg ? await view.getOrg() : null;
      if (org) out.push({ orgId: st.orgId, orgName: org.name || st.orgId, org, view, email: st.u.email || email });
    }
  } catch (e) { console.warn('associations', e); }
  return out;
}
// Dates that need this member's answer, in every association: the count on the tab, the notice and the pop-up.
async function newDatesAll() {
  S.newDatesAllList = S.user ? await newDatesAcross(await memberPlaces(), S.user.email, todayLocal()) : [];
  S.newDatesList = unviewed(S.newDatesAllList, S.user && S.user.email);
  return S.newDatesList;
}
// A group opened on My availability: its new dates are seen, so the count drops at once (worked out here, nothing is read).
function newDatesViewed(orgId, keys) {
  if (!S.user || !markViewed(S.user.email, orgId || (S.org && S.org.id) || '', keys)) return;
  S.newDatesList = unviewed(S.newDatesAllList || [], S.user.email);
  const n = totalOf(S.newDatesList);
  if (n !== (S.newDates || 0)) { S.newDates = n; drawHeader(); }
}
// "Answer now" (or one group tapped): My availability, with those groups open and the first one in view.
function answerNow(pick) {
  S.openNew = new Set((pick || []).map(x => `${x.orgId}:${x.comp}`));
  if (routePath() !== '/my') go('/my'); else render();
}
async function checkNewDates() {    // the count on the tab and the notice on the page; no pop-up (a push notification will do that later)
  try {
    const list = await newDatesAll();
    const n = totalOf(list);
    if (n !== (S.newDates || 0)) { S.newDates = n; drawHeader(); }
  } catch (e) { console.warn('new dates', e); }
}
// Switching association keeps the page they are on, showing that association's content instead.
function chooseOrg(id, opts = {}) { document.documentElement.classList.add('working'); return busyWhile(() => switchOrg(id, opts)); }
async function switchOrg(id, opts = {}) {
  localStorage.setItem(ORG_KEY, id); localStorage.setItem(PICK_KEY, id);
  S.openGroup = opts.open || '';                        // a group to open on My availability
  if (S.user) await loadUser(S.user);
  const path = routePath();
  if (path === '/associations' || path.startsWith('/join/')) return go('/');
  if (OFFICER_PATH.test(path) && !S.isAdmin) return go('/');      // not an officer there: their umpire page
  if (path.startsWith('/round/')) return go('/allocate');        // a round belongs to the association it came from
  render();
}
// Someone in more than one association (an officer of several, say) can switch at any time from the menu.
// Only associations they are an officer of: a membership elsewhere is already on their My Availability page, and
// switching into it would leave them on an umpire's page with no way back.
const switchable = () => (S.myOrgs || []).filter(o => (!S.org || o.id !== S.org.id) && (S.officerIn || []).includes(o.id));
function switchItems() {
  const others = switchable();
  if (!others.length) return [];
  return [h('hr'), h('div', { class: 'menu-head muted small' }, 'Switch Association'),
    ...others.map(o => h('button', { class: 'nav-link menu-switch', type: 'button', onclick: () => chooseOrg(o.id) }, o.name))];
}
if (CONFIG.supabase && CONFIG.supabase.url) { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = new URL(CONFIG.supabase.url).origin; l.crossOrigin = ''; document.head.append(l); }   // start the connection to the database early
// Warm the next page: pointing at (or touching) a menu link starts the reads that page makes first, so by the click they are in memory.
const WARM = [[/^\/members$/, st => [st.listUmpires(), st.getSeason()]], [/^\/availability$/, st => [st.getSeason(), st.listUmpires()]],
  [/^\/allocate$/, st => [st.listRounds(), st.getSeason()]], [/^\/past$/, st => [st.listRounds()]]];
function warm(ev) {
  const a = ev.target.closest && ev.target.closest('a[href^="/"]');
  if (!a || !S.store || !S.isAdmin || S.store.mode !== 'supabase') return;
  const hit = WARM.find(([re]) => re.test(a.getAttribute('href')));
  if (hit) for (const p of hit[1](S.store)) Promise.resolve(p).catch(() => {});
}
// Staging and dev say so in the header, so test data is never mistaken for the real thing.
setupAppMode(() => render(true), async () => {
  if (!navigator.onLine) return;
  pages.clear(); if (S.store && S.store.refreshData) S.store.refreshData();
  if (routePath() === '/allocate') S.pulledAt = Date.now();         // Allocate also fetches the fixtures from PlayHQ (not more often than every 2 minutes)
  if (S.user) await loadUser(S.user);
  await render(true);
});
registerServiceWorker();
// The header's height, for the installed app where the header stays at the top (see style.css, display-mode: standalone).
{ const top = document.getElementById('top');
  if (top && 'ResizeObserver' in window) new ResizeObserver(() => document.documentElement.style.setProperty('--head-h', `${top.offsetHeight}px`)).observe(top); }
// No signal: say so, since what is on screen is the last copy saved on this phone. The service worker reports when
// a request could not reach the internet (phones at a ground often show signal but get no data).
let swOffline = false;
const offlineNote = () => {
  let el = document.getElementById('offline-note');
  if (navigator.onLine && !swOffline) { if (el) el.remove(); return; }
  if (!el) { el = h('div', { id: 'offline-note', class: 'offline-note', role: 'status' }, 'You’re offline. Showing what was last loaded; changes need a connection.'); document.body.prepend(el); }
};
addEventListener('online', () => { swOffline = false; offlineNote(); }); addEventListener('offline', offlineNote); offlineNote();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'network') { swOffline = !e.data.online; offlineNote(); } });
  navigator.serviceWorker.ready.then(r => r.active && r.active.postMessage('network?')).catch(() => {});
}
for (const ev of ['pointerover', 'touchstart']) document.addEventListener(ev, warm, { passive: true });
const ctx = { get store() { return S.store; }, S, go, refreshUser: () => loadUser(S.user), refreshPending: () => refreshPending(), chooseOrg, redrawHeader: () => drawHeader(),
  newDatesChanged: () => checkNewDates(true), newDatesAll, answerNow, newDatesViewed,
  newDatesForNotice: async () => { await newDatesAll(); return S.newDatesAllList || []; } };   // the notice stays until answered or closed, seen or not

// Worked out once per sign-in (and again after they save availability for the first time).
async function landsOnAppointments() {
  if (S.landing !== undefined) return S.landing;
  const email = S.user && S.user.email;
  const answered = a => !!(a && (Object.values(a.days || {}).some(Boolean) || (a.picks || []).length));
  const places = [];
  if (S.umpire && S.org && membershipOf(S.umpire) === 'member') places.push(S.store);
  try {
    for (const st of (S.store.listStandings ? await S.store.listStandings(email) : []))
      if (st.u && membershipOf(st.u) === 'member' && (!S.org || st.orgId !== S.org.id) && S.store.memberView) places.push(S.store.memberView(st.orgId));
  } catch (e) { console.warn('landing', e); }
  let yes = false;
  for (const v of places) {
    try { const season = await v.getSeason(); if (season && answered(await v.getAvailability(season.id, email))) { yes = true; break; } } catch (e) { console.warn('landing', e); }
  }
  // Only remember a yes: a no can change as soon as they submit their availability.
  if (yes) S.landing = true;
  return yes;
}
// Signing in or out starts the app afresh, as if it had been closed and opened again: nothing from the
// previous person (pages, data in memory) carries over, and the launch screen loads everything for the new one.
let restarting = false;
function freshStart(to = location.pathname + location.search) { if (restarting) return; restarting = true; location.replace(to); }
const appSignOut = async () => { if (!await ask('Sign out of Square Ump?', { ok: 'Sign out', danger: true })) return; clearOfflineData(); await S.store.signOut(); freshStart('/'); };
let homePath = null;                                 // where '/' took this person: the page they land on
const isLanding = path => !S.user || path === (S.isAdmin ? adminHome(S) : (homePath || '/appointments'));
const ROUTES = [
  // Where they land: My Appointments once they are an approved member somewhere and have submitted availability
  // at least once; until then My Availability (joining, waiting for approval, or their first availability to give).
  [/^\/$/, async () => {
    const appts = await landsOnAppointments();
    homePath = appts ? '/appointments' : '/my';
    history.replaceState(history.state, '', homePath);                            // the address says which page it is
    drawHeader();                                                                 // so the menu and tabs mark the right page
    return appts ? viewAppointments(ctx) : viewMy(ctx);
  }],
  [/^\/appointments$/, () => viewAppointments(ctx)],
  [/^\/stats$/, () => viewStats(ctx)],
  [/^\/my$/, () => viewMy(ctx)],
  [/^\/profile$/, () => (S.umpire ? viewMyProfile(ctx) : viewProfile(ctx))],
  [/^\/profile\/edit$/, () => viewProfile(ctx)],
  [/^\/allocate$/, () => viewAdminHome(ctx), true],
  [/^\/past$/, () => viewPastAllocations(ctx), true],
  [/^\/reports$/, () => viewReports(ctx), true],
  [/^\/settings\/match-reports\/preview\/([12])$/, d => viewReportPreview(ctx, d), true],
  [/^\/report\/([^/]+)\/([^/]+)\/([^/]+)$/, (o, r, g) => viewUmpireReport(ctx, o, r, g)],
  [/^\/availability$/, () => viewSeasonAvailability(ctx), true],
  [/^\/members$/, () => viewUmpires(ctx), true],
  [/^\/settings(?:\/([a-z-]+))?$/, section => viewOrgSettings(ctx, section), true],
  [/^\/member\/([^/]+)$/, pid => viewMember(ctx, pid), true],
  [/^\/round\/([^/]+)$/, rid => viewBoard(ctx, rid), true],
  [/^\/round\/([^/]+)\/availability$/, rid => viewAvailabilityOverview(ctx, rid), true],
  [/^\/round\/([^/]+)\/report$/, rid => viewReport(ctx, rid), true],
  // The installed app's More tab (officers); in a browser the same things are in the header's menus.
  [/^\/more$/, () => viewMore({ S, allowed: p => canOpen(S, p), orgName: S.org ? S.org.name : '', others: switchable(),
    switchTo: id => chooseOrg(id), install: canInstall() ? () => installApp() : null,
    signOut: appSignOut }), true],
];

// A menu closes when you tap anywhere else, or press Escape.
document.addEventListener('click', e => { for (const m of document.querySelectorAll('details.menu[open]')) if (!m.contains(e.target) || e.target === m || (e.target.closest('a, button') && m.querySelector('.menu-items').contains(e.target))) m.open = false; });
document.addEventListener('keydown', e => { if (e.key === 'Escape') for (const m of document.querySelectorAll('details.menu[open]')) m.open = false; });

// The drawer's contents. Officers: the weekly pages, then their association's pages and any other association to switch to.
// Umpires: their two pages.
function drawerGroups() {
  const others = switchable();
  const switchGroup = others.length && (S.isAdmin || (S.officerIn || []).length)
    ? { head: 'Switch Association', items: others.map(o => ({ label: o.name, icon: ICONS.swap, onclick: () => chooseOrg(o.id) })) } : null;
  if (!S.isAdmin) return [{ head: S.org && S.org.name, top: true, items: [{ href: '/appointments', label: 'My Appointments', icon: ICONS.allocate }, { href: '/my', label: 'My Availability', icon: ICONS.availability, badge: S.newDates }, { href: '/stats', label: 'My Statistics', icon: ICONS.stats }] }, switchGroup];
  return [
    { head: S.org ? S.org.name : 'My Organisation', top: true, items: [{ href: '/allocate', label: 'Allocate', icon: ICONS.allocate }, { href: '/availability', label: 'Availabilities', icon: ICONS.availability }, { href: '/reports', label: 'Reports', icon: ICONS.sheet },
      { href: '/members', label: 'Members', icon: ICONS.members, badge: S.pending },
      { href: '/past', label: 'Past Allocations', icon: ICONS.history }, { href: '/settings', label: 'Settings', icon: ICONS.settings }] },
    switchGroup].map(g => g && g.items ? { ...g, items: g.items.filter(it => !it.href || canOpen(S, it.href)) } : g);
}

function drawHeader() {
  const demo = S.store.mode === 'demo';
  const link = (href, label) => canOpen(S, href) ? h('a', { href, class: 'nav-link' }, label) : null;      // only the pages this admin may use
  setChildren(header,
    demo && h('div', { class: 'demo-banner' }, 'Demo mode — data is stored only in this browser. ',
      h('button', { class: 'link', type: 'button', onclick: async ev => {
        await S.store.useOrg(S.org ? S.org.id : DEMO_ORG.id);      // works for anyone in the demo, signed in or not
        const b = ev.currentTarget; b.disabled = true; b.textContent = 'Loading sample data…';
        try { const r = await seedDemo(S.store); toast(`Loaded sample umpires and made-up fixtures (${r.games} games)`, 'ok'); } finally { if (S.user) await loadUser(S.user); render(); }
      } }, 'Load sample data'), ' · ',
      h('button', { class: 'link', type: 'button', onclick: async () => { if (await ask('Erase all demo data in this browser?', { ok: 'Erase', danger: true })) { localStorage.removeItem(ORG_KEY); S.store.demoReset(); freshStart('/'); } } }, 'Reset')),
    h('div', { class: 'bar' },
      // Installed app on a phone: a back arrow on inner pages, and the page title once it scrolls away (see app-shell.js).
      isAppMode() && S.user && !isTopPage(routePath(), S.isAdmin) && backButton(routePath(), go, S.isAdmin),
      // In a browser: a hamburger at the top left opens the menu drawer (the installed app has its bottom tabs instead).
      !isInstalled() && S.user && (S.isAdmin || S.org) && navDrawer({ path: routePath(), go, groups: drawerGroups() }),
      h('span', { class: 'app-title', 'aria-hidden': 'true' }),
      h(isAppMode() ? 'span' : 'a', isAppMode() ? { class: 'brand' } : { class: 'brand', href: '/' }, logo('horizontal-dark', { height: 48, eager: true })),
      // The installed app keeps its own top menu (hidden on a phone, where the bottom tabs take over).
      // Umpires: their appointments and their availability, two pages.
      isInstalled() && !S.isAdmin && S.user && h('nav', { class: 'nav' }, link('/appointments', 'My Appointments'),
        h('a', { href: '/my', class: 'nav-link' }, 'My Availability', S.newDates > 0 && h('span', { class: 'badge', 'aria-label': `${S.newDates} new dates to answer` }, S.newDates)), link('/stats', 'My Statistics')),
      isInstalled() && S.isAdmin && h('nav', { class: 'nav' }, link('/allocate', 'Allocate'), link('/availability', 'Availabilities'), link('/reports', 'Reports'),
        // Members, Settings and the association picker sit together, out of the way of the weekly work.
        h('details', { class: 'menu' }, h('summary', { class: 'nav-link' }, 'My Organisation', S.pending > 0 && h('span', { class: 'badge', 'aria-label': `${S.pending} waiting to join` }, S.pending)),
          h('div', { class: 'menu-items' }, S.org && h('div', { class: 'menu-head' }, h('strong', { class: 'menu-org' }, S.org.name)),
            link('/members', 'Members'), link('/past', 'Past Allocations'), link('/settings', 'Settings'), ...switchItems()))),
      // The account menu, top right as on most sites: their name, then profile, availability and Sign out.
      S.user && (() => {
        const name = (S.umpire && S.umpire.name) || S.user.email;
        const initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
        return h('div', { class: 'who' },
          h('details', { class: 'menu who-menu' },
            h('summary', { class: 'who-name', 'aria-label': 'Account menu' }, h('span', { class: 'avatar' }, initials), h('span', { class: 'who-label' }, name)),
            h('div', { class: 'menu-items' },
              h('div', { class: 'menu-head' }, h('strong', {}, name), name !== S.user.email && h('span', { class: 'muted small' }, S.user.email)),
              link('/profile', 'My Profile'), S.isAdmin && link('/appointments', 'My Appointments'), S.isAdmin && link('/my', 'My Availability'), S.isAdmin && link('/stats', 'My Statistics'), // what they are in is on their profile; what they can join is on My availability
              ...(isInstalled() && !S.isAdmin && (S.officerIn || []).length ? switchItems() : []),   // in a browser switching is in the menu drawer
              installMenuItem(),
              h('hr'),
              h('button', { class: 'nav-link menu-signout', type: 'button', onclick: async () => { clearOfflineData(); await S.store.signOut(); freshStart('/'); } }, 'Sign out'))));
      })()),
    S.org && S.org.plan === 'suspended' && h('div', { class: 'demo-banner' }, 'This association has been set to read-only, so changes cannot be saved.'));
  header.classList.toggle('inner', !!S.user && !isTopPage(routePath(), S.isAdmin));
  restoreTitle(header);
  header.classList.toggle('officer', !!S.isAdmin);
  // The bottom tab bar (only shown in the installed app on a phone).
  const old = document.getElementById('tabbar');
  const bar = isAppMode() && S.user && S.org && (S.isAdmin || S.umpire) && tabBar({ path: routePath(), isAdmin: S.isAdmin, pending: S.pending, newDates: S.newDates || 0, go, allowed: p => canOpen(S, p) });
  if (bar && old && old.dataset.sig === bar.dataset.sig) {
    // Same tabs: only the highlighted one changes, so the bar itself never redraws or jumps.
    [...old.children].forEach((t, i) => { const n = bar.children[i]; t.className = n.className; if (n.getAttribute('aria-current')) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
  } else if (bar) { if (old) old.replaceWith(bar); else document.body.append(bar); } else if (old) old.remove();
  document.documentElement.classList.toggle('has-tabs', !!bar);
}


// "New changes" bar: shown when a check made behind the scenes finds the page on screen is out of date.
let refreshBar = null;
function removeRefreshBar() { if (refreshBar) { refreshBar.remove(); refreshBar = null; } }
function offerRefresh(path, view) {
  removeRefreshBar();
  refreshBar = h('div', { class: 'refresh-bar', role: 'status' },
    h('span', {}, 'This page has changed.'),
    h('button', { type: 'button', class: 'refresh-go', onclick: () => {
      removeRefreshBar();
      if (routePath() !== path) return;
      const y = scrollY; setChildren(main, view); afterRender(main, header, isLanding(routePath())); scrollTo(0, y);
    } }, 'Refresh'),
    h('button', { type: 'button', class: 'refresh-x', 'aria-label': 'Dismiss', onclick: removeRefreshBar }, '\u00d7'));
  document.body.append(refreshBar);
}

// The installed app's top bar (back arrow, logo or title) and the page change in the same moment, never the bar first.
const paintBar = () => { if (isAppMode()) drawHeader(); afterRender(main, header, isLanding(routePath())); };
let typed = false;                                   // see busyHere in boot
// Pages kept for coming back to: every page of the installed app except forms being filled in.
// When the person last touched the screen or a key: a page they may be reading is not swapped under them.
let lastTouch = 0, launchAt = Date.now();
for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, () => { lastTouch = Date.now(); }, { capture: true, passive: true });
const touchedSince = t => lastTouch > t;

// Every tab's first page is built quietly once the app is open, so tapping a tab shows it at once.
const TAB_HOMES = isAdmin => isAdmin ? ['/allocate', '/availability', '/reports', '/members', '/more'].filter(p => canOpen(S, p)) : ['/appointments', '/my', '/profile'];       // Statistics is not made ready ahead: it reads every round
let warming = null;
function prewarmTabs() {
  if (warming || !isAppMode() || !S.user || !S.org || typeof S.store.dataVersion !== 'number') return warming || Promise.resolve();
  const who = `${S.user.email}|${S.org.id}|`;
  const ready = async path => {
    if (path === main.dataset.path || pages.has(who + path) || !PAGE_KEEP.test(path)) return;
    if (!S.user || !S.org || `${S.user.email}|${S.org.id}|` !== who) return;     // signed out or switched meanwhile
    try {
      let view = await buildPage(path);
      if (!(view instanceof Node) || (view.matches && view.matches('.notice')) || pages.has(who + path)) return;
      if (!S.isAdmin && path === '/profile') view = h('div', {}, view, accountList({ email: S.user.email, signOut: appSignOut, switchTo: switchable().map(o => ({ name: o.name, onclick: () => chooseOrg(o.id) })) }));
      pages.set(who + path, { view, at: Date.now(), ver: S.store.dataVersion });
    } catch (e) { console.warn('could not get', path, 'ready', e); }
  };
  warming = (async () => {
    await Promise.all(TAB_HOMES(S.isAdmin).map(ready));
    if (!S.isAdmin) warmStats(S.store, S.user.email).catch(() => {});       // the numbers only, drawn when the tab opens
    // Officers: the boards of the next few rounds too (the Allocate tiles), so opening one is instant.
    const home = pages.get(who + '/allocate') || (main.dataset.path === '/allocate' && { view: main });
    const boards = home && home.view ? [...new Set([...home.view.querySelectorAll('a[href^="/round/"]')].map(a => a.getAttribute('href')))].filter(x => /^\/round\/[^/]+$/.test(x)).slice(0, 4) : [];
    for (const path of boards) await ready(path);
    document.documentElement.dataset.warm = '1';
  })().finally(() => { warming = null; });
  return warming;
}
// The page for a path, built without showing it (the tabs made ready in advance).
async function buildPage(path) {
  for (const [re, fn, adminOnly] of ROUTES) {
    const m = re.exec(path);
    if (!m) continue;
    if (adminOnly && (!S.isAdmin || !canOpen(S, path))) return null;
    return fn(...m.slice(1).map(x => (x == null ? x : decodeURIComponent(x))));
  }
  return null;
}
const PAGE_KEEP = /^\/(?:allocate|members|availability|past|reports|member\/[^/]+|round\/[^/]+(?:\/(?:availability|report))?|my|appointments|profile|more)$/;
const pages = new Map();
// Something is loading: after a moment a small spinner shows in the app's top bar (and the page dims on the
// website), and the tapped link or row stays marked, so a tap never goes unanswered.
let working = 0;
// The page is on screen: whatever else is still going on (a quiet refresh behind it), nothing looks busy.
function shownNow() {
  document.documentElement.classList.remove('working');
  document.querySelectorAll('.nav-pending').forEach(e => e.classList.remove('nav-pending'));
}
async function busyWhile(fn) {
  working++;
  const t = setTimeout(() => { if (working) document.documentElement.classList.add('working'); }, 120);
  try { return await fn(); }
  finally {
    clearTimeout(t);
    if (--working <= 0) { working = 0; document.documentElement.classList.remove('working'); document.querySelectorAll('.nav-pending').forEach(e => e.classList.remove('nav-pending')); }
  }
}
function render(quiet) { return (quiet === 'bg' || quiet === 'launch' || quiet === 'auto') ? renderPage(quiet) : busyWhile(() => renderPage(quiet)); }
async function renderPage(quiet) {
  if (routePath() !== '/my') S.openNew = null;       // 'Answer now' opens the groups only on My availability
  if (!S.store || restarting) return;                  // the app is starting afresh: nothing more to draw here
  const bg = quiet === 'bg' || quiet === 'launch' || quiet === 'auto';   // built behind the scenes: nothing on screen is touched until it is ready
  if (!bg) typed = false;
  const id = bg ? renderId : ++renderId;
  if (!bg) removeRefreshBar();
  if (!bg && (!isAppMode() || !header.firstChild)) drawHeader();       // the installed app's bar changes together with the page (paintBar), not before it
  const path = routePath();
  const join = /^\/join\/([^/]+)$/.exec(path);          // the link an association sends its umpires
  const joinId = join && decodeURIComponent(join[1]);
  if (joinId && !S.user) { localStorage.setItem(NEXT_KEY, joinId); go('/'); return; }          // sign in first, then come back to it
  const next = S.user && localStorage.getItem(NEXT_KEY);
  if (next && !join && !LEGAL_PATH.test(path)) { localStorage.removeItem(NEXT_KEY); go('/join/' + encodeURIComponent(next)); return; }
  if (joinId && (S.myOrgs || []).some(o => o.id === joinId)) {   // already in it (or waiting): just open it
    const sts = S.store.listStandings ? await S.store.listStandings(S.user.email).catch(() => []) : [];
    const own = sts.find(x => x.orgId === joinId);
    if (!own || own.u) { await chooseOrg(joinId); return; }       // an admin with no membership of their own still joins like anyone else
  }
  if (S.user && S.org && S.isAdmin && path === '/') { go(adminHome(S)); return; }
  // The page being left was on screen while anything was saved, so it already shows those saves: kept as current.
  if (!bg && main.dataset.path && main.dataset.path !== path && S.user && S.org) {
    const out = pages.get(`${S.user.email}|${S.org.id}|${main.dataset.path}`);
    if (out && out.view === main.firstElementChild) out.ver = S.store.dataVersion;
  }
  if (!bg) shownPath = null;
  // A member's page (and a person's own profile) is slow to build, so the last copy is shown at once when you come back
  // to it (another tab and back, say), then brought up to date behind the scenes. Nothing is kept once anything is saved.
  const keepKey = isAppMode() && S.user && S.org && typeof S.store.dataVersion === 'number' && PAGE_KEEP.test(path) ? `${S.user.email}|${S.org.id}|${path}` : null;
  const startVer = S.store.dataVersion;
  const kept = keepKey && !(S.openNew && path === '/my') && pages.get(keepKey);     // Answer now: drawn fresh, with those groups open
  let background = bg;
  // Shown at once, however old, unless something was saved since it was kept (then it is out of date and would show a sent
  // report's card, say, for a moment): that one is built again, with the page on screen dimmed until it is ready.
  // Only time gone by → checked behind the scenes, and a Refresh offered if another person changed it.
  if (kept && !bg && quiet !== true && kept.ver === startVer) {
    const wasFresh = main.dataset.path !== path;
    setChildren(main, kept.view); main.classList.remove('busy'); main.dataset.path = path; shownNow();
    if (wasFresh) { main.classList.remove('enter'); main.classList.toggle('deeper', !isTopPage(path, S.isAdmin)); void main.offsetWidth; main.classList.add('enter'); }
    if (isAppMode()) rememberTab(routePath(), S.isAdmin);
    paintBar(); restoreScroll(path);
    checkNewDates();
    return;                                           // shown as it was; it is checked against the database only when something is saved
  }
  // The page on screen stays until the next one is ready (dimmed if that takes a moment); only an empty screen gets the ring.
  if (quiet !== true && !background) { if (main.querySelector('.loading') || !main.firstElementChild) setChildren(main, spinner()); else main.classList.add('busy'); }
  let view;
  // A check for changes (behind the scenes, or a live page redrawn) must see the database, not the copy in memory.
  const viaNet = (bg || quiet === true) && S.store.fromNetwork ? S.store.fromNetwork : f => f();
  try { await viaNet(async () => {
    if (LEGAL_PATH.test(path)) view = viewLegal(path);                    // Terms of Use and Privacy Policy: open to everyone
    else if (!S.user) view = viewLogin(ctx);
    else if (joinId) view = await viewJoin(ctx, joinId);                 // the details that association asks for
    else if (!S.umpire && /^\/profile(\/edit)?$/.test(path)) view = await viewPersonProfile(ctx);     // not in an association yet: still their own details
    else if (path === '/associations' && S.org) { go('/'); return; }                  // no page of its own once they are in one: profile has theirs, My availability what they can join
    else if (!S.org || (!S.umpire && !S.isAdmin)) view = await viewAssociations(ctx);   // new here: choose an association to join
    else {
      let matched = false;
      for (const [re, fn, adminOnly] of ROUTES) {
        const m = re.exec(path);
        if (!m) continue;
        matched = true;
        if (adminOnly && S.isAdmin && !canOpen(S, path)) { toast('You do not have access to that page. A Full Admin can change this in Settings.'); go(adminHome(S)); return; }
        view = adminOnly && !S.isAdmin
          ? h('p', { class: 'notice warn' }, 'This page is only for the association.')
          : await fn(...m.slice(1).map(x => (x == null ? x : decodeURIComponent(x))));
        break;
      }
      if (!matched) view = h('p', { class: 'notice warn' }, 'Page not found. ', h('a', { href: '/' }, 'Go home'));
    }
  }); } catch (e) {
    console.error(e);
    view = isNetworkError(e)
      ? h('div', { class: 'notice err' }, h('strong', {}, 'Could not reach the server. '), 'Check your connection, then try again. ', h('button', { class: 'btn', type: 'button', onclick: () => render() }, 'Try again'))
      : h('div', { class: 'notice err' }, h('strong', {}, 'Something went wrong. '), e.message || String(e),
      /permission|insufficient/i.test(String(e.message)) ? h('p', {}, 'This usually means this email is not allowed to see this page, or the database permissions have not been set up.') : null);
  }
  if (id !== renderId) return; // a newer navigation superseded this one
  if (view === undefined) return;                     // it went somewhere else instead
  const fresh = main.dataset.path !== path;            // a new page fades in; redrawing the same page swaps in place
  main.classList.remove('busy');
  // Umpires in the installed app: Sign out at the foot of the Profile tab (the top bar has no account button for them).
  if (isAppMode() && S.user && !S.isAdmin && path === '/profile' && view instanceof Node) view = h('div', {}, view, accountList({ email: S.user.email, signOut: appSignOut, switchTo: switchable().map(o => ({ name: o.name, onclick: () => chooseOrg(o.id) })) }));
  if (keepKey && view instanceof Node && !(view.matches && view.matches('.notice'))) {
    pages.set(keepKey, { view, at: Date.now(), ver: S.store.dataVersion });      // as of now: saves made while the page loaded (a fixtures sync) do not count against it
    if (pages.size > 20) pages.delete(pages.keys().next().value);
  } else if (keepKey) pages.delete(keepKey);
  if (background) {
    // The page on screen is never redrawn behind the person's back. If the data has really changed they are offered a
    // Refresh to tap when they are ready.
    const cur = main.firstElementChild;
    if (view instanceof Node && !(view.matches && view.matches('.notice')) && main.dataset.path === path && cur && cur.outerHTML !== view.outerHTML) {
      // The app just opened and they have not touched it yet: brought up to date quietly in place.
      // Otherwise someone else changed it while they were looking: offered, never forced.
      const a = document.activeElement;
      const quietly = (quiet === 'auto' || (quiet === 'launch' && !touchedSince(launchAt))) && !typed && !document.querySelector('dialog[open], .ask-back')
        && !(a && main.contains(a) && a.matches('input, textarea, select'));
      if (quietly) { const y = scrollY; setChildren(main, view); afterRender(main, header, isLanding(routePath())); scrollTo(0, y); }
      // Busy on it (typing, a choice in focus): left alone; the fresh copy is kept for the next visit.
    }
    return;
  }
  setChildren(main, view);
  main.dataset.path = path;
  shownNow();
  if (fresh) { main.classList.remove('enter'); main.classList.toggle('deeper', !isTopPage(path, S.isAdmin)); void main.offsetWidth; main.classList.add('enter'); }
  if (isAppMode() && S.user && !(view instanceof Node && view.matches && view.matches('.notice.warn'))) rememberTab(routePath(), S.isAdmin);
  paintBar();
  restoreScroll(path);
  checkNewDates();
  if (isAppMode() && !launching) setTimeout(prewarmTabs, 400);       // the other tabs, made ready while the person looks at this one
}

// Coming back to a page (Back, a back link, a menu link) returns to where it was left. Kept in memory
// only, so a refresh or a new browser starts at the top.
const scrollAt = new Map();
let shownPath = null;
window.addEventListener('scroll', () => { if (shownPath) scrollAt.set(shownPath, window.scrollY); }, { passive: true });
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
let userScrolled = false;                             // the person scrolled themselves: stop restoring
for (const ev of ['wheel', 'touchstart', 'keydown', 'mousedown']) window.addEventListener(ev, () => { userScrolled = true; }, { passive: true });
function restoreScroll(path) {
  const y = scrollAt.get(path) || 0;
  shownPath = path;
  userScrolled = false;
  window.scrollTo(0, y);
  if (Math.abs(window.scrollY - y) < 2) return;
  // A page that fills in after it is shown (fixtures loading, say): try again once it is long enough.
  let tries = 0;
  const again = () => {
    if (shownPath !== path || userScrolled || tries++ > 30) return;
    window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) >= 2) setTimeout(again, 100);
  };
  setTimeout(again, 100);
}

// An umpire back in the app after a while: their Appointments and Availability read again and updated in place.
async function umpireCatchUp() {
  if (S.store.clearMemory) S.store.clearMemory();
  const who = S.user && S.org ? `${S.user.email}|${S.org.id}|` : '';
  pages.delete(who + '/appointments');
  if (routePath() === '/appointments') await render('auto');
  prewarmTabs();
}

// Saving over someone else's change (see withReadCache in store-supabase.js).
function askConflict({ lines }) {
  const msg = ['Someone else changed this after you opened it.', ...lines,
    isAppMode() ? 'Save yours anyway, or reload to see theirs?' : 'OK saves yours anyway. Cancel reloads the page to show theirs.'].join('\n\n');
  return ask(msg, { ok: 'Save anyway', cancel: 'Reload', title: 'Changed by someone else' }).then(go => {
    if (!go) setTimeout(() => { pages.clear(); if (S.store.refreshData) S.store.refreshData(); render(true); }, 0);
    return go;
  });
}
// Saved, and someone else's other changes came in with it: the page is drawn again to show both.
function showMerged() { if (S.user && !typed) { pages.clear(); render(true); } }

// The launch screen of the installed app: the sign-in photo with the app icon (in a circle, as a phone masks it), a ring spinning round it, until its pages are ready.
let launching = false, launchCap = 0;
function startLaunch() {
  if (launching) return;
  launching = true;
  // boot.js has normally put it up already, from the very start; otherwise it is drawn here.
  if (!document.getElementById('launch')) document.body.append(h('div', { id: 'launch', 'aria-hidden': 'true' },
    h('span', { class: 'launch-logo' }, h('img', { src: '/img/brand/app-icon-maskable-192.png', alt: '', width: 96, height: 96 }), h('span', { class: 'launch-ring' }))));
  launchCap = setTimeout(endLaunch, 8000);           // whatever happens, the app appears
}
function endLaunch() {
  clearTimeout(launchCap);
  if (!launching) { const early = document.getElementById('launch'); if (early) early.remove(); return; }       // the one boot.js drew, if the start failed before this
  launching = false;
  const el = document.getElementById('launch');
  if (el) { el.classList.add('gone'); setTimeout(() => el.remove(), 250); }
}
document.addEventListener('touchstart', () => {}, { passive: true });    // lets iPhone show the pressed look on a tap
async function boot() {
  // index.html already shows the loading ring: leave it, so nothing changes until the first page is ready.
  try {
    if (CONFIG.supabase && CONFIG.supabase.url) {
      const { createSupabaseStore } = await import('./store-supabase.js');
      S.store = await createSupabaseStore(CONFIG.supabase);
    } else S.store = createDemoStore();
    if (!S.store.playhq && typeof window.__tuTestPlayhq === 'function') S.store.playhq = window.__tuTestPlayhq;   // the browser tests' stand-in fixture service
    // Installed app: the logo stays up until everything is ready (see onAuth below).
    if (isAppMode()) startLaunch(); else document.getElementById('launch')?.remove();       // (boot.js draws it only where this says yes)
    S.store.onConflict = askConflict;
    S.store.onMerged = showMerged;
    await S.store.init();
  } catch (e) {
    console.error(e);
    endLaunch();
    setChildren(main, h('div', { class: 'notice err' }, h('strong', {}, 'Could not start. '), e.message || String(e)));
    return;
  }
  window.addEventListener('route', () => render());
  window.addEventListener('popstate', () => render());
  // Links inside the app change the page without reloading it.
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="/"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.getAttribute('href').startsWith('//')) return;
    e.preventDefault(); if (a.getAttribute('href') !== location.pathname) a.classList.add('nav-pending'); navigate(a.getAttribute('href'));
  });
  // Coming back to the officer's pages (another tab, the phone unlocked): redraw, so choices and
  // pull-outs made meanwhile are applied to the board without a manual refresh.
  // Only the pages that show live allocation data, and never over something half done: a chosen file, typed or
  // pasted text, a changed drop-down, an open dialog or an unsaved form would be lost.

  // Something typed, pasted or chosen as a file since the page was drawn (drop-downs on the board save at once).
  main.addEventListener('input', e => { if (e.target.matches('textarea, input:not([type=checkbox]):not([type=radio]), input[type=file]')) typed = true; }, true);
  main.addEventListener('change', e => { if (e.target.matches('input[type=file]')) typed = true; }, true);
  const busyHere = () => typed || !!document.querySelector('dialog[open]');
  // Nothing is read again on its own, on the website or in the app (a save checks the latest first). The one
  // exception: an umpire coming back to the app after 15 minutes or more gets My Appointments brought up to date by
  // itself, so a new or changed appointment shows. (My Availability is theirs to change: never re-read.)
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (!S.user || !S.org || busyHere()) return;
    if (!isAppMode()) return;                          // the website too: nothing read again until something is saved
    if (!S.isAdmin && hiddenAt && Date.now() - hiddenAt >= 15 * 60000) umpireCatchUp();
  });
  try { await S.store.completeLink(async () => prompt('To finish signing in, please type the email address the link was sent to:')); }
  catch (e) { if (e && e.signInLink) S.linkProblem = e.message; else toast('Sign-in problem: ' + (e.message || e), 'err'); }
  // If starting takes far too long (a network that never answers, say), say so instead of showing "Starting..." for ever.
  let started = false;
  const slow = setTimeout(() => {
    if (started) return;
    setChildren(main, h('div', { class: 'card narrow' }, h('h2', {}, 'This is taking longer than it should'),
      h('p', { class: 'muted' }, 'Check your connection, then try again. If it keeps happening, sign out and sign in again.'),
      h('p', {}, h('button', { class: 'btn primary', type: 'button', onclick: () => location.reload() }, 'Try again'), ' ',
        h('button', { class: 'btn', type: 'button', onclick: async () => { clearOfflineData(); try { await S.store.signOut(); } catch { /* signed out locally anyway */ } location.replace('/'); } }, 'Sign out'))));
  }, 20000);
  let loading = null, authSeen = false, lastWho = null, opened = false;
  S.store.onAuth(async user => {
    // The auth library re-announces the same person when the tab regains focus: reloading then would blank the association mid-draw.
    if (user && S.user && S.user.email === user.email && (S.org || S.isAdmin || S.umpire)) return;
    // Someone signed in, or out, after the app had started: start afresh. (The same person announced again is not a change.)
    const who = user ? user.email : null;
    if (authSeen && who !== lastWho) { freshStart(user ? undefined : '/'); return; }
    authSeen = true; lastWho = who;
    const mine = loading = (async () => { try { await loadUser(user); } catch (e) { console.error('loading the account failed', e); } })();
    await mine;
    if (S.store.endStart) S.store.endStart();
    if (mine !== loading) return;                     // a newer sign-in or sign-out has taken over
    started = true; clearTimeout(slow);
    if (S.user && !opened) { opened = true; if (S.store.track) S.store.track('app_open', S.org ? S.org.id : null); }      // one count per start
    await render();                                   // always draw a page, even if part of the account failed to load
    if (launching) {
      // Installed app: the logo goes once the first page is drawn; the other tabs are made ready behind it, and
      // a tab tapped before then simply loads. A short grace (never longer) lets the quick ones be ready.
      await Promise.race([prewarmTabs(), new Promise(r => setTimeout(r, 1200))]);
      // A newer version is being saved: keep the launch screen up until the app has switched to it (the page then restarts on
      // it, behind the same screen), instead of landing and being thrown back to the launch screen a moment later.
      if (await Promise.race([newVersionComing(), new Promise(r => setTimeout(() => r(false), 1500))])) await new Promise(r => setTimeout(r, 6000));
      endLaunch();
      setTimeout(prewarmTabs, 400);                   // anything a save during the launch left out
    }
  });
}

boot();
window.__pdca = { S, go, render }; // handy for debugging in the browser console
