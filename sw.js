// Third Umpire service worker. It makes the app installable, opens it quickly, and keeps it usable with no signal:
// - pages, code and styles: fetched fresh when online (so a new version shows straight away), the saved copy when offline;
// - fonts, images and the Supabase library: from the phone once saved (they never change under the same name);
// - data reads from the database: fresh when online, the last copy when offline (so umpires still see their appointments).
// Writes, sign-in and anything else are never touched. Signing out clears the saved data.
const BUILD = '__BUILD__';
const APP = `tu-app-${BUILD}`, STATIC = 'tu-static-v1', DATA = 'tu-data-v1';
const CORE = ['/', '/index.html', '/manifest.webmanifest', '/css/style.css', '/js/app.js', '/js/config.js', '/js/ui.js', '/js/logic.js', '/js/rounds.js',
  '/js/views-admin.js', '/js/views-umpire.js', '/js/views-member.js', '/js/views-org.js', '/js/views-join.js', '/js/store-supabase.js', '/js/supabase-map.js',
  '/js/withdrawals.js', '/js/player-umpire.js', '/js/org-setup.js', '/js/install.js', '/js/app-shell.js', '/img/logo.svg', '/img/favicon.svg', '/fonts/GoogleSans-Medium.woff'];

self.addEventListener('install', e => {
  // Save what can be saved; a missing file must not stop the app installing.
  e.waitUntil(caches.open(APP).then(c => Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('tu-app-') && k !== APP).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', e => {
  if (e.data === 'clear-data') e.waitUntil(caches.delete(DATA));
  if (e.data === 'network?' && e.source) e.source.postMessage({ type: 'network', online: lastOnline });
});

// Tell the open pages whether the last request reached the internet, so they can say "You're offline".
// (A phone at a ground often shows signal but gets no data, so the browser's own online flag is not enough.)
let lastOnline = true;
const tell = online => { if (online === lastOnline) return; lastOnline = online; self.clients.matchAll().then(cs => cs.forEach(c => c.postMessage({ type: 'network', online }))); };
const fresh = async (req, cacheName, key = req) => {
  try {
    const res = await fetch(req);
    tell(true);
    if (res && res.ok) { const c = await caches.open(cacheName); c.put(key, res.clone()); }
    return res;
  } catch (err) {
    tell(false);
    const hit = await caches.match(key, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
};
const saved = async (req, cacheName) => {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) { const c = await caches.open(cacheName); c.put(req, res.clone()); }
  return res;
};

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname === '/version.json' || url.pathname === '/sw.js') return;
    if (req.mode === 'navigate') { e.respondWith(fresh(req, APP, '/index.html')); return; }       // every page is the same index.html
    if (/^\/(fonts|img)\//.test(url.pathname)) { e.respondWith(saved(req, STATIC)); return; }
    e.respondWith(fresh(req, APP, url.pathname === '/' ? '/index.html' : url.pathname));
    return;
  }
  if (url.hostname === 'esm.sh') { e.respondWith(saved(req, STATIC)); return; }                   // a fixed version of the Supabase library
  if (url.pathname.startsWith('/rest/v1/') && url.hostname.endsWith('.supabase.co')) { e.respondWith(fresh(req, DATA)); return; }
});
