import { test as setup, expect } from './test';
import { api } from '../support/api';
import { snap } from '../support/snap';
import { AllocatePage } from '../pages/AllocatePage';
import { RoundPage } from '../pages/RoundPage';
import { AppShell } from '../pages/AppShell';
import { Given, When, And } from '../support/bdd';
import { addOfficerAsUmpire, seedPastRounds, sendMatchReports, turnReportsOn, wipeTestAssociation } from '../support/seed';
import { GAMES_PER_GRADE_PER_ROUND, TEST_GRADES, TEST_ORG, UPCOMING_ROUNDS } from '../support/test-data';

// Gets the test association ready for the tests, the same way on every run: everything from earlier runs is cleared,
// the app syncs made-up fixtures for the coming Saturdays (fake PlayHQ) and the officer chooses their grades, and played rounds
// with appointments and match reports are added.
setup.describe.configure({ mode: 'serial' });

setup('Background: the coming rounds have made-up fixtures synced and their grades chosen, like a real association\'s', async ({ testOfficerPage: page }) => {
  setup.setTimeout(300_000);
  const allocate = new AllocatePage(page);
  await allocate.start();
  await Given('what earlier runs left is cleared', () => wipeTestAssociation(page));

  await When('the app syncs the made-up fixtures', async () => {
    await allocate.open();
    await expect(allocate.tiles.first()).toBeVisible({ timeout: 120_000 });
    expect(await page.evaluate(() => localStorage.getItem('pdca-org')), `the officer is in ${TEST_ORG.name}, not Parramatta`).toBe(TEST_ORG.id);
    const want = UPCOMING_ROUNDS * TEST_GRADES.length * GAMES_PER_GRADE_PER_ROUND + TEST_GRADES.length;     // and a Two Day game a grade
    await expect.poll(async () => (await api<unknown[]>(page, 'GET', `games?select=id&association_id=eq.${TEST_ORG.id}`)).body?.length,
      { message: `all ${want} games saved (the rounds are saved a few at a time)`, timeout: 60_000 }).toBe(want);
  });

  await And('the officer chooses every grade on each round', async () => {
    const rounds = (await api<{ id: string }[]>(page, 'GET', `rounds?select=id&association_id=eq.${TEST_ORG.id}&order=start_date`)).body || [];
    expect(rounds.length).toBeGreaterThan(0);
    const round = new RoundPage(page);
    for (const r of rounds) {
      await round.open(`round/${r.id}`);
      await round.chooseAllGrades();
    }
    await allocate.open();
    await expect(allocate.tilesWithGrades.first(), 'Allocate shows the Senior tile with its grades chosen').toBeVisible({ timeout: 60_000 });
    await snap(page, 'Allocate in the test association');
  });
});

setup('Background: the played rounds have One Day, Two Day and T20 games, some with two umpires, and match reports sent', async ({ testOfficerPage: officer, testUmpirePage: umpire }) => {
  setup.setTimeout(180_000);
  await new AppShell(officer).start();
  await new AppShell(umpire).start();
  await Given('the officer is also a member, so a test can sign them in as a second umpire', () => addOfficerAsUmpire(officer));
  const comp = await And('three played, published rounds', () => seedPastRounds(officer));
  await And('match reports are turned on', () => turnReportsOn(officer));
  await When('the umpire sends match reports for four of their games', () => sendMatchReports(officer, umpire, comp));
});
