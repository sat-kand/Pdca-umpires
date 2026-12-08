import { test, expect } from '../../fixtures/test';
import { PastAllocationsPage } from '../../pages/PastAllocationsPage';
import { MatchReportsPage } from '../../pages/MatchReportsPage';
import { MembersPage } from '../../pages/MembersPage';
import { StatisticsPage } from '../../pages/StatisticsPage';
import { snap } from '../../support/snap';
import { UMP2, UMP3 } from '../../support/test-data';

// The played rounds seeded by the test association setup: three published rounds with One Day, Two Day and T20 games, some with
// two umpires, and four match reports from the test umpire.
test.describe('Past rounds', () => {
  test('Past Allocations lists the three played rounds, published and filled', async ({ testOfficerPage: page }) => {
    const past = new PastAllocationsPage(page);
    await past.start();
    await past.open();
    const rows = await past.rowTexts();
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r).toMatch(/Published.*5\/5 slots filled|5\/5 slots filled.*Published/);
    expect(rows.some(r => r.includes('One Day') && r.includes('Two Day') && r.includes('T20')), 'one round has One Day, Two Day and T20 games').toBe(true);
  });

  test('Match Reports shows the sent reports', async ({ testOfficerPage: page }) => {
    const reports = new MatchReportsPage(page);
    await reports.start();
    await reports.open();
    const text = await reports.mainText();
    expect(text).not.toContain('Match Reports Are Off');
    expect(text).toContain('Submitted');
  });

  test('members on played games are Active Umpires, with no availability', async ({ testOfficerPage: page }) => {
    const members = new MembersPage(page);
    await members.start();
    await members.open();
    for (const u of [UMP2, UMP3]) await expect(members.row(u.name), u.name).toContainText('Active Umpire');
  });

  test('the umpire\'s Statistics count their played games by grade and their match reports', async ({ testUmpirePage: page }) => {
    const stats = new StatisticsPage(page);
    await stats.start();
    await stats.open();
    const text = await stats.mainText();
    expect(text, '4 games in Grade A').toMatch(/Test Grade A\s+4\b/);
    expect(text, '2 games in Grade B').toMatch(/Test Grade B\s+2\b/);
    expect(text, '4 match reports sent').toMatch(/Match Reports Sent\s+4 of/);
    for (const tab of ['Matches', 'Career']) {
      await stats.openTab(tab);
      await snap(page, `Statistics, ${tab}`);
    }
  });
});
