"""Builds one self-contained HTML page from the staging end-to-end results: what passed, what failed, the step it
failed at, and a picture of the page at each check. Run by the GitHub Action after the test (pass or fail).

  python3 tests/make_report.py [staging-report]      -> staging-report/report.html
Also writes a short table to the run's summary page when GITHUB_STEP_SUMMARY is set.
"""
import base64, html, json, os, sys

D = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("REPORT_DIR", "staging-report")
E = html.escape


def img(name):
    try:
        with open(os.path.join(D, name), "rb") as f:
            return "data:image/jpeg;base64," + base64.b64encode(f.read()).decode()
    except Exception:
        return None


try:
    data = json.load(open(os.path.join(D, "results.json")))
except Exception:
    data = {"meta": {}, "cases": []}
meta, cases = data["meta"], data["cases"]
failed = [c for c in cases if c["status"] == "failed"]
passed = [c for c in cases if c["status"] == "passed"]
ok = bool(cases) and not failed
repo, run, sha = meta.get("repo"), meta.get("run"), meta.get("sha", "")
run_url = f"https://github.com/{repo}/actions/runs/{run}" if repo and run else ""
commit_url = f"https://github.com/{repo}/commit/{sha}" if repo and sha else ""

def card(c, open_):
    shot = img(c["shot"]) if c.get("shot") else None
    detail = f'<pre class="detail">{E(c["detail"])}</pre>' if c.get("detail") else ""
    where = f'<div class="where">Page: {E(c["url"])}</div>' if c.get("url") else ""
    pic = f'<a href="{shot}" target="_blank" rel="noopener"><img loading="lazy" src="{shot}" alt="The page at this step"></a>' if shot else '<p class="none">No screenshot for this one.</p>'
    mark = "✓" if c["status"] == "passed" else "✕"
    return (f'<details class="case {c["status"]}"{" open" if open_ else ""} data-s="{c["status"]}"><summary>'
            f'<span class="mark">{mark}</span><span class="nm">{E(c["name"])}</span><span class="no">#{c["n"]}</span></summary>'
            f'<div class="body">{detail}{where}{pic}</div></details>')

body = []
if not cases:
    body.append('<p class="empty">The test did not produce results. It stopped before the first check; see the run log.</p>')
if failed:
    body.append('<h2>Failed</h2>' + "".join(card(c, True) for c in failed))
sections = []
for c in cases:
    if c["section"] not in sections:
        sections.append(c["section"])
for sec in sections:
    group = [c for c in passed if c["section"] == sec]
    if group:
        body.append(f'<h2>{E(sec or "Checks")} <span class="cnt">{len(group)} passed</span></h2>' + "".join(card(c, False) for c in group))

