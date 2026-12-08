import { test, expect } from '../../fixtures/test';
import { AppShell } from '../../pages/AppShell';
import { MyAvailabilityPage } from '../../pages/MyAvailabilityPage';
import { ProfilePage } from '../../pages/ProfilePage';
import { ORG_NAME, TEST_MOBILE } from '../../support/test-data';
import { snap } from '../../support/snap';

// The test umpire on a phone, in the real Parramatta association.
test.describe('Umpire', () => {
  test('lands on My Appointments or My Availability', async ({ umpirePage }) => {
    const app = new AppShell(umpirePage);
    await app.start();
    await umpirePage.locator('.appts-page, .avail-card, .pending-card').first().waitFor({ timeout: 60_000 });
    expect(['/appointments', '/my']).toContain(app.path());
  });

  test('My availability shows groups or says none are open, never says officer, fits the phone', async ({ umpirePage }) => {
    const my = new MyAvailabilityPage(umpirePage);
    await my.start();
    await my.open();
    expect(await my.showsGroupsOrSaysNoneOpen(), 'groups to answer, or a message that none are open').toBe(true);
    expect((await my.bodyText()).toLowerCase()).not.toContain('officer');
    expect(await my.fitsScreenWidth(), 'no sideways scrolling on a phone').toBe(true);
  });

  test(`My profile lists ${ORG_NAME} once, as an approved member`, async ({ umpirePage }) => {
    const profile = new ProfilePage(umpirePage);
    await profile.start();
    await profile.open();
    const row = profile.orgRow(ORG_NAME);
    await expect(row).toHaveCount(1);
    await expect(row).not.toContainText('Waiting');
    expect((await profile.bodyText()).toLowerCase()).not.toContain('officer');
  });

  test('an approved member can edit and save their own mobile', async ({ umpirePage }) => {
    const profile = new ProfilePage(umpirePage);
    await profile.start();
    await profile.openEdit();
    const was = await profile.mobile.inputValue();
    try {
      await test.step('save a new mobile', async () => {
        const msg = await profile.saveMobile(TEST_MOBILE);
        expect(msg.toLowerCase()).toContain('saved');
        expect(msg.toLowerCase(), 'the database rules let a member edit their own details').not.toContain('security');
      });
      await test.step('the new mobile is kept', async () => {
        await profile.openEdit();
        await expect(profile.mobile).toHaveValue(TEST_MOBILE);
        await snap(umpirePage, 'profile with the new mobile');
      });
    } finally {
      await test.step('put the mobile back as it was', async () => {
        await profile.openEdit();
        await profile.saveMobile(was);
      });
    }
  });
});
