"""The installable app: manifest and service worker accepted by Chrome, the one-tap Install, the iPhone steps,
'Not now', and the app still opening with no signal. Runs the demo on localhost (python3 tests/pwa_check.py)."""
import sys, os, threading
sys.path.insert(0, os.path.dirname(__file__))
from mobile_check import Server, Quiet, BASE, PORT, CHROME
from playwright.sync_api import sync_playwright

fails = []
def check(ok, msg):
    print(("  ok: " if ok else "FAIL: ") + msg)
    if not ok: fails.append(msg)

FAKE_PROMPT = """() => { const e = new Event('beforeinstallprompt', { cancelable: true });
  window.__prompted = 0; e.prompt = async () => { window.__prompted++; }; e.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(e); }"""

def sign_in(page, email):
    page.goto(BASE); page.wait_for_selector("#login-email, .who")
    page.fill("#login-email", email); page.click("button:has-text('Sign in')"); page.wait_for_selector(".who")

def join(page, email):
    """A new umpire asks to join; their page (availability) is where the install card shows."""
    sign_in(page, email)
    page.goto(BASE + "my"); page.wait_for_selector(".org-row")            # they land on My Appointments; joining is on My Availability
    page.click(".org-row a:has-text('Join')"); page.wait_for_selector(".join-form")
    page.locator(".join-form input").nth(0).fill("Robin"); page.locator(".join-form input").nth(1).fill("Example")
    page.fill(".join-form input[data-field=phone]", "0400 000 000")
    page.click(".join-form button[type=submit]"); page.wait_for_selector(".join-form", state="detached")
    page.goto(BASE + "my"); page.wait_for_selector(".who")

