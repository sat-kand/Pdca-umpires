# End-to-end tests (Playwright + TypeScript)

Tests of the deployed **staging** site with real Supabase data. They run in GitHub Actions after every push to `staging`
(`.github/workflows/staging-e2e.yml`).

The run starts with two setup steps (projects in `playwright.config.ts`): **sign in** (each account once), then **test association**,
which clears the staging-only test association and fills it again: coming rounds synced from a faked PlayHQ with their grades chosen,
and three played rounds (One Day, Two Day, T20, some with two umpires) with match reports. The tests then run one at a time.

## Folders

| Folder | What is in it |
|---|---|
| `playwright.config.ts` | Site address, projects (`setup`, `phone`, `desktop`), screenshots, traces, reports |
| `fixtures/auth.setup.ts` | Signs each test account in once per run and keeps the session in `.auth/` |
| `fixtures/test-association.setup.ts` | Clears and fills the test association before its tests |
| `fixtures/test.ts` | Our `test`: `officerPage` (desktop), `umpirePage`, `applicantPage` (phone), and `testOfficerPage`, `testUmpirePage` opened in the test association; each signed in, in its own browser; a script error on a page fails the test |
| `pages/` | Page objects: what a person can do on each screen, and how to find things on it |
| `support/` | Helpers: `env` (accounts, site), `api` (Supabase with the user's own session), `app` (moving between pages), `dates`, `fake-playhq`, `seed` (test association data), `snap` (named screenshots), `test-data` |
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

## Tests

| File | What it checks |
|---|---|
| `tests/smoke/officer.spec.ts` | Parramatta officer: menu, Staging header, Allocate, installable app, Settings grades, Members |
| `tests/smoke/umpire.spec.ts` | Parramatta umpire on a phone: landing page, My availability, profile, editing their mobile |
| `tests/allocation/allocate-publish-pull-out.spec.ts` | Given/When/Then scenario: the officer publishes an umpire, the umpire sees the card and pulls out, the officer is told and the board is ready to Re-publish, another umpire is published and sees the card |
| `tests/allocation/two-day-pull-out.spec.ts` | The same, for a Two Day game: the umpire pulls out of day 2 only, stays on day 1, and another umpire takes day 2 |
| `tests/reports/match-reports.spec.ts` | Match reports: the officer previews the form and edits the questions; a closed report is opened for 24 hours and closed again; an umpire sends and edits a report and the officer sees it (list, Filter, Detailed View); reports turned off keep the past ones |
| `tests/availability/availability-and-assign.spec.ts` | An umpire's answers show on Availabilities and on the Assign board under Available / Unavailable |
| `tests/membership/apply-approve-member.spec.ts` | A new person asks to join, the officer approves, they get the availability form |
| `tests/past-rounds/past-rounds.spec.ts` | Past Allocations, Match Reports, Active status from played games, the umpire's Statistics |

Every test is a BDD scenario: a `Feature:` (`test.describe`) with `Scenario:` tests, written with `Given` / `When` / `Then` / `And` / `But` from `support/bdd.ts`. Each is a named step, so the report reads as the scenario. The setup (`fixtures/*.setup.ts`) is written as `Background:` scenarios the same way.