verdict = "All Checks Passed" if ok else ("Checks Failed" if failed else "No Results")
when = meta.get("at", "")
links = " · ".join(x for x in [f'<a href="{run_url}">The run</a>' if run_url else "", f'<a href="{commit_url}">Commit {E(sha[:7])}</a>' if commit_url else "", E(meta.get("site", ""))] if x)
page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Staging End-to-End Report</title>
<style>
:root {{ --ink:#0f172a; --muted:#64748b; --line:#e2e8f0; --royal:#1e3a8a; --ok:#047857; --okbg:#d1fae5; --bad:#b91c1c; --badbg:#fee2e2; }}
* {{ box-sizing: border-box; }}
body {{ margin:0; font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; color:var(--ink); background:#eef2fb; }}
main {{ max-width:960px; margin:0 auto; padding:18px 14px 60px; }}
h1 {{ font-size:1.5rem; margin:.2rem 0 .1rem; color:var(--royal); }}
h2 {{ font-size:1.05rem; margin:1.6rem 0 .6rem; padding-bottom:6px; border-bottom:1px solid var(--line); color:var(--royal); }}
.cnt {{ font-weight:400; color:var(--muted); font-size:.9rem; margin-left:.5rem; }}
.sub {{ color:var(--muted); font-size:.85rem; }} .sub a {{ color:var(--royal); }}
.verdict {{ display:flex; gap:12px; flex-wrap:wrap; align-items:center; margin:12px 0; }}
.pill {{ padding:6px 14px; border-radius:999px; font-weight:600; }}
.pill.ok {{ background:var(--okbg); color:var(--ok); }} .pill.bad {{ background:var(--badbg); color:var(--bad); }}
.stat {{ background:#fff; border:1px solid var(--line); border-radius:12px; padding:8px 14px; }}
.stat b {{ font-size:1.3rem; display:block; line-height:1.1; }} .stat span {{ color:var(--muted); font-size:.8rem; }}
.filters {{ display:flex; gap:8px; margin:10px 0 0; }}
.filters button {{ border:1px solid var(--line); background:#fff; border-radius:999px; padding:6px 14px; font:inherit; cursor:pointer; }}
.filters button.on {{ background:var(--royal); color:#fff; border-color:var(--royal); }}
.case {{ background:#fff; border:1px solid var(--line); border-left-width:4px; border-radius:10px; margin:0 0 8px; }}
.case.passed {{ border-left-color:#10b981; }} .case.failed {{ border-left-color:var(--bad); }}
.case summary {{ list-style:none; cursor:pointer; display:flex; gap:10px; align-items:baseline; padding:10px 12px; }}
.case summary::-webkit-details-marker {{ display:none; }}
.mark {{ font-weight:700; width:1.1em; flex:none; }} .passed .mark {{ color:var(--ok); }} .failed .mark {{ color:var(--bad); }}
.nm {{ flex:1; min-width:0; overflow-wrap:anywhere; }} .failed .nm {{ font-weight:600; }}
.no {{ color:var(--muted); font-size:.8rem; flex:none; }}
.body {{ padding:0 12px 12px 34px; }}
.detail {{ margin:0 0 8px; padding:10px; background:var(--badbg); color:#7f1d1d; border-radius:8px; white-space:pre-wrap; overflow-wrap:anywhere; font:13px/1.45 ui-monospace,Menlo,Consolas,monospace; }}
.where {{ color:var(--muted); font-size:.8rem; margin-bottom:8px; overflow-wrap:anywhere; }}
.body img {{ max-width:100%; border:1px solid var(--line); border-radius:8px; display:block; }}
.none, .empty {{ color:var(--muted); }}
@media (max-width:640px) {{ .body {{ padding-left:12px; }} }}
</style></head><body><main>
<h1>Staging End-to-End Report</h1>
<div class="sub">{links}{(" · " + E(when)) if when else ""}</div>
<div class="verdict"><span class="pill {"ok" if ok else "bad"}">{verdict}</span>
<div class="stat"><b>{len(passed)}</b><span>Passed</span></div><div class="stat"><b>{len(failed)}</b><span>Failed</span></div></div>
<div class="filters"><button class="on" data-f="all">All</button><button data-f="failed">Failed</button><button data-f="passed">Passed</button></div>
{"".join(body)}
</main><script>
document.querySelectorAll('.filters button').forEach(b => b.onclick = () => {{
  document.querySelectorAll('.filters button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.case').forEach(c => c.hidden = b.dataset.f !== 'all' && c.dataset.s !== b.dataset.f);
}});
</script></body></html>"""
open(os.path.join(D, "report.html"), "w", encoding="utf-8").write(page)

summary = os.environ.get("GITHUB_STEP_SUMMARY")
if summary:
    with open(summary, "a", encoding="utf-8") as f:
        f.write(f"## Staging End-to-End: {verdict}\n\n{len(passed)} passed, {len(failed)} failed. The full report, with a screenshot for every check, is the **staging-e2e-report** download at the bottom of this page.\n\n")
        if failed:
            f.write("| Failed Check | Detail |\n|---|---|\n")
            for c in failed:
                f.write("| " + c["name"].replace("|", "/").replace("\n", " ")[:160] + " | " + (c.get("detail") or "").replace("|", "/").replace("\n", " ")[:300] + " |\n")
print(f"report: {len(passed)} passed, {len(failed)} failed -> {os.path.join(D, 'report.html')}")
