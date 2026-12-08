import { test as base, expect, type Browser, type Page, type ViewportSize } from '@playwright/test';
import { authFile, type Who } from '../support/env';

type Pages = { officerPage: Page; umpirePage: Page; applicantPage: Page };
type Needs = { browser: Browser; viewport: ViewportSize | null; baseURL: string | undefined };

/** A page already signed in as one test account, in its own browser context (so one test can use several people).
 *  Any uncaught script error on the page fails the test. */
const signedInPage = (who: Who) => async ({ browser, viewport, baseURL }: Needs, use: (page: Page) => Promise<void>) => {
  const context = await browser.newContext({ storageState: authFile(who), viewport, baseURL });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await use(page);
  await context.close();
  expect(errors, `no script errors on the ${who}'s pages`).toEqual([]);
};

export const test = base.extend<Pages>({
  officerPage: signedInPage('officer'),
  umpirePage: signedInPage('umpire'),
  applicantPage: signedInPage('applicant'),
});

export { expect };
