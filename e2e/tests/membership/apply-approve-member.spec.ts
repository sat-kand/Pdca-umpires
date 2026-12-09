import { test, expect } from '../../fixtures/test';
import { AppShell } from '../../pages/AppShell';
import { ProfilePage } from '../../pages/ProfilePage';
import { AssociationsPage } from '../../pages/AssociationsPage';
import { MembersPage } from '../../pages/MembersPage';
import { MyAvailabilityPage } from '../../pages/MyAvailabilityPage';
import { api } from '../../support/api';
import { ACCOUNTS } from '../../support/env';
import { Given, When, Then, And } from '../../support/bdd';
import { snap } from '../../support/snap';
import { TEST_ORG } from '../../support/test-data';
import type { Page } from '@playwright/test';

const email = ACCOUNTS.applicant.email;

/** Remove the test applicant's membership so the test can run again. The officer does it: once a request is approved the
 *  applicant can no longer take it back (the database only lets people withdraw a waiting request). */
async function removeApplicant(officer: Page): Promise<boolean> {
  await api(officer, 'DELETE', `availability?association_id=eq.${TEST_ORG.id}&email=eq.${email}`);
  await api(officer, 'DELETE', `memberships?association_id=eq.${TEST_ORG.id}&email=eq.${email}`);
  const left = await api<unknown[]>(officer, 'GET', `memberships?select=email&association_id=eq.${TEST_ORG.id}&email=eq.${email}`);
  return left.status === 200 && left.body?.length === 0;
}

test.describe('Feature: joining an association', () => {
// As a new umpire I ask to join, and once the officer approves me I am a member who can answer availability.
test('Scenario: a new person asks to join, the officer approves them, and they become a member with the availability form', async ({ applicantPage: page, testOfficerPage: officer }) => {
  test.setTimeout(240_000);
  const app = new AppShell(page);
  await Given('a new sign-up and the officer are signed in, and the applicant is not a member yet', async () => {
    await app.start();
    await new AppShell(officer).start();
    expect(await removeApplicant(officer), 'start clean, even after an earlier run that stopped half way').toBe(true);
  });

  try {
    await And('their profile shows every detail an association can ask for', async () => {
      const profile = new ProfilePage(page);
      await profile.open();
      const text = await profile.details.innerText();
      for (const label of ['Mobile', 'Date of Birth', 'Accreditation No.', 'Accreditation Provider', email]) expect(text).toContain(label);
    });

    let waiting = false;
    await When('they ask to join the test association', async () => {
      const orgs = new AssociationsPage(page);
      await orgs.open();
      await expect(orgs.joinLink(TEST_ORG.name)).toHaveCount(1);
      await orgs.joinLink(TEST_ORG.name).click();
      await orgs.sendJoinRequest({ first: 'Test', last: 'Applicant', phone: '0400 000 000', dob: '1990-01-01', address: '1 Test St', accreditation: 'T-0001' });
      waiting = await page.locator('.pending-card').count() === 1;
      expect((await app.bodyText()).toLowerCase(), 'the applicant\'s page never says officer').not.toContain('officer');
      await snap(page, waiting ? 'request sent, waiting for approval' : 'in at once: membership not required');
    });

    const members = new MembersPage(officer);
    await Then('the officer sees the request in the Join requests card', async () => {
      await members.open();
      await expect(members.request(email), 'in the Join requests card').toHaveCount(1);
      await snap(officer, 'the join request');
    });
    test.skip(!waiting, 'The test association takes new people in at once, so there is nothing to approve');

    await When('the officer approves the request', async () => {
      await members.approve(email);
    });
    await Then('the Members list has them as a Member', async () => {
      await members.open();                                                  // read again from the database, not just the screen
      await members.search(email);
      await expect(members.rows).toHaveCount(1);
      await expect(members.rows.first()).toContainText('Member');
      await expect(members.rows.first()).not.toContainText('Waiting for Approval');
    });

    await Then('the new member sees their membership and the availability form', async () => {
      await app.start();
      await page.locator('.appts-page, .avail-card, .pending-card').first().waitFor({ timeout: 60_000 });
      expect(['/appointments', '/my']).toContain(app.path());
      const profile = new ProfilePage(page);
      await profile.open();
      const row = profile.orgRow(TEST_ORG.name);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('Member');
      await expect(row).not.toContainText('Waiting');
      const my = new MyAvailabilityPage(page);
      await my.open();
      await page.waitForTimeout(1500);
      await expect(my.waiting, 'no longer says the request is waiting').toHaveCount(0);
      expect(await my.bodyText()).not.toContain('has to approve');
      const card = my.orgCard(TEST_ORG.name);
      await expect(card).toHaveCount(1);
      expect(await card.locator('.comp-section').count(), 'the availability form has groups to answer').toBeGreaterThan(0);
      expect((await my.bodyText()).toLowerCase()).not.toContain('officer');
      await snap(page, 'the new member\'s availability form');
    });
  } finally {
    await And('the test membership is removed again by the officer', async () => {
      expect(await removeApplicant(officer)).toBe(true);
    });
  }
});
});
