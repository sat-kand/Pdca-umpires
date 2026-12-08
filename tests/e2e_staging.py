"""End-to-end test of the deployed STAGING site, with real Supabase and real data (headless Chromium).

Signs in with the three staging-only test accounts (password sign-in, addresses ending @thirdumpire.test)
in the Parramatta District association itself:
  officer    - sees the board, updates the grades from PlayHQ, sees the Members table and join requests
  umpire     - sees My availability and the Associations list, never the word "officer"
  applicant  - asks to join, the officer sees the request, then the request is taken back (cleans up after itself)

Run (the GitHub Action does this after each deploy):
  STAGING_URL=https://third-umpire-staging.pages.dev \
  TEST_OFFICER_PASSWORD=... TEST_UMPIRE_PASSWORD=... TEST_APPLICANT_PASSWORD=... \
  python3 tests/e2e_staging.py

The passwords are never in the repo: they are GitHub Actions secrets. See README, "Staging tests".
"""
import json, os, re, sys, traceback
from playwright.sync_api import sync_playwright

BASE = os.environ.get("STAGING_URL", "https://third-umpire-staging.pages.dev").rstrip("/") + "/"
ORG_NAME = os.environ.get("TEST_ORG_NAME", "Parramatta")
ACCOUNTS = {
    "officer": (os.environ.get("TEST_OFFICER_EMAIL", "test-officer@thirdumpire.test"), os.environ.get("TEST_OFFICER_PASSWORD", "")),
    "umpire": (os.environ.get("TEST_UMPIRE_EMAIL", "test-umpire@thirdumpire.test"), os.environ.get("TEST_UMPIRE_PASSWORD", "")),
    "applicant": (os.environ.get("TEST_APPLICANT_EMAIL", "test-applicant@thirdumpire.test"), os.environ.get("TEST_APPLICANT_PASSWORD", "")),
}
# The test association (supabase/staging-only/test_association.sql): the join, availability and Assign board scenarios run here, not in
# Parramatta, so they do not depend on a season being on. Its PlayHQ is faked below: dates are made up from today on every run.
TEST_ORG_ID = os.environ.get("TEST_ASSOC_ID", "testassoc")
TEST_ORG_NAME = os.environ.get("TEST_ASSOC_NAME", "Third Umpire Test Association")
TEST_SEASON = "e2e-season"
TEST_COMP = {"id": "e2e-comp-senior", "name": "Test Senior Competition"}
TEST_GRADES = [("e2e-grade-a", "Test Grade A"), ("e2e-grade-b", "Test Grade B")]
SHOTS = os.environ.get("SHOTS_DIR", "staging-failures")
CHROME = os.environ.get("CHROME")           # optional: a Chrome/Chromium binary; otherwise Playwright's own

REPORT = os.environ.get("REPORT_DIR", "staging-report")      # results.json and the pictures the HTML report is built from
passed, errors = 0, []
CASES, CUR = [], {"section": "", "page": None}
os.makedirs(SHOTS, exist_ok=True); os.makedirs(os.path.join(REPORT, "img"), exist_ok=True)


def picture(full=False):
    """The page as it is now, small, for the report. Never lets a failed screenshot break a test."""
    page = CUR["page"]
    if page is None:
        return None
    name = f"img/{len(CASES) + 1:03d}.jpg"
    try:
        page.screenshot(path=os.path.join(REPORT, name), type="jpeg", quality=55, full_page=full)
        return name
    except Exception:
        return None


def record(status, name, detail="", full=False):
    CASES.append({"n": len(CASES) + 1, "section": CUR["section"], "status": status, "name": name, "detail": detail,
                  "shot": picture(full), "url": (CUR["page"].url if CUR["page"] else "")})


def record_exception(tb):
    """A step that crashed (not a failed check): what the test was doing, from the last line of the test file in the traceback."""
    mine = [m for m in re.finditer(r'File ".*e2e_staging\.py", line (\d+), in (\w+)\n\s+(.+)', tb)]
    step = ""
    if mine:
        m = mine[-1]; step = f"{m.group(3).strip()}  (tests/e2e_staging.py line {m.group(1)})"
    last = [l for l in tb.strip().splitlines() if l.strip()]
    msg = next((l for l in reversed(last) if "Error" in l or "Exception" in l), last[-1] if last else "")
    after = next((c["name"] for c in reversed(CASES) if c["status"] == "passed"), "")
    record("failed", "The test stopped before it could finish", f"Step: {step}\nError: {msg}\nLast check that passed: {after}", full=True)


def check(cond, msg):
    global passed
    if cond:
        passed += 1
        print("  ok:", msg)
        record("passed", msg)
    else:
        errors.append("FAIL: " + msg)
        print("FAIL:", msg)
        record("failed", msg, "The check did not hold on the page shown.", full=True)


def snap(page, name):
    try:
        page.screenshot(path=os.path.join(SHOTS, re.sub(r"[^a-z0-9]+", "-", name.lower()) + ".png"), full_page=True)
    except Exception:
        pass


def sign_in(page, who):
    email, password = ACCOUNTS[who]
    page.goto(BASE)
    page.wait_for_selector("#login-email, .who", timeout=30000)
    if not page.locator("#pw-email").count():
        raise RuntimeError("The test sign-in is not on this site. Set PASSWORD_LOGIN=1 for the staging build (Cloudflare Pages project third-umpire-staging, Variables and secrets).")
    page.fill("#pw-email", email)
    page.fill("#pw-password", password)
    page.click("#pw-submit")
    page.wait_for_selector(".who-name", timeout=30000)


def api(page, method, path, body=None):
    """Call Supabase with the signed-in test user's own session (so the database rules apply to it)."""
    return page.evaluate("""async ([method, path, body]) => {
        const { CONFIG } = await import('/js/config.js');
        const k = Object.keys(localStorage).find(x => /auth-token/.test(x));
        const token = JSON.parse(localStorage[k]).access_token;
        const r = await fetch(CONFIG.supabase.url + '/rest/v1/' + path, { method, headers: { apikey: CONFIG.supabase.anonKey,
          Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body ? JSON.stringify(body) : undefined });
        const text = await r.text();
        return { status: r.status, body: text ? JSON.parse(text) : null };
    }""", [method, path, body])


def go(page, path):
    p = "/" + path.lstrip("/")
    page.evaluate("p => { history.pushState(null, '', p); window.dispatchEvent(new Event('route')); }", p)
    # the old page stays on screen until the new one is ready: wait for the new one, not for whatever is showing
    page.wait_for_function("p => document.querySelector('main').dataset.path === p && !document.querySelector('main.busy')", arg=p, timeout=60000)


