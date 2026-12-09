import { test, expect } from '../../fixtures/test';
import { AppShell } from '../../pages/AppShell';
import { AllocatePage } from '../../pages/AllocatePage';
import { RoundPage } from '../../pages/RoundPage';
import { AppointmentsPage } from '../../pages/AppointmentsPage';
import { MyAvailabilityPage } from '../../pages/MyAvailabilityPage';
import { api } from '../../support/api';
import { rememberAvailability } from '../../support/availability';
import { Given, When, Then, And, But } from '../../support/bdd';
import { resetRound } from '../../support/seed';
import { snap } from '../../support/snap';
import { OFFICER_UMP, TEST_ORG, TWO_DAY_HOME, UMP1 } from '../../support/test-data';

test.describe('Feature: an umpire pulls out of one day of a two-day game', () => {
  // A two-day game has a place on each day. Pulling out of one day must leave the umpire on the other.
  test('Scenario: the umpire pulls out of day 2, stays on day 1, and another umpire takes day 2', async ({ testOfficerPage: officer, testUmpirePage: umpire, testOfficerAsUmpirePage: second }) => {
    test.setTimeout(420_000);
    const board = new RoundPage(officer);
    const appointments = new AppointmentsPage(umpire);
    const secondAppointments = new AppointmentsPage(second);
    let restoreAvailability = async () => {};
    let roundId = '';

    try {
      await Given('the officer, the umpire and a second umpire are signed in to the test association', async () => {
        await Promise.all([new AppShell(officer).start(), new AppShell(umpire).start(), new AppShell(second).start()]);
        restoreAvailability = await rememberAvailability(umpire);
      });

      const group = await And('Test Umpire is Available on every date, the Sunday as well', async () => {
        const my = new MyAvailabilityPage(umpire);
        await my.open();
        const card = my.orgCard(TEST_ORG.name);
        await expect(card).toHaveCount(1);
        const g = await my.openGroupWithDates(card, 1);
        const dates = await g.dates();
        await g.answer(Object.fromEntries(dates.map(d => [d, 'yes' as const])), dates);
        if (await g.canSave()) expect(await g.save()).toContain('availability saved');
        return g.title();
      });

      const days = await And('the officer has the board of the round with a Two Day game open', async () => {
        const found = await api<{ round_id: string }[]>(officer, 'GET', `games?select=round_id&association_id=eq.${TEST_ORG.id}&home_name=like.*${encodeURIComponent(TWO_DAY_HOME)}`);
        expect(found.body?.length, 'the synced fixtures have a Two Day game').toBeGreaterThan(0);
        roundId = found.body![0].round_id;
        const allocate = new AllocatePage(officer);
        await allocate.open();
        expect((await allocate.roundLinks(group)).length, `Allocate has a ${group} tile with grades chosen`).toBeGreaterThan(0);
        await board.open(`round/${roundId}`);
        const all = await board.slots();
        await snap(officer, 'the board of the round with the Two Day game');
        const slots = all.filter(s => s.label.includes(TWO_DAY_HOME) && s.date);
        const why = slots.length ? '' : `; the round: ${JSON.stringify((await api(officer, 'GET', `rounds?select=id,comp,start_date,end_date,data&association_id=eq.${TEST_ORG.id}&id=eq.${roundId}`)).body).slice(0, 700)}; the page says: ${(await board.mainText()).replace(/\n/g, ' | ').slice(0, 500)}`;
        expect(slots.length, `slots with a Two Day game on round ${roundId}; the board has ${all.length} slots: ${all.slice(0, 6).map(s => s.label).join(' | ')}${why}`).toBeGreaterThan(0);
        const first = slots[0];                                                     // the first grade's game, day 1 then day 2
        const game = (s: { label: string; date: string | null }) => s.label.replace(s.date!, '');          // the label without its date
        const mine = slots.filter(s => game(s) === game(first));
        expect(mine.length, 'a Two Day game has a place on each of its two days').toBe(2);
        return { day1: mine[0], day2: mine[1] };
      });
      const game = await board.fixtureOf(days.day1.label);

      await When('the officer allocates Test Umpire to day 1 and publishes', async () => {
        await board.pick(days.day1.label, UMP1.pid);
        await expect(board.slotPicker(days.day2.label), 'day 2 is filled with the same umpire').toHaveValue(UMP1.pid);
        await board.save();
        await board.publish(/^Published: umpires can see their allocations/);
        await snap(officer, 'Test Umpire on both days');
      });

      await Then('Test Umpire sees both days on the game\'s card', async () => {
        await appointments.reload();
        await expect(appointments.day(game, days.day1.date!)).toBeVisible();
        await expect(appointments.day(game, days.day2.date!)).toBeVisible();
        await snap(umpire, 'both days');
      });

      await When('Test Umpire pulls out of day 2 only', async () => {
        expect(await appointments.pullOut(game, days.day2.date!)).toContain('You are marked not available for that day');
        await appointments.reload();
      });

      await Then('their card keeps day 1 and no longer has day 2', async () => {
        await expect(appointments.day(game, days.day1.date!)).toBeVisible();
        await expect(appointments.day(game, days.day2.date!)).toHaveCount(0);
        await snap(umpire, 'day 1 only');
      });

      await And('the officer is told about day 2 only', async () => {
        const allocate = new AllocatePage(officer);
        await allocate.open();
        await expect(allocate.pullOuts).toContainText('1 umpire has pulled out of published games');
        const text = await allocate.openPullOuts();
        expect(text).toContain(days.day2.date!);
        expect(text).not.toContain(days.day1.date!);
      });

      await And('the board keeps Test Umpire on day 1, has day 2 empty, and is ready to Re-publish', async () => {
        await board.open(`round/${roundId}`);
        await expect(board.slotPicker(days.day1.label)).toHaveValue(UMP1.pid);
        await expect(board.slotPicker(days.day2.label)).toHaveValue('');
        await expect(board.mainButton).toHaveText('Re-publish');
        await snap(officer, 'day 2 empty');
      });

      await When('the officer allocates another umpire to day 2 and re-publishes', async () => {
        await board.pick(days.day2.label, OFFICER_UMP.pid);
        await board.save();
        await board.publish(/^Re-published: umpires can see the changes/);
      });

      await Then('the other umpire sees day 2 only', async () => {
        await secondAppointments.reload();
        await expect(secondAppointments.day(game, days.day2.date!)).toBeVisible();
        await expect(secondAppointments.day(game, days.day1.date!)).toHaveCount(0);
        await snap(second, 'day 2');
      });

      await But('Test Umpire is still on day 1 and not on day 2', async () => {
        await appointments.reload();
        await expect(appointments.day(game, days.day1.date!)).toBeVisible();
        await expect(appointments.day(game, days.day2.date!)).toHaveCount(0);
      });
    } finally {
      await test.step('clean up', async () => {
        if (roundId) await resetRound(officer, roundId);
        await restoreAvailability();
      });
    }
  });
});
