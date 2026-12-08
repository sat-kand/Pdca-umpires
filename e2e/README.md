# End-to-end tests (Playwright + TypeScript)

Tests of the deployed **staging** site with real Supabase data. They run in GitHub Actions after every push to `staging`
(`.github/workflows/staging-e2e.yml`), after the older Python suite (`tests/e2e_staging.py`), which is being moved here one scenario at a time.

## Folders

| Folder | What is in it |
|---|---|
| `playwright.config.ts` | Site address, projects (`setup`, `phone`, `desktop`), screenshots, traces, reports |
| `fixtures/auth.setup.ts` | Signs each test account in once per run and keeps the session in `.auth/` |
| `fixtures/test.ts` | Our `test`: `officerPage`, `umpirePage`, `applicantPage`, each signed in, in its own browser; a script error on a page fails the test |
| `pages/` | Page objects: what a person can do on each screen, and how to find things on it |
| `support/` | Helpers: `env` (accounts, site), `api` (Supabase with the user's own session), `app` (moving between pages), `snap` (named screenshots), `test-data` |
| `tests/<area>/*.spec.ts` | The tests, one file per scenario |
| `scripts/single-file-report.mjs` | Turns Playwright's report into one `playwright-report.html` with the screenshots inside |

## Reports

In the Actions run, under **Artifacts**:
- `playwright-report.html`: click it to open the report in the browser, with every test's steps and screenshots.
- `playwright-report-full` (zip): the same report with traces and videos of failures. Unzip, then `npx playwright show-report playwright-report`.

## Running on your own computer

```sh
cd e2e
npm install
npx playwright install chromium
TEST_OFFICER_PASSWORD=... TEST_UMPIRE_PASSWORD=... TEST_APPLICANT_PASSWORD=... npx playwright test
npx playwright show-report playwright-report
```

`STAGING_URL` changes the site (default https://third-umpire-staging.pages.dev).

## Moved from the Python suite

- [x] Umpire (`tests/smoke/umpire.spec.ts`)
- [ ] Officer
- [ ] Test association setup (faked PlayHQ fixtures)
- [ ] Availability and the Assign board
- [ ] Applicant: join, approve, member
- [ ] Past rounds: past allocations, statistics, match reports