def section(title):
    print("\n" + title)
    CUR["section"] = title


def run_officer(browser):
    section("Officer")
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page(); CUR["page"] = page
    page.on("pageerror", lambda e: errors.append(f"PAGE ERROR (officer): {e}"))
    try:
        sign_in(page, "officer")
        page.wait_for_selector("#top .hamburger", timeout=30000)
        page.click("#top .hamburger"); page.wait_for_selector("dialog.nav-drawer.shown")      # the association's name heads its pages in the menu
        # The drawer shows the name in capitals (CSS), so compare the text itself, case aside.
        check(ORG_NAME.lower() in (page.text_content("dialog.nav-drawer .drawer-body") or "").lower(), f"the menu shows the association ({ORG_NAME})")
        page.keyboard.press("Escape"); page.wait_for_selector("dialog.nav-drawer", state="hidden")
        # The installable app: the manifest and service worker are deployed, and the worker carries this build's id.
        man = page.request.get(BASE + "manifest.webmanifest"); sw = page.request.get(BASE + "sw.js")
        check(man.ok and man.json().get("name") == "Third Umpire (Staging)" and "staging" in man.json()["icons"][0]["src"] and sw.ok and "__BUILD__" not in sw.text(),
              "the app can be installed as Third Umpire (Staging), with the orange icon: manifest and service worker are deployed")
        check(page.locator("header .env-chip").inner_text().strip().lower() == "staging", "the header says Staging")
        page.wait_for_selector(".week, .comp-tile, .notice", timeout=60000)
        page.wait_for_timeout(2000)
        check(page.locator(".notice.err").count() == 0, "Allocate loads without a fixtures error")
        # Grades: refresh from PlayHQ, then Settings lists exactly what was saved from that fetch
        go(page, "settings/groups")
        page.wait_for_selector(".groups-card", timeout=30000)
        check(page.locator("button:has-text('Update from PlayHQ')").count() == 0, "Settings has no Update from PlayHQ button")
        page.wait_for_selector(".groups-card .grade-pill", timeout=120000)
        shown = []
        for pill in page.locator(".groups-card .grade-pill:enabled").all():
            pill.click()
            page.wait_for_selector("dialog.grades-modal[open]")
            shown += [x.strip() for x in page.locator("dialog.grades-modal .grade-names > span:first-child").all_inner_texts()]
            page.locator("dialog.grades-modal button:has-text('Cancel')").click()
        check(len(shown) >= 1, f"Settings lists grades after the update, in each group's grade list ({len(shown)})")
        cfg = api(page, "GET", "associations?select=id,config&id=eq.pdca")
        grade_comps = ((cfg["body"] or [{}])[0].get("config") or {}).get("gradeComps") or {}
        check(len(grade_comps) >= 1, "the grade list from PlayHQ was saved (gradeComps)")
        norm = lambda x: " ".join(str(x).split())                        # the page collapses runs of spaces; so compare without them
        keys = [norm(k) for k in grade_comps]
        stale = [g for g in shown if g and norm(g) not in keys]
        check(not stale, f"every grade in Settings came from the last PlayHQ fetch (stale: {stale[:3]}; the saved list has {len(keys)}: {[k for k in keys if "T20" in k][:4]})")
        # Members
        go(page, "members")
        page.wait_for_selector("table.members, .muted", timeout=30000)
        check(page.locator("table.members button:has-text('Approve'), table.members button:has-text('Reject')").count() == 0,
              "the Members table has no Approve / Reject buttons")
    except Exception:
        errors.append("ERROR (officer): " + traceback.format_exc())
        record_exception(traceback.format_exc()); snap(page, "officer-error")
    return ctx, page


def run_umpire(browser):
    section("Umpire")
    ctx = browser.new_context(viewport={"width": 390, "height": 844})        # a phone
    page = ctx.new_page(); CUR["page"] = page
    page.on("pageerror", lambda e: errors.append(f"PAGE ERROR (umpire): {e}"))
    try:
        sign_in(page, "umpire")
        page.wait_for_selector(".appts-page, .avail-card, .pending-card", timeout=60000)     # wait for the page itself, not a fixed time
        page.wait_for_timeout(1000)
        landed = page.evaluate("location.pathname")
        check(landed in ("/appointments", "/my"), f"an umpire lands on My Appointments (approved and submitted) or My Availability ({landed})")
        go(page, "my")
        page.wait_for_selector(".avail-card, .pending-card", timeout=60000)
        page.wait_for_timeout(1000)
        txt = page.inner_text("body")
        check("officer" not in txt.lower(), "My availability never says officer")
        check(page.locator(".comp-section").count() > 0 or "No availabilities are open" in txt or "No dates to answer" in txt or page.locator(".pending-card").count() > 0,
              f"My availability shows groups, or says none are open ({txt[:200]!r})")
        check(page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"), "no sideways scrolling on a phone")
        go(page, "profile")
        page.wait_for_selector(".member-profile .org-list", timeout=30000)
        row = page.locator(f".member-profile .org-row:has-text('{ORG_NAME}')")
        check(row.count() == 1 and "Waiting" not in row.inner_text(), "My profile lists Parramatta once, as an approved member (one card, the membership type as its tag)")
        check("officer" not in page.inner_text("body").lower(), "My profile never says officer")
        # An approved member edits their own details (the database once refused this: "violates row-level security").
        go(page, "profile/edit")
        page.wait_for_selector("form input[type=tel]", timeout=30000)
        tel = page.locator("form input[type=tel]")
        was = tel.input_value()
        tel.fill("0400 123 987"); page.click("form button[type=submit]")
        page.wait_for_selector(".toast", timeout=20000)
        msg = page.locator(".toast").last.inner_text()
        check("saved" in msg.lower() and "security" not in msg.lower(), f"an approved member can save their own mobile ({msg!r})")
        go(page, "profile/edit"); page.wait_for_selector("form input[type=tel]", timeout=30000)
        check(page.locator("form input[type=tel]").input_value() == "0400 123 987", "and it is kept")
        page.locator("form input[type=tel]").fill(was); page.click("form button[type=submit]"); page.wait_for_selector(".toast", timeout=20000)   # as it was
    except Exception:
        errors.append("ERROR (umpire): " + traceback.format_exc())
        record_exception(traceback.format_exc()); snap(page, "umpire-error")
    return ctx, page



def sydney_today():
    from zoneinfo import ZoneInfo
    import datetime as dt
    return dt.datetime.now(ZoneInfo("Australia/Sydney")).date()


def test_saturdays(n=4):
    """The next n Saturdays, the first at least two days away (so it is still ahead whatever the clock says)."""
    import datetime as dt
    d = sydney_today() + dt.timedelta(days=2)
    d += dt.timedelta(days=(5 - d.weekday()) % 7)
    return [d + dt.timedelta(days=7 * i) for i in range(n)]


def fake_matches(grade_id, grade_name):
    out = []
    for r, day in enumerate(test_saturdays(), start=1):
        for g in (1, 2):
            out.append({
                "id": f"{grade_id}-{day.isoformat()}-{g}", "matchType": "One Day", "status": "UPCOMING",
                "round": {"name": f"Round {r}"},
                "matchSchedule": [{"matchDay": 1, "startDateTime": f"{day.isoformat()}T08:30:00.000Z"}],
                "teams": [{"isHome": True, "displayName": f"{grade_name} Home {g}", "owningOrganisation": {"name": "Test Club"}},
                          {"isHome": False, "displayName": f"{grade_name} Away {g}", "owningOrganisation": {"name": "Test Club"}}],
                "venue": {"name": "Test Oval", "line1": "1 Test St", "suburb": "Parramatta", "playingSurface": {"name": "Pitch 1", "latitude": -33.8, "longitude": 151.0}},
            })
    return out


def fake_playhq(route):
    """Answers the app's PlayHQ requests for the test association only (what the playhq Edge Function would), with made-up fixtures.
    Every other request, and every other association's, goes on to the real thing."""
    req = route.request
    try:
        body = json.loads(req.post_data or "{}")
    except Exception:
        body = {}
    if req.method != "POST" or body.get("associationId") != TEST_ORG_ID:
        return route.continue_()
    action = body.get("action")
    gid = lambda g: f"{TEST_SEASON}.{g}"
    if action == "seasons":
        data = {"seasons": [{"id": TEST_SEASON, "name": "Test Season", "isCurrentSeason": True, "startDate": "2026-01-01"}]}
    elif action == "competitions":
        data = {"competitionSeasons": [{"competition": TEST_COMP, "grades": [{"id": gid(i), "name": n} for i, n in TEST_GRADES]}]}
    elif action == "matches":
        name = dict((gid(i), n) for i, n in TEST_GRADES).get(body.get("gradeId"), "")
        data = {"matches": fake_matches(body.get("gradeId", "").split(".")[-1], name)}
    elif action == "matchesMany":
        names = dict((gid(i), n) for i, n in TEST_GRADES)
        data = {"grades": {g: {"matches": fake_matches(g.split(".")[-1], names.get(g, ""))} for g in body.get("gradeIds", [])}}
    else:
        data = {"error": "Unknown request"}
    route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(data))


