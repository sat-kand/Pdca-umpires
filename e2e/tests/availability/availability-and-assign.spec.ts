import { test, expect } from '../../fixtures/test';
import { AppShell } from '../../pages/AppShell';
import { ProfilePage } from '../../pages/ProfilePage';
import { AppointmentsPage } from '../../pages/AppointmentsPage';
import { MyAvailabilityPage, type Answer } from '../../pages/MyAvailabilityPage';
import { AvailabilitiesPage } from '../../pages/AvailabilitiesPage';
import { AllocatePage } from '../../pages/AllocatePage';
import { RoundPage } from '../../pages/RoundPage';
import { api } from '../../support/api';
import { rememberAvailability } from '../../support/availability';
import { sydneyToday } from '../../support/dates';
import { Given, When, Then, And } from '../../support/bdd';
import { snap } from '../../support/snap';
import { TEST_ORG } from '../../support/test-data';

// An umpire answers a group (a mix of Available and Not Available) and saves it. The officer sees the same answers on
// Availabilities, and on the Assign board the umpire is under Available on the dates answered Available and under Unavailable on
// the others. The umpire's saved answers are then put back as they were, so the test can run again with the same umpire and dates.
test.describe('Feature: an umpire\'s availability', () => {
test('Scenario: an umpire\'s answers show on Availabilities and put them under the right heading on the Assign board', async ({ testUmpirePage: page, testOfficerPage: officer }) => {
  test.setTimeout(300_000);
  const { name, restore } = await Given('the umpire is signed in to the test association', async () => {
    await new AppShell(page).start();
    const profile = new ProfilePage(page);
    await profile.open();
    const name = await profile.name();
    expect(name && !name.includes('@'), `the umpire's name, as the officer's pages show it (${name})`).toBeTruthy();
    return { name, restore: await rememberAvailability(page) };                  // to put back at the end
  });

  try {
    const { group, label, key, dates, want } = await And('they have a group of dates to answer, and a mix of answers that is a change', async () => {
      // dates they are appointed on are always answered Available, so the test never pulls them out of a published game
      const appointments = new AppointmentsPage(page);
      await appointments.open();
      const appointed = await appointments.dates();

      const my = new MyAvailabilityPage(page);
      await my.open();
      const card = my.orgCard(TEST_ORG.name);
      await expect(card, `My availability has ${TEST_ORG.name}'s card`).toHaveCount(1);
      const group = await my.openGroupWithDates(card, 2);
      const label = await group.title();
      const key = await group.key();
      const dates = await group.dates();
      expect(dates.every(Boolean) && new Set(dates).size === dates.length, `${label}: the dates to answer are ${dates}`).toBe(true);

      // a mix of answers that differs from what is saved (else Save stays off): try one mix, then the other
      const mix = (flip: boolean) => Object.fromEntries(dates.map((d, i) => [d, appointed.has(d) || (i % 2 === 0) !== flip ? 'yes' : 'no'])) as Record<string, Answer>;
      let want = mix(false);
      for (const flip of [false, true]) {
        want = mix(flip);
        await group.answer(want, dates);
        await page.waitForTimeout(300);
        if (await group.canSave()) break;
      }
      return { group, label, key, dates, want };
    });
    const yes = dates.filter(d => want[d] === 'yes'), no = dates.filter(d => want[d] === 'no');
    await When(`the umpire answers ${label}: Available ${yes.join(', ')}; Not Available ${no.join(', ')}`, async () => {
      expect(yes.length && no.length, 'the answers are a mix').toBeTruthy();
      expect(await group.canSave(), 'the mix is a change, so it can be saved').toBe(true);
      const msg = await group.save();
      expect(msg).toContain('availability saved');
      expect(msg).not.toContain('down for');
      await expect(group.summary).toHaveText(new RegExp(`^${yes.length} available.*${no.length} not available`));
      await snap(page, 'the umpire\'s answers saved');
    });

    await Then('the officer sees the same answers on Availabilities', async () => {
      const board = new AvailabilitiesPage(officer);
      await board.open(label);
      await board.search(name);
      await expect(board.rows, `the umpire is listed once (${name})`).toHaveCount(1);
      const seen = await board.answers();
      expect(Object.fromEntries(dates.map(d => [d, seen[d]]))).toEqual(want);
      await snap(officer, 'Availabilities');
    });

    await And('on the Assign board the umpire is under Available or Unavailable as answered', async () => {
      const verified = { yes: 0, no: 0 }, wrong: string[] = [], visited = new Set<string>();
      let skipped = 0;
      const round = new RoundPage(officer);
      const checkBoard = async (path: string) => {
        visited.add(path);
        await round.open(path);
        for (const slot of await round.slots()) {
          if (!slot.date || !(slot.date in want)) continue;
          const where = slot.groups.filter(g => g.names.some(n => n.startsWith(name))).map(g => g.name);
          if (where[0]?.startsWith('Already allocated')) { skipped++; continue; }   // on a game that day: listed there, not by their answer
          const answer = want[slot.date];
          const ok = answer === 'yes' ? where[0]?.startsWith('Available') && !where[0].includes('Non-Member') : where[0] === 'Unavailable';
          if (ok) verified[answer]++;
          else wrong.push(`${slot.label}: answered ${answer}, listed under ${where.join(', ') || 'nobody'}`);
        }
      };
      // the group's tiles on Allocate (the rounds with grades chosen), opened from the page
      const allocate = new AllocatePage(officer);
      await allocate.open();
      const links = await allocate.roundLinks(label);
      expect(links.length, `Allocate has a ${label} tile with grades chosen`).toBeGreaterThan(0);
      for (const href of links) await checkBoard(href);
      await snap(officer, 'the Assign board');
      // later rounds of the same group, further down the season, opened by address
      if (!(verified.yes && verified.no)) {
        const rounds = (await api<{ id: string; end_date: string }[]>(officer, 'GET', `rounds?select=id,end_date&association_id=eq.${TEST_ORG.id}&comp=eq.${key}&order=start_date`)).body || [];
        for (const r of rounds) {
          const href = `/round/${r.id}`;
          if (visited.has(href) || (r.end_date || '9999') < sydneyToday()) continue;
          await checkBoard(href);
          if ((verified.yes && verified.no) || visited.size >= 14) break;
        }
      }
      expect(wrong, 'slots where the umpire is under the wrong heading').toEqual([]);
      expect(verified.yes, 'slots checked where the umpire is under Available').toBeGreaterThan(0);
      expect(verified.no, `slots checked where the umpire is under Unavailable (${skipped} skipped: already allocated)`).toBeGreaterThan(0);
    });
  } finally {
    await And('the umpire\'s saved answers are put back as they were', restore);
  }
});
});
