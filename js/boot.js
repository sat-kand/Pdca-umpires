// The first code the page runs (index.html loads this, and this loads the app). Two jobs, done before any of the app itself has run:
//  1. The installed app's launch screen goes up at once, so the loading ring and the launch screen are never two different screens.
//  2. A newer version of the app is taken up first. The old service worker still serves the page, so without this the old app
//     would start, find the new version a moment later, and restart behind the launch screen: the screen flashed and loaded twice.
//     Here nothing of the old app has run, so the new files are simply the ones that load. It never waits long; offline or slow, it starts as it is.
// This file stays small and imports nothing of the app, so it is never part of a mix of old and new files.
(async () => {
  try {
    // Installed on a phone (or previewed as installed: ?app=1) — the same test as isAppMode() in app-shell.js.
    const ss = window.sessionStorage;
    const q = new URLSearchParams(location.search).get('app');
    if (q === '1') ss.setItem('tu-app-preview', '1');
    if (q === '0') ss.removeItem('tu-app-preview');
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || ss.getItem('tu-app-preview') === '1';
    if (installed && matchMedia('(max-width: 640px)').matches) {
      const el = document.createElement('div');
      el.id = 'launch'; el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<span class="launch-logo"><img src="/img/brand/app-icon-maskable-192.png" alt="" width="96" height="96"><span class="launch-ring"></span></span>';
      document.body.append(el);
      setTimeout(() => { if (el.isConnected && !el.classList.contains('gone') && !window.__pdca) el.remove(); }, 15000);       // whatever happens, the app appears
    }
  } catch { /* no storage (private mode): the app draws it itself */ }

  const sw = navigator.serviceWorker;
  try {
    if (sw && sw.controller) {
      let swapped = false;
      sw.addEventListener('controllerchange', () => { swapped = true; });
      const reg = await sw.getRegistration();
      if (reg) {
        await Promise.race([reg.update(), new Promise(r => setTimeout(r, 1500))]);       // is there a newer version?
        if (!swapped && (reg.installing || reg.waiting)) {                                  // yes: wait for it to take over (it saves its files first)
          await Promise.race([new Promise(r => sw.addEventListener('controllerchange', r, { once: true })), new Promise(r => setTimeout(r, 5000))]);
        }
      }
    } else {
      // First visit: nothing is saved yet, so ask for the app's files together rather than one after another.
      for (const f of ['config', 'ui', 'logic', 'rounds', 'views-admin', 'views-umpire', 'views-member', 'views-org', 'views-join', 'store-supabase',
        'supabase-map', 'withdrawals', 'player-umpire', 'org-setup', 'install', 'app-shell', 'brand', 'app']) {
        const l = document.createElement('link'); l.rel = 'modulepreload'; l.href = `/js/${f}.js`; document.head.append(l);
      }
    }
  } catch { /* start as it is */ }
  await import('/js/app.js');
})();
