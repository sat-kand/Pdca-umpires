import { test as setup } from '@playwright/test';
import { ACCOUNTS, authFile, type Who } from '../support/env';
import { SignInPage } from '../pages/SignInPage';

// Sign each test account in once per run and keep its session (cookies and local storage) for the tests.
for (const who of Object.keys(ACCOUNTS) as Who[]) {
  setup(`sign in as the test ${who}`, async ({ page }) => {
    const { email, password } = ACCOUNTS[who];
    await new SignInPage(page).signIn(email, password);
    await page.context().storageState({ path: authFile(who) });
  });
}