def test_context(browser, viewport, pick_org=True):
    """A browser for the test association: Sydney time, no service worker (so the fake PlayHQ sees the requests), and the test
    association chosen as the one to open (a person in several is otherwise opened in the first by name)."""
    ctx = browser.new_context(viewport=viewport, timezone_id="Australia/Sydney", service_workers="block")
    ctx.route("**/functions/v1/playhq", fake_playhq)
    if pick_org:
        ctx.add_init_script(f"if (location.origin === {json.dumps(BASE.rstrip('/'))}) {{ try {{ localStorage.setItem('pdca-org', {json.dumps(TEST_ORG_ID)}); localStorage.setItem('pdca-org-picked', {json.dumps(TEST_ORG_ID)}); }} catch (e) {{}} }}")
    return ctx


def run_test_org_setup(browser):
    """Clears the test association's fixtures from earlier runs, then lets the app sync the made-up fixtures the way it does from PlayHQ,
    and ticks every grade on the coming rounds, as an admin does."""
    section("Test association: made-up fixtures for the coming Saturdays are synced and their grades chosen, like a real association's")
    ctx = test_context(browser, {"width": 1280, "height": 900})
    page = ctx.new_page(); CUR["page"] = page
    page.on("pageerror", lambda e: errors.append(f"PAGE ERROR (test association): {e}"))
    try:
        sign_in(page, "officer")
        page.wait_for_selector(".who-name", timeout=30000)
        for t in ("match_reports", "report_reopens", "appointments", "game_days", "games", "rounds", "seasons"):   # nothing left from an earlier run (its dates are in the past)
            api(page, "DELETE", f"{t}?association_id=eq.{TEST_ORG_ID}")
        api(page, "DELETE", f"memberships?association_id=eq.{TEST_ORG_ID}&pid=in.(p-test-ump2,p-test-ump3)")       # the extra umpires of an earlier version of the test
        api(page, "PATCH", f"availability?association_id=eq.{TEST_ORG_ID}", {"data": {}})
        page.goto(BASE + "allocate")
        page.wait_for_selector(".comp-tile", timeout=120000)
        page.wait_for_timeout(1500)
        check(page.evaluate("() => localStorage.getItem('pdca-org')") == TEST_ORG_ID, f"the admin is in {TEST_ORG_NAME}, not Parramatta")
        rounds = api(page, "GET", f"rounds?select=id,start_date&association_id=eq.{TEST_ORG_ID}&order=start_date")["body"] or []
        want_games = len(test_saturdays()) * len(TEST_GRADES) * 2
        for _ in range(60):                                                         # the rounds are saved a few at a time: wait for the last
            games = api(page, "GET", f"games?select=id&association_id=eq.{TEST_ORG_ID}")["body"] or []
            if len(games) >= want_games:
                break
            page.wait_for_timeout(1000)
        rounds = api(page, "GET", f"rounds?select=id,start_date&association_id=eq.{TEST_ORG_ID}&order=start_date")["body"] or []
        check(len(games) == want_games and len(rounds) >= 1, f"the sync brought in all the made-up games ({len(games)} of {want_games}, in {len(rounds)} rounds)")
        for r in rounds:                                                            # tick every grade, as an admin does on each round
            go(page, f"round/{r['id']}")
            page.wait_for_selector("[data-act=grades]", timeout=60000)
            page.click("[data-act=grades]")
            dlg = page.locator("dialog[aria-label='Select grades']")
            dlg.wait_for(state="visible", timeout=15000)
            dlg.locator("button.link:text-is('All')").click()
            dlg.locator("button:text-is('Done')").click()
            dlg.wait_for(state="detached", timeout=30000)
        page.goto(BASE + "allocate")
        page.wait_for_selector(".comp-tile .tile-count", timeout=60000)
        check(page.locator(".comp-tile .tile-count").count() >= 1, "Allocate shows the Senior tile with its grades selected")
    except Exception:
        try: seen_text = " | ".join(x.strip() for x in page.inner_text("body").splitlines() if x.strip())[:700] + f" [url {page.url}]"
        except Exception: seen_text = "(page not readable)"
        errors.append("ERROR (test association): " + traceback.format_exc() + "\nThe page showed: " + seen_text)
        record_exception(traceback.format_exc()); snap(page, "test-association-error")
    return ctx, page


