"""Browser check for the Android in-page Google button, with a stand-in for Google's script (no network).
Run:  python3 tests/google_check.py"""
import http.server, socketserver, threading, os, sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), Quiet); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/'
bad = 0
def check(ok, msg):
    global bad
    print(('  ok: ' if ok else '  FAIL: ') + msg)
    if not ok: bad += 1

ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36'
GSI = """
window.google = { accounts: { id: {
  initialize(o) { window.__init = o; },
  renderButton(el, o) { const b = document.createElement('div'); b.id = 'fake-google'; b.textContent = 'Continue with Google (Google)'; b.style.cssText = 'height:40px;width:' + o.width + 'px;border:1px solid #747775;border-radius:4px;display:flex;align-items:center;justify-content:center;font:500 14px sans-serif'; el.append(b); window.__opts = o; }
} } };
"""
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(user_agent=ANDROID, viewport={'width': 390, 'height': 780}, is_mobile=True, has_touch=True)
    ctx.add_init_script("const mm = window.matchMedia.bind(window); window.matchMedia = q => /display-mode: standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q);")
    ctx.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(status=200, content_type='text/javascript', body=GSI))
    page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE); page.wait_for_timeout(800)
    print('Installed Android app, Google script loads')
    page.evaluate("""async () => {
      document.body.innerHTML = '';
      const { viewLogin } = await import('/js/views-umpire.js');
      const { mountGoogleButton, wantsInPageGoogle, loadGsi } = await import('/js/google-signin.js');
      window.__signed = [];
      const cfg = { googleClientId: 'cid.apps.googleusercontent.com' };
      const store = { mode: 'live', signInGoogle: async () => { window.__redirected = true; }, sendCode: async () => {}, verifyCode: async () => {},
        inPageGoogle: (slot, onError) => wantsInPageGoogle(cfg) ? mountGoogleButton({ slot, clientId: cfg.googleClientId, onError, signIn: async a => { window.__signed.push(a); return { error: null }; } }) : Promise.resolve(false) };
      const main = document.createElement('main'); document.body.append(main);
      main.append(viewLogin({ store, S: {} }));
    }""")
    page.wait_for_selector('#fake-google', timeout=5000)
    check(page.is_hidden('.google-btn'), "our own Continue with Google button is hidden once Google's is ready")
    check(page.is_visible('#fake-google'), "Google's own button shows in its place")
    w = page.evaluate("() => [document.querySelector('#fake-google').getBoundingClientRect().width, document.querySelector('.signin-card').getBoundingClientRect().width]")
    check(10 < w[0] <= w[1], f"it fits the card on a 390px phone ({round(w[0])}px in a {round(w[1])}px card)")
    check(page.evaluate("() => window.__opts.text") == 'continue_with', "it reads Continue with Google")
    check(page.is_visible('.or-line') and page.is_visible('#login-email'), "the or-sign-in-with-your-email part is unchanged beneath it")
    page.evaluate("() => window.__init.callback({ credential: 'ID.TOKEN' })"); page.wait_for_timeout(100)
    tok = page.evaluate("() => window.__signed[0]")
    check(tok and tok['token'] == 'ID.TOKEN' and tok['provider'] == 'google' and len(tok['nonce']) == 32, "the ID token is handed to sign-in with the original nonce")
    check(page.evaluate("async () => { const { sha256Hex } = await import('/js/google-signin.js'); return (await sha256Hex(window.__signed[0].nonce)) === window.__init.nonce; }"), "and Google was given its hash")
    check(not page.evaluate("() => !!window.__redirected"), "nothing redirected away from the app")
    page.screenshot(path='/tmp/google_android.png')
    page.evaluate("() => window.__init.callback({ credential: 'x' })")
    page.evaluate("""() => { }""")

    print('Google script blocked: the usual button stays')
    ctx.unroute('https://accounts.google.com/gsi/client'); ctx.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    page.goto(BASE); page.wait_for_timeout(500)
    page.evaluate("""async () => {
      document.body.innerHTML = '';
      const { viewLogin } = await import('/js/views-umpire.js');
      const { mountGoogleButton, wantsInPageGoogle } = await import('/js/google-signin.js');
      const cfg = { googleClientId: 'cid' };
      const store = { mode: 'live', signInGoogle: async () => { window.__redirected = true; }, sendCode: async () => {}, verifyCode: async () => {},
        inPageGoogle: (slot, onError) => wantsInPageGoogle(cfg) ? mountGoogleButton({ slot, clientId: 'cid', onError, signIn: async () => ({}) }) : Promise.resolve(false) };
      const main = document.createElement('main'); document.body.append(main); main.append(viewLogin({ store, S: {} }));
    }""")
    page.wait_for_timeout(1500)
    check(page.is_visible('.google-btn'), "the usual Continue with Google button is still there")
    page.click('.google-btn'); page.wait_for_timeout(200)
    check(page.evaluate("() => !!window.__redirected"), "and it still signs in the usual way")
    ctx.close()

    print('iPhone and the website: unchanged')
    ctx2 = b.new_context(user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', viewport={'width': 390, 'height': 780})
    ctx2.add_init_script("const mm = window.matchMedia.bind(window); window.matchMedia = q => /display-mode: standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q);")
    pg = ctx2.new_page(); pg.goto(BASE); pg.wait_for_timeout(500)
    check(pg.evaluate("async () => { const m = await import('/js/google-signin.js'); return m.wantsInPageGoogle({ googleClientId: 'x' }); }") is False, "an installed iPhone app keeps the usual button")
    check(not errs, 'no page errors: ' + '; '.join(errs))
    b.close()
print('FAILED' if bad else 'all passed'); sys.exit(1 if bad else 0)
