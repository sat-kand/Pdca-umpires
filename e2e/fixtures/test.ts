import { test as base, expect, type Browser, type Page, type ViewportSize } from '@playwright/test';
import { authFile, BASE_URL, type Who } from '../support/env';
import { fakePlayhq } from '../support/fake-playhq';
import { TEST_ORG } from '../support/test-data';

export const PHONE: ViewportSize = { width: 390, height: 844 };
export const DESKTOP: ViewportSize = { width: 1280, height: 900 };

type Pages = {
  /** Signed in, in the association they open by default (Parramatta for the officer and umpire). */
  officerPage: Page; umpirePage: Page; applicantPage: Page;
  /** Signed in and opened in the test association, whose PlayHQ is faked. */
  testOfficerPage: Page; testUmpirePage: Page;
  /** The officer's account on a phone, as the umpire they also are in the test association. */
  testOfficerAsUmpirePage: Page;
};

/** A page signed in as one test account, in its own browser (so one test can have several people). Officers are on a desktop,
 *  everyone else on a phone, as they mostly are. Any uncaught script error on the page fails the test. */
const person = (who: Who, inTestAssociation = false, screen?: ViewportSize) =>
  async ({ browser, baseURL }: { browser: Browser; baseURL: string | undefined }, use: (page: Page) => Promise<void>) => {
    const context = await browser.newContext({
      storageState: authFile(who), baseURL, viewport: screen ?? (who === 'officer' ? DESKTOP : PHONE),
      // The test association: Sydney time, no service worker (so the fake PlayHQ sees the requests), and opened in it.
      ...(inTestAssociation ? { timezoneId: 'Australia/Sydney', serviceWorkers: 'block' as const } : {}),
    });
    if (inTestAssociation) {
      await context.route('**/functions/v1/playhq', fakePlayhq);
      await context.addInitScript(([origin, org]) => {
        if (location.origin === origin) try { localStorage.setItem('pdca-org', org); localStorage.setItem('pdca-org-picked', org); } catch { /* storage off */ }
      }, [new URL(BASE_URL).origin, TEST_ORG.id]);
    }
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', d => void d.accept());              // the app asks with the browser's own box when it is not installed (Remove, Clear all, I can't do this)
    await use(page);
    await context.close();
    expect(errors, `no script errors on the ${who}'s pages`).toEqual([]);
  };

export const test = base.extend<Pages>({
  officerPage: person('officer'),
  umpirePage: person('umpire'),
  applicantPage: person('applicant'),
  testOfficerPage: person('officer', true),
  testUmpirePage: person('umpire', true),
  testOfficerAsUmpirePage: person('officer', true, PHONE),
});

export { expect };
