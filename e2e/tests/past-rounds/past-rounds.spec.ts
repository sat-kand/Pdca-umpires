import { test, expect } from '../../fixtures/test';
import { PastAllocationsPage } from '../../pages/PastAllocationsPage';
import { MatchReportsPage } from '../../pages/MatchReportsPage';
import { MembersPage } from '../../pages/MembersPage';
import { StatisticsPage } from '../../pages/StatisticsPage';
import { Given, When, Then, And } from '../../support/bdd';
import { snap } from '../../support/snap';
import { UMP2, UMP3 } from '../../support/test-data';

// Background: the test association setup has seeded three published, played rounds with One Day, Two Day and T20 games, some with
// two umpires, and four match reports from the test umpire.
test.describe('Feature: played rounds in the test association', () => {
  test('Scenario: Past Allocations lists the three played rounds, published and filled', async ({ testOfficerPage: page }) => {
    const past = new PastAllocationsPage(page);
    await Given('the officer is signed in', () => past.start());
    await When('they open Past Allocations', () => past.open());
    const rows = await Then('it lists three rounds, each Published with 5/5 slots filled', async () => {
      const rows = await past.rowTexts();
      expect(rows).toHaveLength(3);
      for (const r of rows) expect(r).toMatch(/Published.*5\/5 slots filled|5\/5 slots filled.*Published/);
      return rows;
    });
    await And('one round has One Day, Two Day and T20 games', () =>
      expect(rows.some(r => r.includes('One Day') && r.includes('Two Day') && r.includes('T20')), 'one round has One Day, Two Day and T20 games').toBe(true));
  });

  test('Scenario: Match Reports shows the sent reports', async ({ testOfficerPage: page }) => {
    const reports = new MatchReportsPage(page);
    await Given('the officer is signed in and match reports are on', () => reports.start());
    await When('they open Match Reports', () => reports.open());
    await Then('reports are not off, and the sent ones show as Submitted', async () => {
      const text = await reports.mainText();
      expect(text).not.toContain('Match Reports Are Off');
      expect(text).toContain('Submitted');
    });
  });

  test('Scenario: members on played games are Active Umpires, with no availability', async ({ testOfficerPage: page }) => {
    const members = new MembersPage(page);
    await Given('the officer is signed in', () => members.start());
    await When('they open Members', () => members.open());
    await Then('Sam Rivers and Jo Carter, who umpired played games but answered no availability, are Active Umpires', async () => {
      for (const u of [UMP2, UMP3]) await expect(members.row(u.name), u.name).toContainText('Active Umpire');
    });
  });

  test('Scenario: the umpire\'s Statistics count their played games by grade and their match reports', async ({ testUmpirePage: page }) => {
    const stats = new StatisticsPage(page);
    await Given('the umpire is signed in', () => stats.start());
    await When('they open My Statistics', () => stats.open());
    await Then('their games are counted by grade, and four match reports are sent', async () => {
      const text = await stats.mainText();
      expect(text, '4 games in Grade A').toMatch(/Test Grade A\s+4\b/);
      expect(text, '2 games in Grade B').toMatch(/Test Grade B\s+2\b/);
      expect(text, '4 match reports sent').toMatch(/Match Reports Sent\s+4 of/);
    });
    await And('the Matches and Career tabs show', async () => {
      for (const tab of ['Matches', 'Career']) {
        await stats.openTab(tab);
        await snap(page, `Statistics, ${tab}`);
      }
    });
  });
});