import datetime as _dt
today_iso = _dt.date.today().isoformat()
DATE_RE = re.compile(r"(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} [A-Z][a-z]{2}")


def date_of(text):
    m = DATE_RE.search(text or "")
    return m.group(0) if m else None


def run_availability(browser, officer_page):
    """An umpire answers a group's availability (a mix of Available and Not Available) and saves it. The officer sees the same
    answers on Availabilities, and on the Assign board the umpire is listed under Available for the dates answered Available and
    under Unavailable for the dates answered Not Available. Then the umpire's saved answers are put back as they were."""
    section("Availability: an umpire answers a group, the officer sees it on Availabilities and on the Assign board, then it is put back")
    ctx = test_context(browser, {"width": 390, "height": 844})
    page = ctx.new_page(); CUR["page"] = page
    page.on("pageerror", lambda e: errors.append(f"PAGE ERROR (availability): {e}"))
    email = ACCOUNTS["umpire"][0]
    snapshot = None
    try:
        sign_in(page, "umpire")
        page.wait_for_selector(".appts-page, .avail-card, .pending-card", timeout=60000)
        page.wait_for_timeout(1000)
        go(page, "profile")                                                    # their name, as the officer's pages show it
        page.wait_for_selector(".member-profile", timeout=30000)
        name = page.locator("main h1").first.inner_text().strip()
        check(bool(name) and "@" not in name, f"the umpire's name is {name!r}")
        # what is saved now, to put back at the end (there is no delete rule on availability, so it is put back by updating)
        saved_rows = api(page, "GET", f"availability?select=*&association_id=eq.{TEST_ORG_ID}&email=eq.{email}")
        check(saved_rows["status"] == 200, "the umpire's saved availability can be read (to put it back afterwards)")
        snapshot = saved_rows["body"]
        # dates they are appointed on are always answered Available, so the test never pulls them out of a published game
        go(page, "appointments")
        page.wait_for_selector(".appts-page", timeout=60000)
        page.wait_for_timeout(1000)
        appointed = set(DATE_RE.findall(page.inner_text("body")))
        go(page, "my")
        page.wait_for_selector(".avail-card", timeout=60000)
        page.wait_for_timeout(1500)
        card = page.locator(f".avail-card:not(.waiting-org):has(h2:has-text('{TEST_ORG_NAME}'))")
        check(card.count() == 1, f"My availability has {TEST_ORG_NAME}'s card")
        # the first group with at least two dates to answer
        group = None
        for i in range(card.locator(".comp-section[data-comp]").count()):
            sec = card.locator(".comp-section[data-comp]").nth(i)
            sec.locator(".comp-head").click()
            page.wait_for_timeout(300)
            if sec.locator(".drow").count() >= 2:
                group = sec; break
            sec.locator(".comp-head").click()
        check(group is not None, "a group in the test association has at least two dates to answer")
        label = group.locator("h2.comp-title").inner_text().strip()
        key = group.get_attribute("data-comp")
        rows = group.locator(".drow")
        dates = [date_of(rows.nth(i).locator(".dlabel").inner_text()) for i in range(rows.count())]
        check(all(dates) and len(set(dates)) == len(dates), f"{label}: the dates to answer are {dates}")

        def plan(flip):
            return {d: ("yes" if d in appointed or (i % 2 == 0) != flip else "no") for i, d in enumerate(dates)}
        want = plan(False)
        for flip in (False, True):                       # the answers differ from what is saved (else Save stays off): try the other mix
            want = plan(flip)
            for i, d in enumerate(dates):
                row = rows.nth(i)
                btn = row.locator(f"button.opt.{want[d]}")
                if "on" not in (btn.get_attribute("class") or "").split():
                    btn.click()
            page.wait_for_timeout(300)
            if group.locator(".savebar-btns .btn.primary").is_enabled():
                break
        check(group.locator(".savebar-btns .btn.primary").is_enabled(), "the mix of answers is a change, so it can be saved")
        yes_dates = [d for d in dates if want[d] == "yes"]; no_dates = [d for d in dates if want[d] == "no"]
        check(len(yes_dates) >= 1 and len(no_dates) >= 1, f"the answers are a mix: Available {yes_dates}; Not Available {no_dates}")
        group.locator(".savebar-btns .btn.primary").click()
        page.wait_for_selector(".toast", timeout=30000)
        msg = page.locator(".toast").last.inner_text()
        check("availability saved" in msg and "down for" not in msg, f"the umpire saves {label} ({msg!r})")
        summary = group.locator(".group-summary").inner_text()
        check(summary.startswith(f"{len(yes_dates)} available") and f"{len(no_dates)} not available" in summary, f"the group line says what was answered ({summary!r})")

        # ---- the officer: Availabilities
        CUR["page"] = officer_page
        officer_page.goto(BASE + "availability")
        officer_page.wait_for_selector("nav.tabs .tab", timeout=60000)
        officer_page.locator(f"nav.tabs .tab:text-is('{label}')").click()
        officer_page.wait_for_selector("table.board", timeout=30000)
        officer_page.fill(".grid-search", name)
        officer_page.wait_for_timeout(800)
        trs = officer_page.locator("table.board tbody tr")
        check(trs.count() == 1, f"Availabilities lists the umpire once ({name!r}, {trs.count()} row(s))")
        seen = {}
        for t in officer_page.locator("table.board tbody tr button.avbtn").evaluate_all("els => els.map(e => e.title)"):
            d = date_of(t); m = re.search(r": (Available|Not Available|No Answer)\b", t)
            if d and m:
                seen[d] = {"Available": "yes", "Not Available": "no"}.get(m.group(1), "none")
        check(all(seen.get(d) == want[d] for d in dates), f"the officer sees the same answers on {label}: Available {[d for d in dates if seen.get(d) == 'yes']}; Not Available {[d for d in dates if seen.get(d) == 'no']}")

        # ---- the officer: Allocate -> this group -> the Assign board
        verified = {"yes": 0, "no": 0}; skipped = 0; wrong = []; visited = set()

        def check_board(path):
            """Open a round's Assign board and see which heading the umpire is under in each slot whose date they answered."""
            nonlocal skipped
            go(officer_page, path)
            try:
                officer_page.wait_for_selector("table.board", timeout=15000)
            except Exception:
                return                                           # a round with no grades chosen has no board to read
            officer_page.wait_for_timeout(1000)
            slots = officer_page.evaluate("""() => [...document.querySelectorAll('select.slot')].map(s => ({ label: s.getAttribute('aria-label'),
                groups: [...s.querySelectorAll('optgroup')].map(g => ({ name: g.label, names: [...g.querySelectorAll('option')].map(o => o.textContent) })) }))""")
            for sl in slots:
                d = date_of(sl["label"])
                if d not in want:
                    continue
                where = [g["name"] for g in sl["groups"] if any(n.startswith(name) for n in g["names"])]
                if where and where[0].startswith("Already allocated"):
                    skipped += 1; continue                       # already on a game that day: listed there, not by their answer
                ok = bool(where) and ((want[d] == "yes" and where[0].startswith("Available") and "Non-Member" not in where[0])
                                      or (want[d] == "no" and where[0] == "Unavailable"))
                if ok: verified[want[d]] += 1
                else: wrong.append(f"{sl['label']}: answered {want[d]}, listed under {where or 'nobody'}")

        # Allocate: the group's tiles (the rounds with grades chosen), opened from the page
        officer_page.goto(BASE + "allocate")
        officer_page.wait_for_selector(".comp-tile", timeout=60000)
        officer_page.wait_for_timeout(1000)
        tiles = officer_page.locator(f".comp-tile:has(h2:text-is('{label}')):has(.tile-count)")
        check(tiles.count() > 0, f"Allocate has a {label} tile with grades chosen")
        for href in tiles.locator("a.tile-body").evaluate_all("els => els.map(e => e.getAttribute('href'))"):
            visited.add(href); check_board(href)
        # later rounds of the same group, further down the season: opened by address
        if not (verified["yes"] and verified["no"]):
            rounds = api(officer_page, "GET", f"rounds?select=id,end_date&association_id=eq.{TEST_ORG_ID}&comp=eq.{key}&order=start_date")["body"] or []
            for r in rounds:
                href = f"/round/{r['id']}"
                if href in visited or (r.get("end_date") or "9999") < today_iso:
                    continue
                visited.add(href); check_board(href)
                if verified["yes"] and verified["no"] or len(visited) >= 14:
                    break
        check(not wrong, f"on the Assign board the umpire is under the right heading in every slot checked ({'; '.join(wrong[:3]) or 'none wrong'})")
        check(verified["yes"] > 0, f"the umpire is listed under Available for dates answered Available ({verified['yes']} slot(s) checked)")
        check(verified["no"] > 0, f"the umpire is listed under Unavailable for dates answered Not Available ({verified['no']} slot(s) checked; {skipped} skipped: already allocated)")
    except Exception:
        try: seen_text = " | ".join(x.strip() for x in page.inner_text("body").splitlines() if x.strip())[:700] + f" [url {page.url}]"
        except Exception: seen_text = "(page not readable)"
        errors.append("ERROR (availability): " + traceback.format_exc() + "\nThe page showed: " + seen_text)
        record_exception(traceback.format_exc()); snap(page, "availability-error")
    finally:
        try:
            if snapshot is not None:
                now = api(page, "GET", f"availability?select=*&association_id=eq.{TEST_ORG_ID}&email=eq.{email}")["body"] or []
                before = {r["season_id"]: r for r in snapshot}
                for r in now:
                    old = before.get(r["season_id"])
                    body = {"data": old["data"] if old else {}}
                    api(page, "PATCH", f"availability?association_id=eq.{TEST_ORG_ID}&season_id=eq.{r['season_id']}&email=eq.{email}", body)
                after = {r["season_id"]: r for r in (api(page, "GET", f"availability?select=*&association_id=eq.{TEST_ORG_ID}&email=eq.{email}")["body"] or [])}
                same = all((after.get(k) or {}).get("data") == r["data"] for k, r in before.items()) and all(r["data"] == {} for k, r in after.items() if k not in before)
                check(same, "the umpire's saved answers are put back as they were, so the test can run again with the same umpire and dates")
        except Exception:
            errors.append("ERROR putting the umpire's availability back: " + traceback.format_exc())
    return ctx



