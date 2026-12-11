// Square Ump service worker. It makes the app installable, opens it quickly, and keeps it usable with no signal:
// - pages, code and styles: the copy saved with this build, at once (every build saves a whole new set, and the app reloads
//   itself at start-up when a newer one has arrived), so opening the app never waits on the network;
// - fonts, images and the Supabase library: from the phone once saved (they never change under the same name);
// - data reads from the database: fresh when online, the last copy when offline (so umpires still see their appointments).
// Writes, sign-in and anything else are never touched. Signing out clears the saved data.
const BUILD = '__BUILD__';
const APP = `tu-app-${BUILD}`, STATIC = 'tu-static-v1', DATA = 'tu-data-v1';
const CORE = ['/', '/index.html', '/manifest.webmanifest', '/css/style.css', ...__FILES__, '/img/brand/logo-horizontal-dark-v2-400.png', '/img/brand/logo-horizontal-v2-400.png', '/img/brand/app-icon-maskable-192.png', '/img/landing-umpire.jpg', '/fonts/GoogleSans-Medium.woff'];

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
// This build's saved copy first; from the network (and then saved) only for a file the build did not list.
const inBuild = async (req, key) => {
  const hit = await caches.match(key, { cacheName: APP, ignoreVary: true });
  if (!hit) return fresh(req, APP, key);
  // A copy saved after a redirect (/index.html -> /) is refused for a page load, so hand back a clean one.
  return hit.redirected ? new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers: hit.headers }) : hit;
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
    if (req.mode === 'navigate') { e.respondWith(inBuild(req, '/index.html')); return; }       // every page is the same index.html
    if (/^\/(fonts|img)\//.test(url.pathname)) { e.respondWith(saved(req, STATIC)); return; }
    e.respondWith(inBuild(req, url.pathname === '/' ? '/index.html' : url.pathname));
    return;
  }
  if (url.hostname === 'esm.sh') { e.respondWith(saved(req, STATIC)); return; }                   // a fixed version of the Supabase library
  if (url.pathname.startsWith('/rest/v1/') && url.hostname.endsWith('.supabase.co')) { e.respondWith(fresh(req, DATA)); return; }
});
