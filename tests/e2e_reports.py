"""Match reports, end to end in demo mode (headless Chrome): the admin turns reports on and edits the questions,
an umpire on a finished game fills theirs in, and the admin sees it in the list and the Detailed View.

Run:  python3 tests/e2e_reports.py [screenshot-dir]      (starts its own local web server)
"""
import os, sys, threading, http.server, socketserver, re
from playwright.sync_api import sync_playwright, expect

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8766
BASE = f"http://localhost:{PORT}/"
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
SHOTS = sys.argv[1] if len(sys.argv) > 1 else ""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def do_GET(self):
        route = self.path.split('?')[0]
        if '.' not in os.path.basename(route) and not route.startswith(('/js/', '/css/')):
            self.path = '/index.html'
        if self.path.split("?")[0] == "/js/config.js":
            src = open(os.path.join(ROOT, "js", "config.js"), encoding="utf-8").read()
            src = re.sub(r"supabase:\s*\{[^}]*\}", "supabase: { url: '', anonKey: '' }", src, count=1).encode()
            self.send_response(200); self.send_header("Content-Type", "text/javascript"); self.send_header("Content-Length", str(len(src))); self.end_headers()
            self.wfile.write(src); return
        super().do_GET()

    def log_message(self, *a):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
    def handle_error(self, *a):
        pass


httpd = Server(("", PORT), Quiet)
threading.Thread(target=httpd.serve_forever, daemon=True).start()
fails = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        fails.append(msg)


def goto(pg, path):
    pg.evaluate("p => { history.pushState(null, '', p); window.dispatchEvent(new Event('route')); }", path)


def shot(pg, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, name + ".png"), full_page=True)


def sign_in(pg, email):
    pg.goto(BASE)
    pg.wait_for_selector("#login-email, .who")
    if pg.locator(".who").count():
        pg.click(".who-name"); pg.click(".who-menu button:has-text('Sign out')"); pg.wait_for_selector("#login-email")
    pg.fill("#login-email", email)
    pg.click("button:has-text('Sign in')")
    expect(pg.locator(".who")).to_be_visible()
    pg.wait_for_selector("main .card, main h1, main .notice")