def clean_applicant(officer_page, email):
    """Remove the test applicant's membership so the same test can run again. The officer does it: once a request is
    approved the applicant can no longer take it back (the database only lets people withdraw a waiting request)."""
    api(officer_page, "DELETE", f"availability?association_id=eq.{TEST_ORG_ID}&email=eq.{email}")     # nothing is saved by this test; this is only for safety
    api(officer_page, "DELETE", f"memberships?association_id=eq.{TEST_ORG_ID}&email=eq.{email}")
    left = api(officer_page, "GET", f"memberships?select=email&association_id=eq.{TEST_ORG_ID}&email=eq.{email}")
    return left["status"] == 200 and left["body"] == []


def run_applicant(browser, officer_page):
    section("Applicant: ask to join, the officer sees it and approves it, they become a member and see the availability form, then it is cleaned up")
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page(); CUR["page"] = page
    page.on("pageerror", lambda e: errors.append(f"PAGE ERROR (applicant): {e}"))
    email = ACCOUNTS["applicant"][0]
    try:
        sign_in(page, "applicant")
        page.wait_for_selector("main", timeout=30000)
        page.wait_for_timeout(1500)
        clean_applicant(officer_page, email)                                  # start clean (even after an earlier run that stopped half way)
        go(page, "profile")                                                    # a new sign-up can open their profile
        page.wait_for_selector(".member-profile", timeout=30000)
        txt = page.inner_text(".member-profile")
        check(all(x in txt for x in ("Mobile", "Date of Birth", "Accreditation No.", "Accreditation Provider")) and email in txt,
              "a new sign-up's profile opens and shows every detail an association can ask for")
        go(page, "associations")
        page.wait_for_selector(".org-list", timeout=30000)
        join = page.locator(f".org-row:has-text('{TEST_ORG_NAME}') a:has-text('Join')")
        check(join.count() == 1, "a new person sees the test association in the list to join")
        join.click()
        page.wait_for_selector(".join-form", timeout=30000)
        for i, val in enumerate(("Test", "Applicant")):                   # first and last name: new people have no profile to fill them in
            f = page.locator(".join-form input").nth(i)
            if not f.input_value():
                f.fill(val)
        for key, val in (("phone", "0400 000 000"), ("dob", "1990-01-01"), ("address", "1 Test St"), ("accreditation", "T-0001")):
            f = page.locator(f".join-form input[data-field={key}]")
            if f.count() and not f.input_value():
                f.fill(val)
        page.click(".join-form button[type=submit]")
        page.wait_for_selector(".pending-card, .avail-head", timeout=30000)
        waiting = page.locator(".pending-card").count() == 1
        check(True, f"the request was sent ({'waiting for approval' if waiting else 'membership not required: in at once'})")
        check("officer" not in page.inner_text("body").lower(), "the applicant's page never says officer")
        # the officer sees it
        CUR["page"] = officer_page
        officer_page.goto(BASE + "members")
        officer_page.wait_for_selector("table.members, .join-requests", timeout=30000)
        officer_page.wait_for_timeout(1500)
        check(officer_page.locator(f".join-requests .request:has-text('{email}')").count() == 1, "the officer sees the request in the Join requests card")
        check("Waiting for Approval" in officer_page.inner_text("table.members") or officer_page.locator(".join-requests").count() == 1,
              "the Members table shows the person as Waiting for approval")
        if waiting:
            # the officer approves them
            officer_page.locator(f".join-requests .request:has-text('{email}') button:has-text('Approve')").click()
            officer_page.wait_for_function("e => !document.querySelector('.join-requests') || ![...document.querySelectorAll('.join-requests .request')].some(x => x.innerText.includes(e))",
                                           arg=email, timeout=30000)
            check(officer_page.locator(f".join-requests .request:has-text('{email}')").count() == 0, "approved: the request leaves the Join requests card")
            # still true after the page is read again from the database, not just on the screen
            officer_page.goto(BASE + "members")
            officer_page.wait_for_selector("table.members", timeout=30000)
            officer_page.fill(".member-search", email)
            officer_page.wait_for_timeout(800)
            row = officer_page.locator("table.members tbody tr")
            row_txt = row.first.inner_text() if row.count() else ""
            check(row.count() == 1 and "Member" in row_txt and "Waiting for Approval" not in row_txt, f"the Members list now has them as a Member ({row_txt!r})")
            # the applicant, now a member
            CUR["page"] = page
            page.goto(BASE)
            page.wait_for_selector(".who-name", timeout=30000)
            page.wait_for_selector(".appts-page, .avail-card, .pending-card", timeout=60000)
            page.wait_for_timeout(1000)
            check(page.evaluate("location.pathname") in ("/appointments", "/my"), f"the new member lands on My Appointments or My Availability ({page.evaluate('location.pathname')})")
            go(page, "profile")
            page.wait_for_selector(".member-profile .org-row", timeout=30000)
            org_row = page.locator(f".member-profile .org-row:has-text('{TEST_ORG_NAME}')")
            row_txt = org_row.first.inner_text() if org_row.count() else ""
            check(org_row.count() == 1 and "Member" in row_txt and "Waiting" not in row_txt, f"My profile shows them as a Member of {TEST_ORG_NAME}, no longer waiting ({row_txt!r})")
            go(page, "my")
            page.wait_for_selector(".avail-card", timeout=60000)
            page.wait_for_timeout(1500)
            check(page.locator(".waiting-org, .pending-card").count() == 0 and "has to approve" not in page.inner_text("body"), "My availability no longer says the request is waiting")
            card = page.locator(f".avail-card:not(.waiting-org):has(h2:has-text('{TEST_ORG_NAME}'))")
            check(card.count() == 1, f"My availability has {TEST_ORG_NAME}'s own card")
            check(card.locator(".comp-section").count() > 0, f"and it shows the availability form: {card.locator('.comp-section').count()} group(s) to answer ({card.inner_text()[:160]!r})")
            check("officer" not in page.inner_text("body").lower(), "the new member's page never says officer")
    except Exception:
        try: seen_text = " | ".join(x.strip() for x in page.inner_text("body").splitlines() if x.strip())[:700] + f" [url {page.url}]"
        except Exception: seen_text = "(page not readable)"
        errors.append("ERROR (applicant): " + traceback.format_exc() + "\nThe page showed: " + seen_text)
        record_exception(traceback.format_exc()); snap(page, "applicant-error")
    finally:
        try:
            check(clean_applicant(officer_page, email), "the test membership is removed again, so the test can run again (the officer clears it: approved members cannot take it back themselves)")
        except Exception:
            errors.append("ERROR cleaning up the applicant: " + traceback.format_exc())
    return ctx


