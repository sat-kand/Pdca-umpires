import { test as setup } from '@playwright/test';
import { ACCOUNTS, authFile, type Who } from '../support/env';
import { SignInPage } from '../pages/SignInPage';
import { Given, When, Then } from '../support/bdd';

// Sign each test account in once per run and keep its session (cookies and local storage) for the tests.
for (const who of Object.keys(ACCOUNTS) as Who[]) {
  setup(`Background: the test ${who} signs in`, async ({ page }) => {
    const { email, password } = ACCOUNTS[who];
    await Given(`the test ${who}'s account`, () => {});
    await When('they sign in with their password', () => new SignInPage(page).signIn(email, password));
    await Then('their session is kept for the tests', () => page.context().storageState({ path: authFile(who) }));
  });
}