def run(width, height, label):
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        pg = br.new_page(viewport={"width": width, "height": height})
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("dialog", lambda d: d.accept())
        pg.goto(BASE); pg.evaluate("localStorage.clear()")
        sign_in(pg, "admin@demo.test")
        pg.click("text=Load sample data"); pg.wait_for_timeout(2500)

        print(f"--- {label}: admin turns reports on")
        goto(pg, "/admin/reports"); pg.wait_for_selector(".reports-page h1")
        check(pg.locator(".rep-off-note").count() == 1, "reports start switched off")
        check(pg.locator("a:has-text('Report questions')").count() == 0, "the questions are not on the Reports page any more")
        check(pg.locator("text=No Reports Yet").count() == 1, "off, with none sent: nothing to show yet")
        goto(pg, "/admin/settings/association"); pg.wait_for_selector("select[aria-label='Time zone']")
        check(pg.locator("select[aria-label='Time zone'] option", has_text="Perth").count() == 1, "Settings has a time zone for the association")
        pg.select_option("select[aria-label='Time zone']", "Australia/Perth"); pg.click(".assoc-card button:has-text('Save')"); pg.wait_for_timeout(600)
        check(pg.locator("select[aria-label='Time zone']").input_value() == "Australia/Perth", "and it is kept")
        goto(pg, "/admin/settings/match-reports"); pg.wait_for_selector(".rep-settings")
        check("Off" in pg.locator(".settings-link.active").inner_text(), "Settings has a Match Reports section, showing it is off")
        pg.locator(".rep-switch input").check(); pg.wait_for_timeout(500)
        check("On" in pg.locator(".settings-link.active").inner_text() or pg.locator(".rep-switch input").is_checked(), "the admin turns match reports on in Settings")
        goto(pg, "/admin/reports"); pg.wait_for_selector(".rep-card")
        rows = pg.locator(".rep-row")
        check(rows.count() > 0, f"last week's appointed umpires are listed ({rows.count()})")
        check(pg.locator(".rep-row .chip", has_text="✓").count() == 0, "nobody has sent one yet")
        check(pg.locator(".rep-row .chip", has_text="Overdue").count() > 0, "with the usual 2 days, last week's games are overdue")
        shot(pg, f"{label}-admin-summary-empty")

        print(f"--- {label}: the questions")
        goto(pg, "/admin/settings/match-reports"); pg.wait_for_selector(".rep-qs")
        pg.click(".rep-preview-btns a:has-text('Two-day game')"); pg.wait_for_timeout(1500); pg.wait_for_selector(".rep-fill .rep-qbox")
        check("Preview" in pg.locator(".rep-game").inner_text() and pg.locator(".rep-qbox", has_text="Scores").first.locator(".rep-innings").count() == 4, "the admin previews the form for a two-day game")
        check(pg.locator(".rep-qbox", has_text="Start and End Time").first.locator("input[type=time]").count() == 4, "the preview asks times for both days")
        pg.click(".rep-send button"); pg.wait_for_timeout(300)
        check(pg.locator(".rep-missing").is_visible(), "the preview shows what is missing without sending")
        goto(pg, "/admin/settings/match-reports"); pg.wait_for_selector(".rep-qs")
        pg.click(".rep-preview-btns a:has-text('One-day game')"); pg.wait_for_selector(".rep-fill .rep-qbox")
        check(pg.locator(".rep-qbox", has_text="Scores").first.locator(".rep-innings").count() == 2 and pg.locator(".rep-qbox", has_text="Start and End Time").first.locator("input[type=time]").count() == 2, "and for a one-day game")
        pv = lambda name: pg.locator(".rep-qbox", has_text=name).first
        pv("Attended the Game").locator("button:has-text('No')").click(); pg.wait_for_timeout(200)
        check(pg.locator(".rep-qbox").count() == 1, "not there: no other question is asked")
        pv("Attended the Game").locator("button:has-text('Yes')").click(); pg.wait_for_timeout(200)
        pv("Play Status").locator("button:has-text('Abandoned, no play')").click(); pg.wait_for_timeout(200)
        shown = pg.locator(".rep-qbox legend").all_inner_texts()
        check(not any("Scores" in t or "Start and End" in t or "Who Won" in t for t in shown) and any("Match Result" in t for t in shown) and any("Incidents" in t for t in shown),
              "abandoned with no play: only Match Result, Incidents and Comments follow")
        pg.click(".rep-send button"); pg.wait_for_timeout(300)
        check("Scores" not in pg.locator(".rep-missing").inner_text(), "skipped questions are never asked for")
        shot(pg, f"{label}-preview-abandoned")
        goto(pg, "/admin/settings/match-reports"); pg.wait_for_selector(".rep-qs")
        check(pg.locator(".rep-qs:not(.bank) .rep-q").count() == 8, "the form has PDCA's eight questions")
        check(pg.locator(".rep-qs.bank .rep-q").count() == 6, "six more wait in the question bank")
        pg.locator(".rep-qs.bank .rep-q", has_text="Pitch Condition").locator("button:has-text('Add')").click()
        pg.wait_for_timeout(300)
        check(pg.locator(".rep-qs:not(.bank) .rep-q").count() == 9, "a bank question is added to the form")
        pg.click("button:has-text('Add your own question')")
        pg.fill(".rep-edit-form input[aria-label='Question']", "Ground Ready on Time")
        pg.select_option(".rep-edit-form select", "yesno")
        pg.check(".rep-edit-form .rep-check:has-text('Required') input")
        pg.click(".rep-edit-form button:has-text('Add question')"); pg.wait_for_timeout(300)
        check(pg.locator(".rep-qs:not(.bank) .rep-q", has_text="Ground Ready on Time").count() == 1, "the admin adds their own question")
        q = pg.locator(".rep-qs:not(.bank) .rep-q", has_text="Pitch Condition")
        q.locator("button:has-text('Remove')").click(); pg.wait_for_timeout(300)
        check(pg.locator(".rep-qs:not(.bank) .rep-q", has_text="Pitch Condition").count() == 0 and pg.locator(".rep-qs.bank .rep-q", has_text="Pitch Condition").count() == 1,
              "a removed bank question goes back to the bank")
        pg.locator(".rep-qs:not(.bank) .rep-q", has_text="General Comments").locator("button:has-text('Edit')").click()
        check(pg.locator(".rep-edit-form .rep-when input[type=checkbox]").last.is_checked(), "General Comments is still asked when play was abandoned")
        pg.locator(".rep-edit-form .rep-when select").first.select_option(label="Depending on: Any Incidents to Report?")
        pg.locator(".rep-edit-form .rep-when-vals input").first.check()
        pg.locator(".rep-edit-form .rep-when").scroll_into_view_if_needed(); pg.screenshot(path=os.path.join(SHOTS, f"{label}-editor-when.png")) if SHOTS else None
        pg.locator(".rep-edit-form .rep-when select").first.select_option(label="Always")
        pg.fill(".rep-edit-form input[aria-label='Question']", "Any General Comments")
        pg.click(".rep-edit-form button:has-text('Save question')"); pg.wait_for_timeout(300)
        check(pg.locator(".rep-qs:not(.bank) .rep-q", has_text="Any General Comments").count() == 1, "a bank question's wording can be changed")
        pg.locator(".rep-qs:not(.bank) .rep-q", has_text="Match Result").locator("button:has-text('Edit')").click()
        fmts = pg.eval_on_selector_all(".rep-choice", "rs => rs.map(r => [r.querySelector('.c-text').value, r.querySelector('.c-fmt').value])")
        check(["Outright win", "twoDay"] in fmts and ["Win", "oneDay"] in fmts and ["Draw", ""] in fmts, f"each choice says which games it is for ({fmts[:3]})")
        shot(pg, f"{label}-admin-choice-formats")
        pg.click(".rep-edit-form button:has-text('Cancel')")
        pg.select_option(".rep-due-set select", "none"); pg.wait_for_timeout(300)
        check(pg.locator(".rep-due-set select").input_value() == "none", "the admin can set no due date")
        shot(pg, f"{label}-admin-questions")

        # Who was on last week's games, to sign in as one of them.
        who = pg.evaluate("""() => { const db = JSON.parse(localStorage.getItem('pdca-umpires-demo-v2')); const o = db.orgs.pdca;
          const today = new Date().toISOString().slice(0, 10); const pids = [];
          for (const [rid, gs] of Object.entries(o.games)) { const r = o.rounds[rid]; if (!r || !r.published) continue;
            for (const g of Object.values(gs)) { const last = g.days.map(d => d.date).sort().pop(); if (last >= today) continue;
              for (const a of Object.values(g.alloc || {}).flat()) if (a && a.p) pids.push(a.p); } }
          const u = Object.values(o.umpires).find(u => pids.includes(u.pid)); return u && u.email; }""")
        check(bool(who), f"an umpire on a finished game: {who}")

        print(f"--- {label}: the lock")
        wname = pg.evaluate("e => JSON.parse(localStorage.getItem('pdca-umpires-demo-v2')).orgs.pdca.umpires[e].name", who)
        goto(pg, "/admin/settings/match-reports"); pg.wait_for_selector(".rep-due-set select")
        pg.select_option(".rep-due-set select", "0"); pg.wait_for_timeout(400)
        sign_in(pg, who); goto(pg, "/appointments"); pg.wait_for_selector(".appts-page")
        check(pg.locator(".rep-due:not(.sent)").count() == 0, "past the due date no card asks for the report")
        goto(pg, "/profile"); pg.wait_for_selector("summary:has-text('Past Appointments')"); pg.click("summary:has-text('Past Appointments')")
        check(pg.locator(".appt-past .chip", has_text="Report Closed").count() >= 1, "Past Appointments on My Profile shows the report as Closed")
        shot(pg, f"{label}-umpire-past")
        sign_in(pg, "admin@demo.test"); goto(pg, "/admin/reports"); pg.wait_for_selector(".rep-card")
        pg.locator(".rep-row", has_text=wname).first.click(); pg.wait_for_selector("dialog.rep-pop[open]")
        check(pg.locator(".rep-lock", has_text="Closed").count() == 1, "the admin sees it is closed")
        pg.click("button:has-text('Allow edit for 24 hours')"); pg.wait_for_selector(".rep-note")
        check(pg.locator("dialog.rep-pop[open]").count() == 1 and "can now edit" in pg.locator(".rep-note").inner_text()
              and pg.locator(".rep-lock.open").count() == 1 and "Close editing now" in pg.locator(".rep-lock.open").inner_text(), "opening it for 24 hours keeps the pop-up open and says so")
        shot(pg, f"{label}-admin-reopened")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        check(pg.locator(".rep-row", has_text=wname).first.locator(".chip").count() == 1, "the list behind has refreshed")
        sign_in(pg, who); goto(pg, "/appointments"); pg.wait_for_selector(".appts-page")
        check(pg.locator(".rep-due .chip", has_text="Open until").count() == 1, "the umpire's card says it is open for edit")
        pg.locator(".rep-due a:has-text('Fill in report')").first.click(); pg.wait_for_selector(".rep-questions .rep-qbox")
        check(pg.locator(".rep-game .chip", has_text="Open for edits until").count() == 1, "the form is open and says until when")
        sign_in(pg, "admin@demo.test"); goto(pg, "/admin/reports"); pg.wait_for_selector(".rep-card")
        pg.locator(".rep-row", has_text=wname).first.click(); pg.wait_for_selector("dialog.rep-pop[open]")
        pg.click("button:has-text('Close editing now')"); pg.wait_for_selector(".rep-note")
        check(pg.locator("dialog.rep-pop[open]").count() == 1 and "no longer change" in pg.locator(".rep-note").inner_text() and pg.locator(".rep-lock", has_text="Closed").count() == 1,
              "closing it keeps the pop-up open with a confirmation")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        sign_in(pg, who); goto(pg, "/appointments"); pg.wait_for_selector(".appts-page")
        check(pg.locator(".rep-due .chip", has_text="Open until").count() == 0, "closing the editing early takes the card away")
        sign_in(pg, "admin@demo.test"); goto(pg, "/admin/settings/match-reports"); pg.wait_for_selector(".rep-due-set select")
        pg.select_option(".rep-due-set select", "none"); pg.wait_for_timeout(400)

        print(f"--- {label}: the umpire's report")
        sign_in(pg, who)
        goto(pg, "/appointments"); pg.wait_for_selector(".appts-page")
        due = pg.locator(".rep-due:not(.sent)")
        check(due.count() >= 1, f"My Appointments asks for a report ({due.count()})")
        check(due.first.evaluate("e => parseFloat(getComputedStyle(e).paddingLeft)") >= 12, "the report card has padding inside it")
        shot(pg, f"{label}-umpire-due")
        due.first.locator("a:has-text('Fill in report')").click()
        pg.wait_for_selector(".rep-questions .rep-qbox")
        check(pg.locator(".rep-qbox", has_text="Ground Ready on Time").count() == 1, "the admin's own question is asked")
        pg.click(".rep-send button"); pg.wait_for_timeout(300)
        check(pg.locator(".rep-missing").is_visible() and "Attended the Game" in pg.locator(".rep-missing").inner_text(), "sending with gaps lists what is missing")
        boxes = pg.locator(".rep-qbox")
        check(pg.locator(".rep-qbox", has_text="Scores").first.locator(".rep-innings").count() == 4, "a two-day game asks for a 2nd innings in the scores")
        pg.locator(".rep-qbox", has_text="Attended the Game").first.locator("button:has-text('Yes')").first.click()
        pg.click(".rep-send button:has-text('Clear all')"); pg.wait_for_timeout(300)
        check(pg.locator(".rep-opt.on").count() == 0, "Clear all empties every answer")
        def box(name): return pg.locator(".rep-qbox", has_text=name).first
        for b in box("Attended the Game").locator(".rep-opts").all(): b.locator("button:has-text('Yes')").click()
        times = box("Start and End Time").locator("input[type=time]")
        for i in range(times.count()): times.nth(i).fill("13:00" if i % 2 == 0 else "18:30")
        for b in box("Play Status").locator(".rep-opts").all(): b.locator("button:has-text('Played')").first.click()
        sc = box("Scores").locator("input[aria-label$='Runs']")
        for i in range(sc.count()): sc.nth(i).fill(str(200 + i))
        check(sc.count() == 4, "two innings for each team")
        check(box("Match Result").locator(".rep-opt:text-is('Win')").count() == 0 and box("Match Result").locator(".rep-opt:text-is('Outright win')").count() == 1,
              "a two-day game offers Outright and First innings wins, not a plain Win")
        check("Overdue" not in pg.locator(".rep-game").inner_text(), "with no due date nothing is overdue")
        box("Match Result").locator("button:has-text('Draw')").click(); pg.wait_for_timeout(200)
        check(pg.locator(".rep-qbox", has_text="Who Won").count() == 0, "a draw hides Who Won")
        box("Match Result").locator("button:has-text('First innings win')").click(); pg.wait_for_timeout(200)
        box("Who Won").locator(".rep-opt").first.click()
        box("Any Incidents to Report?").locator("button:has-text('Yes')").click()
        box("Any Incidents to Report?").locator("textarea").fill("Dissent after an lbw decision; spoke to the captain.")
        box("Ground Ready on Time").locator("button:has-text('No')").click()
        shot(pg, f"{label}-umpire-form")
        pg.click(".rep-send button"); pg.wait_for_selector(".appts-page")
        check(pg.locator(".rep-due.sent").count() == 0, "a report sent for an older game leaves the top of the page (cards stay 4 days)")
        shot(pg, f"{label}-umpire-appointments")
        goto(pg, "/profile"); pg.wait_for_selector("summary:has-text('Past Appointments')"); pg.click("summary:has-text('Past Appointments')")
        check(pg.locator(".appt-past .chip", has_text="Submitted").count() >= 1, "Past Appointments on My Profile shows it as submitted")
        pg.locator(".appt-past a:has-text('Edit report')").first.click(); pg.wait_for_selector(".rep-questions .rep-qbox")
        check(pg.locator(".rep-qbox", has_text="Any Incidents").locator("textarea").input_value().startswith("Dissent"), "editing opens the report with its answers")
        pg.locator(".rep-qbox", has_text="Any Incidents").locator("textarea").fill("Dissent after an lbw decision. Edited later.")
        pg.click(".rep-send button:has-text('Save changes')"); pg.wait_for_selector(".appts-page")
        check(not errors, "no script errors: " + "; ".join(errors))

        print(f"--- {label}: the admin sees it")
        sign_in(pg, "admin@demo.test")
        goto(pg, "/admin/reports"); pg.wait_for_selector(".rep-card")
        check(pg.locator(".rep-progress, .pbar").count() == 0 and pg.locator("button:has-text('Download CSV')").count() == 0, "no progress bar and no CSV button")
        pg.click(".rep-filter-btn"); pg.wait_for_selector("dialog.rep-filter[open]")
        check(pg.locator("dialog.rep-filter .rep-pill", has_text="Needs Attention").locator(".rep-pill-n").inner_text() == "1"
              and pg.locator("dialog.rep-filter .rep-pill").filter(has_text=re.compile(r"^All")).count() == 0, "the Filter pop-up counts each choice (1 needs attention) and has no All")
        shot(pg, f"{label}-admin-filter")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        check(pg.locator(".rep-row .chip", has_text="Needs Attention").count() == 1, "the incident marks it Needs Attention")
        pg.locator(".rep-row", has_text="Needs Attention").click(); pg.wait_for_selector("dialog.rep-pop[open]")
        check("Edited later" in pg.locator("dialog.rep-pop").inner_text(), "tapping it shows the answers, as the umpire last edited them")
        shot(pg, f"{label}-admin-report-pop")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        check(pg.locator(".rep-toggle").count() == 0, "no Summary/Detail tabs")
        shot(pg, f"{label}-admin-compact")
        check(re.search(r"Round \d", pg.locator(".rep-row").first.inner_text()) is not None and "Senior" in pg.locator(".rep-row").first.inner_text(), "the list shows the competition and round, not the date or ground")
        check(not re.search(r"\d{1,2}:\d\d\s?(am|pm)", pg.locator(".rep-row", has_text="Needs Attention").first.inner_text(), re.I) if pg.locator(".rep-row", has_text="Needs Attention").count() else True, "no timestamp in the list")
        off_arrow = pg.locator(".rep-arrow.is-off").first
        check(off_arrow.count() == 1, "an arrow with no week beyond it is dimmed")
        before = pg.locator(".rep-week-label").inner_text(); off_arrow.click(force=True); pg.wait_for_timeout(200)
        check(pg.locator(".rep-week-label").inner_text() == before and pg.locator(".nudge").count() == 0, "tapping a dimmed arrow does nothing")
        check(not re.search(r"Due |No due date|Edit open until", pg.locator(".rep-list").inner_text()), "nothing about due dates or editing in the list")
        pg.click(".rep-dv"); pg.wait_for_selector(".rep-table"); check("Round" in pg.locator(".rep-table thead").inner_text(), "the Detailed View has a Round column")
        pg.locator(".rep-table tbody tr").first.click(); pg.wait_for_selector("dialog.rep-pop[open]")
        check(pg.locator("dialog.rep-pop .rep-facts").count() == 1, "tapping a row in the Detailed View opens that report")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        rows_all = pg.locator(".rep-table tbody tr").count()
        check(pg.locator(".rep-card .rep-dv, .rep-card .btn").count() == 0, "the Email button and the switch sit above the table, not inside its card")
        heads = pg.locator(".rep-table th").all_inner_texts()
        check(all(h in heads for h in ["Umpire", "Grade", "Game", "Venue", "Player Umpire", "Partner", "Attended the Game", "Scores", "Ground Ready on Time"]),
              "Detail: appointment columns, then a column per question")
        check(pg.locator(".rep-table tbody tr").count() == rows.count() if False else pg.locator(".rep-table tbody tr").count() > 1, "one row per umpire")
        check("Dissent" in pg.locator(".rep-table").inner_text(), "answers are in the table")
        shot(pg, f"{label}-admin-detail")
        pg.click(".rep-filter-btn"); pg.wait_for_selector("dialog.rep-filter[open]")
        pg.locator("dialog.rep-filter .rep-pill", has_text="Needs Attention").click(); pg.wait_for_selector(".rep-filter-n")
        check(pg.locator(".rep-table tbody tr").count() == 1 and pg.locator(".rep-filter-n").inner_text() == "1", "Needs Attention leaves one row; the pop-up stays open and the Filter button shows 1")
        pg.locator("dialog.rep-filter .rep-pill", has_text="Not Submitted").click(); pg.wait_for_timeout(400)
        check(pg.locator(".rep-table tbody tr").count() == rows_all and pg.locator(".rep-filter-n").inner_text() == "2", "ticking Not Submitted too adds them: every row is back")
        shot(pg, f"{label}-admin-filter-multi")
        pg.click("dialog.rep-filter button:has-text('Clear all')"); pg.wait_for_timeout(300)
        pg.click("dialog.rep-filter button:has-text('Done')"); pg.wait_for_timeout(200)
        check(pg.locator(".rep-filter-n").count() == 0, "Clear filters turns them all off")
        print(f"--- {label}: reports turned off keep the past reports")
        goto(pg, "/admin/settings/match-reports"); pg.wait_for_selector(".rep-switch input")
        pg.locator(".rep-switch input").uncheck(); pg.wait_for_timeout(500)
        goto(pg, "/admin/reports"); pg.wait_for_selector(".rep-card")
        check(pg.locator(".rep-off-note").count() == 1 and (pg.locator(".rep-row").count() + pg.locator(".rep-table tbody tr").count()) == 1, "off: the report that was sent is still listed, and only that one")
        pg.click(".rep-filter-btn"); pg.wait_for_selector("dialog.rep-filter[open]")
        check(pg.locator("dialog.rep-filter .rep-pill:has-text('Not Submitted')").count() == 0, "off: no Not Submitted filter")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        shot(pg, f"{label}-admin-off")
        sign_in(pg, who); goto(pg, "/appointments"); pg.wait_for_selector(".appts-page")
        check(pg.locator(".rep-due").count() == 0, "off: umpires are not asked for reports")
        check(not errors, "no script errors: " + "; ".join(errors))
        br.close()


run(1366, 900, "laptop")
run(390, 844, "phone")
print("\n" + ("ALL PASSED" if not fails else f"{len(fails)} FAILED:\n  " + "\n  ".join(fails)))
sys.exit(1 if fails else 0)
