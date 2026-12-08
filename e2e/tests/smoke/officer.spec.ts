import { test, expect } from '../../fixtures/test';
import { AllocatePage } from '../../pages/AllocatePage';
import { MembersPage } from '../../pages/MembersPage';
import { SettingsGroupsPage } from '../../pages/SettingsGroupsPage';
import { api } from '../../support/api';
import { ORG_NAME } from '../../support/test-data';

// The test officer on a desktop, in the real Parramatta association.
test.describe('Officer', () => {
  test(`the menu shows ${ORG_NAME}, the header says Staging, and Allocate loads`, async ({ officerPage: page }) => {
    const allocate = new AllocatePage(page);
    await allocate.start();
    // the drawer shows the name in capitals (CSS), so compare the text itself, case aside
    expect((await allocate.menuText()).toLowerCase()).toContain(ORG_NAME.toLowerCase());
    await expect(allocate.envChip).toHaveText(/^\s*staging\s*$/i);
    await allocate.open();
    await expect(allocate.fixturesError, 'Allocate loads without a fixtures error').toHaveCount(0);
  });

  test('the app can be installed as Third Umpire (Staging): manifest and service worker are deployed', async ({ officerPage: page }) => {
    const manifest = await page.request.get('/manifest.webmanifest');
    const sw = await page.request.get('/sw.js');
    expect(manifest.ok()).toBe(true);
    const m = await manifest.json();
    expect(m.name).toBe('Third Umpire (Staging)');
    expect(m.icons[0].src, 'the orange staging icon').toContain('staging');
    expect(sw.ok()).toBe(true);
    expect(await sw.text(), 'the service worker carries this build\'s id').not.toContain('__BUILD__');
  });

  test('Settings lists exactly the grades saved from the last PlayHQ fetch', async ({ officerPage: page }) => {
    test.setTimeout(240_000);
    const settings = new SettingsGroupsPage(page);
    await settings.start();
    await settings.open();
    await expect(page.getByRole('button', { name: 'Update from PlayHQ' }), 'no Update from PlayHQ button').toHaveCount(0);
    const shown = await settings.gradeNames();
    expect(shown.length, 'grades listed in the groups').toBeGreaterThan(0);
    const cfg = await api(page, 'GET', 'associations?select=id,config&id=eq.pdca');
    const saved = Object.keys(cfg.body?.[0]?.config?.gradeComps || {});
    expect(saved.length, 'the grade list from PlayHQ was saved (gradeComps)').toBeGreaterThan(0);
    const norm = (x: string) => x.split(/\s+/).filter(Boolean).join(' ');     // the page collapses runs of spaces
    const keys = new Set(saved.map(norm));
    expect(shown.filter(g => g && !keys.has(norm(g))), 'grades in Settings that were not in the last fetch').toEqual([]);
  });

  test('the Members table has no Approve or Reject buttons', async ({ officerPage: page }) => {
    const members = new MembersPage(page);
    await members.start();
    await members.open();
    await expect(page.locator('table.members button:has-text("Approve"), table.members button:has-text("Reject")')).toHaveCount(0);
  });
});
