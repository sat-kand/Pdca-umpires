import { test, expect } from '../../fixtures/test';
import { AppShell } from '../../pages/AppShell';
import { MyAvailabilityPage } from '../../pages/MyAvailabilityPage';
import { ProfilePage } from '../../pages/ProfilePage';
import { ORG_NAME, TEST_MOBILE } from '../../support/test-data';
import { Given, When, Then, And } from '../../support/bdd';
import { snap } from '../../support/snap';

// The test umpire on a phone, in the real Parramatta association.
test.describe(`Feature: the umpire's app in ${ORG_NAME}`, () => {
  test('Scenario: the umpire lands on My Appointments or My Availability', async ({ umpirePage }) => {
    const app = new AppShell(umpirePage);
    await When('the umpire opens the app signed in', () => app.start());
    await Then('they land on My Appointments or My Availability', async () => {
      await umpirePage.locator('.appts-page, .avail-card, .pending-card').first().waitFor({ timeout: 60_000 });
      expect(['/appointments', '/my']).toContain(app.path());
    });
  });

  test('Scenario: My availability shows groups or says none are open, never says officer, fits the phone', async ({ umpirePage }) => {
    const my = new MyAvailabilityPage(umpirePage);
    await Given('the umpire is signed in', () => my.start());
    await When('they open My Availability', () => my.open());
    await Then('it shows groups to answer, or says none are open', async () =>
      expect(await my.showsGroupsOrSaysNoneOpen(), 'groups to answer, or a message that none are open').toBe(true));
    await And('it never says officer', async () => expect((await my.bodyText()).toLowerCase()).not.toContain('officer'));
    await And('it fits the phone, with no sideways scrolling', async () => expect(await my.fitsScreenWidth(), 'no sideways scrolling on a phone').toBe(true));
  });

  test(`Scenario: My profile lists ${ORG_NAME} once, as an approved member`, async ({ umpirePage }) => {
    const profile = new ProfilePage(umpirePage);
    await Given('the umpire is signed in', () => profile.start());
    await When('they open My Profile', () => profile.open());
    await Then(`${ORG_NAME} is listed once, not waiting for approval`, async () => {
      const row = profile.orgRow(ORG_NAME);
      await expect(row).toHaveCount(1);
      await expect(row).not.toContainText('Waiting');
    });
    await And('the page never says officer', async () => expect((await profile.bodyText()).toLowerCase()).not.toContain('officer'));
  });

  test('Scenario: an approved member can edit and save their own mobile', async ({ umpirePage }) => {
    const profile = new ProfilePage(umpirePage);
    await Given('the umpire is signed in and has their details open to edit', () => profile.start());
    await profile.openEdit();
    const was = await profile.mobile.inputValue();
    try {
      await When('they save a new mobile number', async () => {
        const msg = await profile.saveMobile(TEST_MOBILE);
        expect(msg.toLowerCase()).toContain('saved');
        expect(msg.toLowerCase(), 'the database rules let a member edit their own details').not.toContain('security');
      });
      await Then('the new mobile number is kept', async () => {
        await profile.openEdit();
        await expect(profile.mobile).toHaveValue(TEST_MOBILE);
        await snap(umpirePage, 'profile with the new mobile');
      });
    } finally {
      await And('the mobile number is put back as it was', async () => {
        await profile.openEdit();
        await profile.saveMobile(was);
      });
    }
  });
});