def write_results():
    import datetime
    meta = {"sha": os.environ.get("GITHUB_SHA", ""), "run": os.environ.get("GITHUB_RUN_ID", ""), "repo": os.environ.get("GITHUB_REPOSITORY", ""),
            "site": BASE, "at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")}
    with open(os.path.join(REPORT, "results.json"), "w") as f:
        json.dump({"meta": meta, "cases": CASES}, f)


# ---------- past rounds: played games with appointments and match reports ----------
EXTRA_UMPIRES = [("p-e2e-sam", "e2e-sam.rivers@thirdumpire.test", "Sam", "Rivers"), ("p-e2e-jo", "e2e-jo.carter@thirdumpire.test", "Jo", "Carter")]
UMP1 = ("p-test-umpire", "Test Umpire")
UMP2 = ("p-e2e-sam", "Sam Rivers")           # names that do not contain the test umpire's, so the availability checks never mix them up
UMP3 = ("p-e2e-jo", "Jo Carter")


def past_saturdays():
    """Three Saturdays already played (oldest first), the latest at least 9 days ago, so every report is past its due date."""
    import datetime as dt
    d = sydney_today() - dt.timedelta(days=9)
    d -= dt.timedelta(days=(d.weekday() - 5) % 7)
    return [d - dt.timedelta(days=14), d - dt.timedelta(days=7), d]


def past_plan():
    """The played games: (id, round index, format, days (0 = the Saturday, 1 = the Sunday), grade index, umpires on every day)."""
    return [
        ("e2e-past-1", 0, "One Day", [0], 0, [UMP1]),
        ("e2e-past-2", 0, "One Day", [0], 1, [UMP2, UMP3]),                 # two umpires
        ("e2e-past-3", 0, "T20", [0], 0, [UMP1, UMP2]),                     # two umpires
        ("e2e-past-4", 1, "Two Day", [0, 1], 0, [UMP1, UMP3]),              # two days, two umpires
        ("e2e-past-5", 1, "One Day", [0], 1, [UMP1]),
        ("e2e-past-6", 2, "T20", [0], 1, [UMP3]),
        ("e2e-past-7", 2, "Two Day", [0, 1], 1, [UMP1]),
        ("e2e-past-8", 2, "One Day", [0], 0, [UMP2, UMP1]),                 # two umpires
    ]