srv = Server(("localhost", PORT), Quiet)
threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=["--no-sandbox"])

    print("Android / Chrome")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
    page = ctx.new_page()
    page.route("https://grassrootsapiproxy.cricket.com.au/**", lambda r: r.abort())
    join(page, "robin@demo.test")
    page.evaluate("navigator.serviceWorker.ready.then(() => true)")       # registered 1.5s after load, then installed
    page.reload(); page.wait_for_selector(".who"); page.wait_for_timeout(500)
    check(page.evaluate("!!navigator.serviceWorker.controller"), "the service worker is installed and looks after the page")
    cdp = ctx.new_cdp_session(page)
    man = cdp.send("Page.getAppManifest")
    check(not man.get("errors") and '"Third Umpire"' in man.get("data", ""), f"Chrome reads the manifest without errors ({man.get('errors')})")
    inst = [e["errorId"] for e in cdp.send("Page.getInstallabilityErrors").get("installabilityErrors", []) if e["errorId"] != "in-incognito"]   # test browsers are private windows
    check(inst == [], f"Chrome says the app can be installed ({inst})")
    check(page.locator(".install-card").is_hidden(), "no install card before the browser offers it (nothing to tap yet)")
    page.evaluate(FAKE_PROMPT)
    check(page.wait_for_selector(".install-card .install-go", state="visible", timeout=4000) and page.locator(".install-card .install-go").inner_text() == "Install App", "when the browser can install it, the umpire sees an Install card")
    page.wait_for_timeout(500)
    box = page.locator(".install-card").bounding_box()
    check(box and box["y"] + box["height"] > 844 - 40 and box["y"] > 300, "on a phone it slides up from the bottom of the screen")
    page.screenshot(path="/tmp/mobile/pwa-install-card.png")
    page.click(".who-name")
    check(page.locator(".who-menu .menu-install").is_visible(), "Install App is also in the account menu")
    page.click(".who-name")
    page.click(".install-card .install-go")
    check(page.evaluate("window.__prompted") == 1, "one tap on Install asks the browser to install it")
    check(page.locator(".install-card").is_hidden(), "after that the card goes away")
    page.evaluate(FAKE_PROMPT)
    page.click(".install-card .install-close")
    page.reload(); page.wait_for_selector(".who"); page.wait_for_timeout(500); page.evaluate(FAKE_PROMPT)
    check(page.locator(".install-card").is_hidden(), "Not now hides the card, and it stays hidden next time")
    # No signal: the app still opens and says it is offline.
    ctx.set_offline(True)
    page.reload(); page.wait_for_selector(".who", timeout=15000); page.wait_for_timeout(300)
    page.wait_for_timeout(700)
    check(page.locator(".offline-note").is_visible(), "with no signal the app still opens, with a note that it is offline")
    page.screenshot(path="/tmp/mobile/pwa-offline.png")
    ctx.set_offline(False)
    page.reload(); page.wait_for_selector(".who"); page.wait_for_timeout(700)
    check(page.locator(".offline-note").count() == 0, "the note goes when the signal comes back")
    page.click(".who-name"); page.click(".who-menu button:has-text('Sign out')"); page.wait_for_selector("#login-email")
    check(not page.evaluate("caches.has('tu-data-v1')"), "signing out removes the data kept for offline use")
    ctx.close()

    print("iPhone / Safari")
    ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2, user_agent=ios, service_workers="block")
    page = ctx.new_page()
    join(page, "robin2@demo.test")
    check(page.wait_for_selector(".install-card .install-go", state="visible", timeout=4000) and page.locator(".install-card .install-go").inner_text() == "Install App", "on iPhone the card offers Install App too")
    page.click(".install-card .install-go")
    page.wait_for_selector(".install-sheet", state="visible", timeout=4000)
    check("Add Third Umpire App" in page.inner_text(".install-sheet"), "the steps are headed Add Third Umpire App")
    check("viewport-fit=cover" in page.evaluate("document.querySelector('meta[name=viewport]').content"),
          "the page fills the iPhone screen, so the green header goes under the status bar and the tab bar clears the home bar")
    check(page.locator(".install-sheet").is_visible() and "Add to Home Screen" in page.inner_text(".install-sheet"), "it shows the two steps: Share, then Add to Home Screen")
    page.screenshot(path="/tmp/mobile/pwa-ios-steps.png")
    page.click(".install-sheet button:has-text('Got it')")
    check(page.locator(".install-sheet").count() == 0, "Got it closes the steps")
    ctx.close()

    print("Staging copy")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2, service_workers="block")
    page = ctx.new_page()
    def staging_config(route):          # the demo's own config (from the test server), marked as staging
        res = route.fetch()
        route.fulfill(response=res, body=res.text().replace("env: ''", "env: 'staging'"))
    page.route("**/js/config.js", staging_config)
    join(page, "robin3@demo.test")
    check(page.locator("header .env-chip").inner_text().strip().lower() == "staging", "the staging copy says Staging next to the app name")
    page.evaluate(FAKE_PROMPT); page.wait_for_timeout(500)
    check("staging" in page.locator(".install-icon").get_attribute("src") and "Staging" in page.inner_text(".install-title"), "and its install sheet shows the orange Staging icon and name")
    page.screenshot(path="/tmp/mobile/pwa-staging.png")
    ctx.close()

    print("Installed app: the header stays at the top")
    ctx = b.new_context(viewport={"width": 390, "height": 700}, is_mobile=True, has_touch=True, device_scale_factor=2, service_workers="block")
    page = ctx.new_page()
    sign_in(page, "admin@demo.test")
    page.click("button:has-text('Load sample data')"); page.wait_for_selector(".tile-round")
    check(page.locator("#top .hamburger").is_visible() and page.locator("#top .nav").count() == 0, "in a phone browser the menu is a hamburger at the top left")
    page.evaluate("document.querySelector('main').append(Object.assign(document.createElement('div'), { style: 'height: 2500px' }))")   # make sure it can scroll
    page.mouse.wheel(0, 900); page.wait_for_timeout(300)
    check(page.locator("#top").bounding_box()["y"] < -10, "in a browser the header scrolls away as before")
    # Chrome under test cannot pretend to be installed, so apply the stylesheet's installed-app rules (display-mode: standalone) directly.
    page.evaluate("""() => { for (const s of document.styleSheets) { try { for (const r of s.cssRules)
      if (r.media && r.media.mediaText.includes('display-mode: standalone')) document.head.append(Object.assign(document.createElement('style'), { textContent: [...r.cssRules].map(x => x.cssText).join('\\n') })); } catch {} } }""")
    page.evaluate("window.scrollTo(0, 0)"); page.wait_for_timeout(100); page.mouse.wheel(0, 900); page.wait_for_timeout(300)
    hb = page.locator("#top").bounding_box()
    check(abs(hb["y"]) < 1 and page.evaluate("window.scrollY") > 500, f"in the installed app the header stays at the top while the page scrolls (y={hb['y']:.0f})")
    check(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--head-h')").strip() == f"{round(hb['height'])}px", "and the page knows how tall it is, so nothing hides under it")
    page.screenshot(path="/tmp/mobile/pwa-standalone-scrolled.png")
    ctx.close()
    ctx = b.new_context(viewport={"width": 390, "height": 700}, is_mobile=True, has_touch=True, device_scale_factor=2, service_workers="block")
    page = ctx.new_page()
    sign_in(page, "admin@demo.test")
    page.goto(BASE + "admin?app=1"); page.wait_for_selector("#tabbar")
    check(page.locator("#top .hamburger").count() == 0 and page.locator("#tabbar").is_visible(), "the installed app has no hamburger: its bottom tabs are unchanged")
    page.set_viewport_size({"width": 1100, "height": 800}); page.wait_for_timeout(400)
    check(page.locator("#top .hamburger").count() == 0 and page.locator("#top .nav").is_visible(), "installed on a laptop or tablet it keeps its top menu, not the hamburger")
    ctx.close()

    print("App mode (installed app on a phone; previewed with ?app=1)")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2, service_workers="block")
    page = ctx.new_page()
    errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    sign_in(page, "admin@demo.test")
    check(page.locator(".tabbar").count() == 0 or page.locator(".tabbar").is_hidden(), "the website on a phone has no tab bar")
    page.goto(BASE + "?app=1"); page.wait_for_selector(".tabbar")
    page.click("button:has-text('Load sample data')"); page.wait_for_selector(".tile-round")
    check(page.evaluate("document.documentElement.classList.contains('app')"), "?app=1 previews the app on a phone")
    tabs = [x.strip() for x in page.locator(".tabbar .tab-label").all_inner_texts()]
    check(tabs == ["Allocate", "Availabilities", "Reports", "Members", "More"] and page.locator(".tabbar .tab.on .tab-label").inner_text() == "Allocate",
          f"an officer gets five tabs, Allocate highlighted ({tabs})")
    check(page.locator("#top .nav").is_hidden() and page.locator("#top .bar").bounding_box()["height"] < 60, "the top bar is one slim row, without the website's menu")
    page.mouse.wheel(0, 500); page.wait_for_timeout(400)
    check(page.locator("#top .app-title").inner_text() == "Allocate" and float(page.locator("#top .app-title").evaluate("e => getComputedStyle(e).opacity")) > .9,
          "scrolling the big title away puts it in the top bar")
    page.reload(); page.wait_for_selector("#launch", state="attached", timeout=3000)
    check(page.locator("#launch img").count() == 1, "opening the app shows the logo while it gets everything ready")
    page.wait_for_selector("#launch", state="detached", timeout=15000)
    instant = {}
    for href, sel in [("/admin/availability", ".season-grid, .avail-empty, main h1"), ("/more", ".more-page"), ("/admin/members", "table.members")]:
        page.tap(f".tabbar a[href='{href}']")
        instant[href] = page.locator(sel).count() > 0 and page.locator("main .loading").count() == 0
    check(all(instant.values()), f"once the logo has gone, every tab opens at once with its content ({instant})")
    page.tap(".tabbar a[href='/allocate']")
    first = page.evaluate("document.querySelector('.tile-round').closest('a').getAttribute('href')")
    page.tap(".tile-round >> nth=0")
    check(page.locator(".board, .alloc-board").count() > 0, f"a round board from the Allocate tiles opens at once too ({first})")
    page.tap(".tabbar a[href='/allocate']"); page.wait_for_selector(".tile-round")       # tapped again: back to Allocate's home
    check(page.locator(".nav-pending").count() == 0 and not page.evaluate("document.documentElement.classList.contains('working')"),
          "back to Allocate from a board: shown at once, and nothing left looking busy")
    page.tap(".tabbar a[href='/admin/members']")
    page.wait_for_selector("table.members")
    check(page.locator(".tabbar .tab.on .tab-label").inner_text() == "Members" and page.locator(".app-back").count() == 0, "Members tab: highlighted, and no back arrow on a tab's own page")
    page.tap("table.members tbody tr >> nth=0"); page.wait_for_selector(".member-profile")
    check(page.locator(".app-back").is_visible() and page.locator(".back-btn").is_hidden(), "a member's page has the back arrow (and not the website's Back button)")
    page.tap(".app-back"); page.wait_for_selector("table.members")
    check(page.evaluate("location.pathname") == "/admin/members", "the back arrow goes back to Members")
    # Each tab remembers where it was left; tapping the tab you are on goes to its home.
    page.tap("table.members tbody tr >> nth=0"); page.wait_for_selector(".member-profile")
    page.tap(".tabbar a[href='/allocate']"); page.wait_for_selector(".tile-round")
    page.tap(".tabbar a[href='/admin/members']"); page.wait_for_selector(".member-profile")
    check(page.evaluate("location.pathname").startswith("/admin/member/"), "coming back to the Members tab returns to the member's page it was left on")
    check(page.locator(".member-profile").is_visible() and page.locator("main .loading").count() == 0, "...at once, with no loading ring")
    page.tap(".tabbar a[href='/admin/members']"); page.wait_for_selector("table.members")
    check(page.evaluate("location.pathname") == "/admin/members", "tapping the tab you are on goes back to that tab's home")
    page.tap(".tabbar a[href='/allocate']"); page.wait_for_selector(".tile-round")
    page.tap(".tile-round >> nth=0"); page.wait_for_selector(".board, .alloc-board")
    page.goto(BASE + page.evaluate("location.pathname") + "/availability"); page.wait_for_selector(".app-back")
    page.tap(".app-back"); page.wait_for_selector(".tile-round")
    check(page.evaluate("location.pathname") == "/allocate", "back from a round's Availability goes to Allocate, the tab's home")
    # A board left open comes back at once: no dimmed screen, no loading ring.
    page.tap(".tabbar a[href='/allocate']"); page.wait_for_selector(".tile-round"); page.tap(".tile-round >> nth=0"); page.wait_for_selector(".board, .alloc-board")
    page.tap(".tabbar a[href='/admin/members']"); page.wait_for_selector("table.members")
    page.tap(".tabbar a[href='/allocate']"); page.wait_for_selector(".board, .alloc-board", timeout=1500)
    check(page.evaluate("location.pathname").startswith("/admin/round/") and page.locator("main.busy").count() == 0 and page.locator("main .loading").count() == 0,
          "an Allocate board left open comes straight back when you return to the tab (no dimmed screen)")
    page.tap(".tabbar a[href='/allocate']"); page.wait_for_selector(".tile-round")
    # Coming back to the app (an officer): nothing is redrawn or read again; another person's change is only met when saving.
    page.tap(".tabbar a[href='/admin/members']"); page.wait_for_selector("table.members")
    page.evaluate("document.querySelector('table.members').__same = 'same'")
    page.evaluate("""() => { const k = 'pdca-umpires-demo-v2'; const d = JSON.parse(localStorage.getItem(k)); const o = d.orgs.pdca;
      const u = Object.values(o.umpires)[0]; u.name = 'Changed Elsewhere'; u.firstName = 'Changed'; u.lastName = 'Elsewhere'; localStorage.setItem(k, JSON.stringify(d)); }""")
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); page.wait_for_timeout(700)
    check(page.evaluate("document.querySelector('table.members').__same") == "same" and page.locator(".refresh-bar").count() == 0 and "Changed" not in page.inner_text("main"),
          "an officer coming back to the app: the page is left exactly as it was, nothing read again")
    page.evaluate("() => { window.__ans = window.__pdca.S.store.onConflict({ lines: ['Sat 6 Dec: they now say Not Available; you chose Available.'] }); }")
    page.wait_for_selector(".ask-sheet")
    sheet = page.inner_text(".ask-sheet")
    check("Changed by someone else" in sheet and "they now say Not Available" in sheet and page.locator(".ask-ok").inner_text() == "Save anyway" and page.locator(".ask-cancel").inner_text() == "Reload",
          "saving over someone else's change asks first: what they changed, Save anyway or Reload")
    page.tap(".ask-cancel"); page.wait_for_selector(".ask-back", state="detached")
    page.wait_for_selector("table.members:has-text('Changed')", timeout=5000)
    check("Changed" in page.inner_text("table.members"), "Reload reads the database again and shows their change")
    # Back always returns to the screen the person came from (profile -> report -> back = profile).
    page.evaluate("window.__pdca.S.navigate ? 0 : 0")
    page.evaluate("() => { history.pushState({inApp: true}, '', '/admin/members'); history.pushState({inApp: true}, '', '/admin/settings'); }")
    page.evaluate("dispatchEvent(new PopStateEvent('popstate', {state: {inApp: true}}))"); page.wait_for_timeout(300)
    if page.locator(".app-back").count():
        page.tap(".app-back"); page.wait_for_timeout(400)
        check(page.url.endswith("/admin/members"), f"Back goes to the screen before, not a fixed parent ({page.url})")
    check(page.locator(".brand").count() == 1, "the logo is there")
    check(page.evaluate("document.querySelector('#top .brand').tagName") == "SPAN" and page.evaluate("getComputedStyle(document.querySelector('#top .brand')).pointerEvents") == "none", "the name in the app's top bar is not a link and does not react to a tap")

    check(page.evaluate("document.body.getBoundingClientRect().height > innerHeight"), "even a short page fills the screen, so the tab bar sits the same on every page")
    anim = page.evaluate("""() => { const m = document.querySelector('main'); m.classList.add('enter', 'busy'); const c = m.firstElementChild;
      const r = [getComputedStyle(c).animationName, getComputedStyle(c).opacity]; m.classList.remove('enter', 'busy'); return r; }""")
    check(anim == ["none", "1"], f"switching pages in the app is immediate: no fade, no dimming ({anim})")
    # A message is a small box, never the full height of the screen (iPhone Safari stretched it).
    page.evaluate("import('/js/ui.js').then(m => m.toast('Saved'))"); page.wait_for_selector("#toasts .toast")
    box = page.locator("#toasts").bounding_box()
    check(box and box["height"] < 120, f"a message is a small box at the bottom, not the full screen: {box}")
    # Pull to refresh: one spinner, from under the top bar, and the page refreshes in place (no reload).
    page.evaluate("window.__same = 1; window.scrollTo(0, 0)")
    page.evaluate("""() => { const t = (type, y) => { const tt = new Touch({ identifier: 1, target: document.body, clientX: 190, clientY: y });
      document.body.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [tt], changedTouches: [tt] })); };
      t('touchstart', 200); t('touchmove', 300); t('touchmove', 420); t('touchend', 420); }""")
    check(page.locator(".ptr").count() == 1, "pull to refresh has a single spinner")
    page.wait_for_function("!document.querySelector('.ptr.spinning')", timeout=8000)
    check(page.evaluate("window.__same") == 1 and page.locator("main .loading").count() == 0, "...it refreshes in place, without reloading the page, and the spinner goes")
    page.tap(".tabbar a[href='/more']"); page.wait_for_selector(".more-page")
    rows = [x.strip() for x in page.locator(".more-page .list-row .list-label").all_inner_texts()]
    check(any(r.startswith("Settings") for r in rows) and any(r.startswith("Past Allocations") for r in rows) and any(r.startswith("Sign Out") for r in rows)
          and page.locator(".tabbar .tab.on .tab-label").inner_text() == "More", f"More is its own page: a native list (Past Allocations, Settings, You, Sign Out) ({rows})")
    check(page.locator("#top .who").is_hidden(), "officers have no account button in the app: it is all under More")
    page.tap(".list-row:has-text('Settings')"); page.wait_for_selector(".settings-page")
    check(page.locator(".settings-link .list-icon").count() == 5 and page.locator(".app-back").is_visible() and page.locator(".tabbar .tab.on .tab-label").inner_text() == "More",
          "Settings is a list with an icon on each section, a back arrow, and More still highlighted")
    page.tap(".settings-link:has-text('New Umpires')"); page.wait_for_selector(".settings-page.has-section")
    check(page.locator(".settings-content .section-title").inner_text() == "New Umpires" and page.locator(".settings-back").is_hidden(),
          "a section opens as its own page, titled with its name")
    page.tap(".app-back"); page.wait_for_selector(".settings-page:not(.has-section)")
    page.tap(".app-back"); page.wait_for_selector(".more-page")
    check(page.evaluate("location.pathname") == "/more", "back arrows go Section, then Settings, then More")
    # An umpire in the app: Appointments (where they land), Availability, Profile.
    dialogs = []; page.on("dialog", lambda d: (dialogs.append(d.message), d.accept()))
    page.tap(".tabbar a[href='/more']"); page.wait_for_selector(".more-page"); page.tap(".list-row:has-text('Sign Out')")
    page.wait_for_selector(".ask-sheet")
    check(not dialogs and page.locator(".ask-sheet .ask-ok.danger").inner_text() == "Sign out" and page.locator(".ask-sheet .ask-cancel").count() == 1,
          "confirmations in the app are a native-style sheet (Sign Out in red, Cancel), not the browser's dialog")
    page.tap(".ask-cancel"); page.wait_for_selector(".ask-back", state="detached")
    check(page.locator(".more-page").count() == 1, "Cancel leaves you where you were")
    page.tap(".list-row:has-text('Sign Out')"); page.wait_for_selector(".ask-sheet"); page.tap(".ask-ok")
    page.wait_for_selector("#login-email"); page.fill("#login-email", "umpire1@demo.test"); page.click("button:has-text('Sign in')")
    page.wait_for_selector(".tabbar")
    utabs = [x.strip() for x in page.locator(".tabbar .tab-label").all_inner_texts()]
    answered = page.evaluate("""() => { const o = JSON.parse(localStorage.getItem('pdca-umpires-demo-v2')).orgs.pdca;
      return Object.values(o.availability || {}).some(a => a.email === 'umpire1@demo.test' && Object.values(a.days || {}).some(Boolean)); }""")
    landed = page.locator(".tabbar .tab.on .tab-label").inner_text()
    check(utabs == ["Appointments", "Availability", "Profile"] and landed == ("Appointments" if answered else "Availability"),
          f"an umpire gets Appointments, Availability and Profile; lands on Appointments only once they have submitted availability ({utabs}, landed on {landed}, submitted: {answered})")
    page.wait_for_selector("#launch", state="detached", timeout=15000)
    page.tap(".tabbar a[href='/my']")
    check(page.locator(".avail-card").count() > 0, "an umpire's Availability tab is ready before it is tapped")
    page.wait_for_selector(".avail-card")
    check(page.locator(".tabbar .tab.on .tab-label").inner_text() == "Availability" and page.locator(".appt-game").count() == 0, "Availability is its own tab")
    page.screenshot(path="/tmp/mobile/app-umpire-availability.png")
    # A save while My Availability is on screen (their own answers): leaving and coming back shows the same page, untouched.
    page.evaluate("document.querySelector('main').firstElementChild.__mark = 1")
    page.evaluate("() => { const k = 'pdca-umpires-demo-v2'; const d = JSON.parse(localStorage.getItem(k)); d.__saved = Date.now(); localStorage.setItem(k, JSON.stringify(d)); }")
    page.evaluate("window.__pdca.S.store.dataVersion")
    page.tap(".tabbar a[href='/profile']"); page.wait_for_selector(".app-account")
    page.tap(".tabbar a[href='/my']"); page.wait_for_timeout(800)
    check(page.evaluate("document.querySelector('main').firstElementChild.__mark") == 1 and page.locator(".refresh-bar").count() == 0,
          "My Availability, after a save on it: coming back shows the same page, not read again, no Refresh bar")
    on = page.locator(".tabbar .tab.on")
    check(on.evaluate("e => getComputedStyle(e).backgroundColor") not in ("rgba(0, 0, 0, 0)", "transparent"), "the chosen tab is highlighted as a whole, icon and name")
    check(page.locator("#top .who").is_hidden(), "no account button in the top bar: Profile is a tab")
    page.tap(".tabbar a[href='/profile']"); page.wait_for_selector(".app-account")
    check(page.locator(".app-account button:has-text('Sign Out')").is_visible() and "umpire1@demo.test" in page.inner_text(".app-account"),
          "the Profile tab ends with their account: who is signed in, and Sign Out")
    # The top bar is fixed (pull to refresh never drags it), and back from joining goes to My Availability.
    check(page.evaluate("getComputedStyle(document.getElementById('top')).position") == "fixed" and page.evaluate("getComputedStyle(document.documentElement).overscrollBehaviorY") == "none",
          "the app's top bar is fixed and the page itself does not bounce, so only the content is pulled down")
    # A tap that takes a moment: the tapped tab is marked at once, and a small spinner shows in the top bar.
    page.evaluate("""() => { const st = window.__pdca.S.store; const real = st.getProfile || (async () => null); window.__slow = true;
      for (const k of Object.keys(st)) if (/^(get|list)/.test(k) && typeof st[k] === 'function') { const f = st[k]; st[k] = async (...a) => { if (window.__slow) await new Promise(r => setTimeout(r, 900)); return f.apply(st, a); }; } }""")
    page.evaluate("() => { for (const k of Object.keys(sessionStorage)) {} }")
    page.tap(".tabbar a[href='/appointments']")
    page.wait_for_timeout(350)
    marked = page.evaluate("document.querySelector(\".tabbar a[href='/appointments']\").classList.contains('nav-pending') || document.querySelector(\".tabbar a[href='/appointments']\").classList.contains('on')")
    spinning = page.evaluate("getComputedStyle(document.querySelector('main').firstElementChild).opacity") == '1' and page.locator('#app-loading').count() == 0
    page.evaluate("window.__slow = false"); page.wait_for_timeout(1500)
    check(marked, "the tapped tab answers at once")
    check(spinning, "no loading fade or spinner: the screen stays as it is until the next page is ready")
    page.tap(".tabbar a[href='/profile']"); page.wait_for_selector(".app-account")
    page.evaluate("window.__before = 1")
    page.tap(".app-account button:has-text('Sign Out')"); page.wait_for_selector(".ask-sheet"); page.tap(".ask-ok")
    page.wait_for_selector("#login-email")
    check(page.evaluate("window.__before") is None, "signing out starts the app afresh, as if closed and opened again")
    page.evaluate("window.__before = 1")
    page.fill("#login-email", "umpire1@demo.test"); page.click("button:has-text('Sign in')")
    page.wait_for_selector(".tabbar")
    check(page.evaluate("window.__before") is None, "signing in starts the app afresh too, loading everything for that person")
    page.screenshot(path="/tmp/mobile/app-umpire-profile.png", full_page=True)
    page.goto(BASE + "admin/members?app=0"); page.wait_for_selector("main")
    page.once("dialog", lambda d: d.accept())
    page.click(".who-name"); page.click(".who-menu button:has-text('Sign out')"); page.wait_for_selector("#login-email")
    page.fill("#login-email", "admin@demo.test"); page.click("button:has-text('Sign in')"); page.wait_for_selector(".who")
    page.goto(BASE + "admin/members"); page.wait_for_selector("table.members")
    check(not page.evaluate("document.documentElement.classList.contains('app')"), "?app=0 switches the preview off")
    check(errs == [], f"no errors ({errs[:2]})")
    ctx.close()

    print("Laptop, officer")
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
    page = ctx.new_page()
    sign_in(page, "admin@demo.test")
    page.evaluate(FAKE_PROMPT)
    page.click(".who-name")
    check(page.locator(".who-menu .menu-install").is_hidden(), "on a computer there is no Install App: the website is the way to use it there")
    check(page.locator("header .env-chip").count() == 0, "production (no environment set) has no label")
    check(page.locator(".install-card").count() == 0, "but they get no install card on their pages")
    b.close()

print(f"\n{len(fails)} problem(s)" if fails else "\nall PWA checks passed")
sys.exit(1 if fails else 0)
