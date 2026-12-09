import { test, expect } from '../../fixtures/test';
import { AllocatePage } from '../../pages/AllocatePage';
import { MembersPage } from '../../pages/MembersPage';
import { SettingsGroupsPage } from '../../pages/SettingsGroupsPage';
import { api } from '../../support/api';
import { Given, When, Then, And } from '../../support/bdd';
import { ORG_NAME } from '../../support/test-data';

// The test officer on a desktop, in the real Parramatta association.
test.describe(`Feature: the officer's app in ${ORG_NAME}`, () => {
  test(`Scenario: the menu shows ${ORG_NAME}, the header says Staging, and Allocate loads`, async ({ officerPage: page }) => {
    const allocate = new AllocatePage(page);
    await Given('the officer is signed in to the staging site', () => allocate.start());
    await Then(`the menu shows ${ORG_NAME}`, async () => {
      // the drawer shows the name in capitals (CSS), so compare the text itself, case aside
      expect((await allocate.menuText()).toLowerCase()).toContain(ORG_NAME.toLowerCase());
    });
    await And('the header says Staging', () => expect(allocate.envChip).toHaveText(/^\s*staging\s*$/i));
    await When('the officer opens Allocate', () => allocate.open());
    await Then('it loads without a fixtures error', () => expect(allocate.fixturesError, 'Allocate loads without a fixtures error').toHaveCount(0));
  });

  test('Scenario: the app can be installed as Third Umpire (Staging)', async ({ officerPage: page }) => {
    const [manifest, sw] = await Given('the site\'s manifest and service worker are requested', async () =>
      [await page.request.get('/manifest.webmanifest'), await page.request.get('/sw.js')] as const);
    await Then('the manifest names the app Third Umpire (Staging), with the orange staging icon', async () => {
      expect(manifest.ok()).toBe(true);
      const m = await manifest.json();
      expect(m.name).toBe('Third Umpire (Staging)');
      expect(m.icons[0].src, 'the orange staging icon').toContain('staging');
    });
    await And('the service worker is deployed with this build\'s id', async () => {
      expect(sw.ok()).toBe(true);
      expect(await sw.text(), 'the service worker carries this build\'s id').not.toContain('__BUILD__');
    });
  });

  test('Scenario: Settings lists exactly the grades saved from the last PlayHQ fetch', async ({ officerPage: page }) => {
    test.setTimeout(240_000);
    const settings = new SettingsGroupsPage(page);
    await Given('the officer is signed in', () => settings.start());
    await When('the officer opens the groups in Settings', () => settings.open());
    await Then('there is no Update from PlayHQ button', () => expect(page.getByRole('button', { name: 'Update from PlayHQ' }), 'no Update from PlayHQ button').toHaveCount(0));
    await And('every grade listed was in the last fetch', async () => {
      const shown = await settings.gradeNames();
      expect(shown.length, 'grades listed in the groups').toBeGreaterThan(0);
      const cfg = await api(page, 'GET', 'associations?select=id,config&id=eq.pdca');
      const saved = Object.keys(cfg.body?.[0]?.config?.gradeComps || {});
      expect(saved.length, 'the grade list from PlayHQ was saved (gradeComps)').toBeGreaterThan(0);
      const norm = (x: string) => x.split(/\s+/).filter(Boolean).join(' ');     // the page collapses runs of spaces
      const keys = new Set(saved.map(norm));
      expect(shown.filter(g => g && !keys.has(norm(g))), 'grades in Settings that were not in the last fetch').toEqual([]);
    });
  });

  test('Scenario: the Members table has no Approve or Reject buttons', async ({ officerPage: page }) => {
    const members = new MembersPage(page);
    await Given('the officer is signed in', () => members.start());
    await When('the officer opens Members', () => members.open());
    await Then('the table has no Approve or Reject buttons', () =>
      expect(page.locator('table.members button:has-text("Approve"), table.members button:has-text("Reject")')).toHaveCount(0));
  });
});