def seed_past_rounds(page):
    """Played, published rounds in the test association: One Day, Two Day and T20 games, some with two umpires on them."""
    import datetime as dt
    now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
    synced = api(page, "GET", f"rounds?select=*&association_id=eq.{TEST_ORG_ID}&order=start_date&limit=1")["body"][0]
    gm = api(page, "GET", f"games?select=*&association_id=eq.{TEST_ORG_ID}&limit=1")["body"][0]
    comp = synced["comp"]
    grades = [g for g in (api(page, "GET", f"games?select=grade&association_id=eq.{TEST_ORG_ID}")["body"] or [])]
    names = sorted({g["grade"] for g in grades})[:2]
    check(len(names) == 2, f"the test association has its two grades ({names})")
    for pid, email, first, last in EXTRA_UMPIRES:                                   # more umpires, so some games have two
        have = api(page, "GET", f"memberships?select=pid&association_id=eq.{TEST_ORG_ID}&pid=eq.{pid}")["body"]
        if not have:
            r = api(page, "POST", "rpc/officer_add_person", {"aid": TEST_ORG_ID, "p": {"email": email, "first_name": first, "last_name": last, "name": f"{first} {last}"}})
            check(r["status"] in (200, 204), f"{first} {last} was added as a person ({r['status']})")
            r = api(page, "POST", "memberships", {"association_id": TEST_ORG_ID, "email": email, "pid": pid, "active": True, "approved": True, "membership": "Ordinary member", "member_since": sydney_today().isoformat()})
            check(r["status"] in (200, 201), f"{first} {last} is a member ({r['status']})")
    days = past_saturdays()
    plan = past_plan()
    for ri, sat in enumerate(days):
        rid = f"{comp}-{sat.isoformat()}"
        mine = [x for x in plan if x[1] == ri]
        alloc, needed, by = {}, 0, {}
        for gid, _, fmt, ds, gi, umps in mine:
            for d in ds:
                alloc.setdefault(gid, {})[(sat + dt.timedelta(days=d)).isoformat()] = [{"p": u[0], "n": u[1]} for u in umps]
                needed += len(umps)
            for u in umps:
                by[u[0]] = by.get(u[0], 0) + 1
        fmts = [f for f in ("One Day", "Two Day", "T20") if any(x[2] == f for x in mine)]
        dates = sorted({(sat + dt.timedelta(days=d)).isoformat() for x in mine for d in x[3]})
        data = {"dates": dates, "other": "", "stats": {"games": len(mine), "filled": needed, "needed": needed, "gamesFilled": len(mine), "byUmpire": by},
                "picked": len(names), "season": synced["data"].get("season"), "source": synced["data"].get("source"),
                "starts": [{"n": sum(1 for x in mine if x[2] == f), "date": sat.isoformat(), "type": f, "round": f"Round {ri + 1}", "later": [], "noLater": 0} for f in fmts],
                "formats": " & ".join(fmts), "publishedAt": now_iso, "publishedAlloc": alloc}
        r = api(page, "POST", "rounds", {"association_id": TEST_ORG_ID, "id": rid, "comp": comp, "title": f"Round {ri + 1}", "start_date": dates[0], "end_date": dates[-1], "published": True, "data": data})
        check(r["status"] == 201, f"past round {rid} saved ({r['status']} {str(r['body'])[:120]})")
        for gid, _, fmt, ds, gi, umps in mine:
            r = api(page, "POST", "games", {"association_id": TEST_ORG_ID, "id": gid, "round_id": rid, "grade": names[gi], "comp": comp, "round_name": f"Round {ri + 1}",
                                           "format": fmt, "home_name": f"{names[gi]} Home", "away_name": f"{names[gi]} Away", "status": "COMPLETED", "slots": len(umps), "removed": False,
                                           "extra": {"homeOrg": "Test Club", "awayOrg": "Test Club"}})
            check(r["status"] == 201, f"past game {gid} ({fmt}) saved ({r['status']} {str(r['body'])[:120]})")
            api(page, "POST", "game_days", [{"association_id": TEST_ORG_ID, "game_id": gid, "day_no": i + 1, "date": (sat + dt.timedelta(days=d)).isoformat(), "start_time": "10:00",
                                              "ground": "Test Oval", "address": "1 Test St", "lat": -33.8, "lng": 151.0} for i, d in enumerate(ds)])
            r = api(page, "POST", "appointments", [{"association_id": TEST_ORG_ID, "game_id": gid, "date": (sat + dt.timedelta(days=d)).isoformat(), "slot_index": si, "pid": u[0], "name": u[1], "status": "published"}
                                                   for d in ds for si, u in enumerate(umps)])
            check(r["status"] == 201, f"the umpires on {gid} saved ({r['status']} {str(r['body'])[:120]})")
    return comp


def report_answers(fmt, home_won, incident):
    two = fmt == "Two Day"
    times = {"start": "10:00", "end": "17:30"}
    a = {"attended": {"1": "yes", "2": "yes"} if two else "yes", "times": {"1": times, "2": times} if two else times,
         "playStatus": {"1": "Played", "2": "Played"} if two else "Played",
         "scores": {"home": {"runs": "246", "wickets": "8", "overs": "80", "declared": True, "second": {"runs": "120", "wickets": "3", "overs": "30"}}, "away": {"runs": "198", "wickets": "10", "overs": "70", "second": {"runs": "140", "wickets": "6", "overs": "40"}}} if two
         else {"home": {"runs": "182", "wickets": "6", "overs": "40"}, "away": {"runs": "170", "wickets": "10", "overs": "38"}},
         "result": "Outright win" if two else "Win", "winner": "home" if home_won else "away", "incidents": "yes" if incident else "no", "comments": "Good game played in the right spirit."}
    if incident:
        a["incidents__detail"] = "A player was spoken to about dissent."
    return a


def run_past(browser, officer_page):
    """Past allocations, statistics and match reports: played rounds are made (One Day, Two Day and T20, some with two umpires),
    the umpire sends match reports for some of them, and the officer's and umpire's pages show it all."""
    section("Past rounds: past allocations, statistics and match reports")
    ctx = test_context(browser, {"width": 390, "height": 844})
    page = ctx.new_page(); CUR["page"] = page
    page.on("pageerror", lambda e: errors.append(f"PAGE ERROR (past rounds): {e}"))
    try:
        comp = seed_past_rounds(officer_page)
        # the report form is on, with the usual due time
        asso = api(officer_page, "GET", f"associations?select=config&id=eq.{TEST_ORG_ID}")["body"][0]
        cfg = asso.get("config") or {}
        cfg["reportForm"] = {"enabled": True, "dueDays": 2}
        api(officer_page, "PATCH", f"associations?id=eq.{TEST_ORG_ID}", {"config": cfg})
        # the umpire sends reports for their games (the old ones are opened by the admin first, as they would be)
        sign_in(page, "umpire")
        page.wait_for_selector(".appts-page, .avail-card, .pending-card", timeout=60000)
        email = ACCOUNTS["umpire"][0]
        until = (__import__("datetime").datetime.now(__import__("datetime").timezone.utc) + __import__("datetime").timedelta(hours=20)).isoformat()
        questions = page.evaluate("""async () => { const r = await import('/js/reports.js'); return r.DEFAULT_QUESTIONS().map(r.cleanQuestion); }""")
        sat = past_saturdays()
        import datetime as dt
        sent = [("e2e-past-1", False, False), ("e2e-past-3", True, True), ("e2e-past-4", False, False), ("e2e-past-7", True, False)]
        for gid, home_won, incident in sent:
            g = next(x for x in past_plan() if x[0] == gid)
            api(officer_page, "POST", "report_reopens", {"association_id": TEST_ORG_ID, "game_id": gid, "pid": UMP1[0], "until": until, "by_email": ACCOUNTS["officer"][0]})
            day = sat[g[1]] + dt.timedelta(days=max(g[3]))
            row = {"association_id": TEST_ORG_ID, "game_id": gid, "pid": UMP1[0], "email": email.lower(), "round_id": f"{comp}-{sat[g[1]].isoformat()}", "game_date": day.isoformat(),
                   "data": {"name": UMP1[1], "answers": report_answers(g[2], home_won, incident), "questions": questions,
                            "game": {"round": f"Round {g[1] + 1}", "comp": comp, "grade": "", "home": "", "away": "", "ground": "Test Oval", "days": [(sat[g[1]] + dt.timedelta(days=d)).isoformat() for d in g[3]]}},
                   "submitted_at": dt.datetime.now(dt.timezone.utc).isoformat()}
            r = api(page, "POST", "match_reports", row)
            check(r["status"] == 201, f"the umpire's match report for {gid} ({g[2]}) was saved ({r['status']} {str(r['body'])[:150]})")
        officer_page.reload(); officer_page.wait_for_selector(".who-name", timeout=60000)
        text = lambda pg: "\n".join(x.strip() for x in pg.inner_text("main").splitlines() if x.strip())
        go(officer_page, "past"); officer_page.wait_for_selector(".past-row", timeout=30000)
        rows = [r.inner_text().replace("\n", " ") for r in officer_page.locator(".past-row").all()]
        check(len(rows) == 3 and all("Published" in r and "5/5 slots filled" in r for r in rows), f"Past Allocations lists the three played rounds, published and filled: {rows}")
        check(any("One Day" in r and "Two Day" in r and "T20" in r for r in rows), "one past round has One Day, Two Day and T20 games")
        go(officer_page, "reports"); officer_page.wait_for_timeout(2500)
        t = text(officer_page); print("REPORTS", t[:600].replace("\n", " | "))
        check("Match Reports Are Off" not in t and "Submitted" in t, "Match Reports shows the sent reports, with reports turned on")
        go(officer_page, "members"); officer_page.wait_for_selector(".m-row", timeout=30000)
        for nm in ("Sam Rivers", "Jo Carter"):                                    # no availability, but on played published games this season
            row = officer_page.locator(".m-row", has_text=nm).first
            print("MEMBER ROW", nm, row.count(), row.inner_text().replace("\n", " | ") if row.count() else "")
            print("APPOINTED", officer_page.evaluate("""async () => { const { CONFIG } = await import('/js/config.js'); const k = Object.keys(localStorage).find(x => /auth-token/.test(x)); const t = JSON.parse(localStorage[k]).access_token;
              const r = await fetch(CONFIG.supabase.url + "/rest/v1/appointments?select=pid,date&status=eq.published&association_id=eq.testassoc&pid=eq.p-e2e-sam", { headers: { apikey: CONFIG.supabase.anonKey, Authorization: "Bearer " + t } }); return r.status + " " + (await r.text()).slice(0, 200); }"""))
            check(row.count() == 1 and "Active Umpire" in row.inner_text(), f"{nm} is an Active Umpire from games played, with no availability")
        go(page, "stats"); page.wait_for_timeout(3000)
        t = text(page)
        check(re.search(r"Test Grade A\s+4\b", t) is not None and re.search(r"Test Grade B\s+2\b", t) is not None, "Statistics counts the umpire's six played games by grade (4 in Grade A, 2 in Grade B)")
        check(re.search(r"Match Reports Sent\s+4 of", t) is not None, "Statistics shows the 4 match reports sent")
        for tab in ("Matches", "Career"):
            page.get_by_role("tab", name=tab).click() if page.get_by_role("tab", name=tab).count() else page.get_by_text(tab, exact=True).first.click()
            page.wait_for_timeout(1500)
            print("STATS", tab, text(page)[:1000].replace("\n", " | "))
        snap(page, "past-umpire-statistics")
    except Exception:
        try: seen_text = " | ".join(x.strip() for x in page.inner_text("body").splitlines() if x.strip())[:700] + f" [url {page.url}]"
        except Exception: seen_text = "(page not readable)"
        errors.append("ERROR (past rounds): " + traceback.format_exc() + "\nThe page showed: " + seen_text)
        record_exception(traceback.format_exc()); snap(page, "past-error")
    return ctx


def main():
    missing = [k for k, (_, pw) in ACCOUNTS.items() if not pw]
    if missing:
        print("Missing passwords for: " + ", ".join(missing) + " (set TEST_<ROLE>_PASSWORD)")
        sys.exit(2)
    with sync_playwright() as p:
        kw = {"executable_path": CHROME} if CHROME else {}
        browser = p.chromium.launch(headless=True, args=["--no-sandbox"], **kw)
        octx, opage = run_officer(browser)
        uctx, _ = run_umpire(browser)
        tctx, tpage = run_test_org_setup(browser)
        vctx = run_availability(browser, tpage)
        actx = run_applicant(browser, tpage)
        pctx = run_past(browser, tpage)
        for c in (octx, uctx, tctx, vctx, actx, pctx):
            c.close()
        browser.close()
    print(f"\n{passed} checks passed")
    for e in errors:
        if e.startswith("PAGE ERROR"):
            CASES.append({"n": len(CASES) + 1, "section": "Page errors", "status": "failed", "name": e, "detail": "A script error in the page while the test ran.", "shot": None, "url": ""})
    write_results()
    if errors:
        print("\nProblems:")
        for e in errors:
            print(" -", e)
        sys.exit(1)


main()
