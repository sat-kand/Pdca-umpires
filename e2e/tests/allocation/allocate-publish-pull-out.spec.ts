import { test, expect } from '../../fixtures/test';
import { AppShell } from '../../pages/AppShell';
import { AllocatePage } from '../../pages/AllocatePage';
import { RoundPage } from '../../pages/RoundPage';
import { AppointmentsPage } from '../../pages/AppointmentsPage';
import { MyAvailabilityPage } from '../../pages/MyAvailabilityPage';
import { AvailabilitiesPage } from '../../pages/AvailabilitiesPage';
import { api } from '../../support/api';
import { rememberAvailability } from '../../support/availability';
import { Given, When, Then, And, But } from '../../support/bdd';
import { snap } from '../../support/snap';
import { OFFICER_UMP, TEST_ORG, UMP1 } from '../../support/test-data';

const A = TEST_ORG.id;

test.describe('Feature: an umpire pulls out of a published appointment', () => {
  // As an appointments officer I want to hear when an umpire I have published can no longer do a game,
  // so that I can put someone else on it and publish again.
  test('Scenario: the officer publishes an umpire, the umpire pulls out, and the officer publishes another umpire',
    async ({ testOfficerPage: officer, testUmpirePage: umpire, testOfficerAsUmpirePage: second }) => {
      test.setTimeout(420_000);
      const board = new RoundPage(officer);
      const appointments = new AppointmentsPage(umpire);
      const secondAppointments = new AppointmentsPage(second);
      let restoreAvailability = async () => {};
      let roundId = '';

      try {
        // ---- Background ----
        await And('the officer, the umpire and a second umpire are signed in to the test association', async () => {
          await Promise.all([new AppShell(officer).start(), new AppShell(umpire).start(), new AppShell(second).start()]);
          restoreAvailability = await rememberAvailability(umpire);
        });

        // ---- Scenario ----
        const picked = await Given('Test Umpire is Available on the coming Saturdays', async () => {
          const my = new MyAvailabilityPage(umpire);
          await my.open();
          const card = my.orgCard(TEST_ORG.name);
          await expect(card, `My availability has ${TEST_ORG.name}'s card`).toHaveCount(1);
          const group = await my.openGroupWithDates(card, 1);
          const label = await group.title();
          const dates = await group.dates();
          await group.answer(Object.fromEntries(dates.map(d => [d, 'yes' as const])), dates);
          if (await group.canSave()) expect(await group.save()).toContain('availability saved');
          await expect(group.summary).toHaveText(new RegExp(`^${dates.length} available`));
          return label;
        });

        const slot = await And('the officer has the Assign board of the first round open, with Test Umpire listed as Available on a game', async () => {
          const allocate = new AllocatePage(officer);
          await allocate.open();
          const links = await allocate.roundLinks(picked);
          expect(links.length, `Allocate has a ${picked} tile with grades chosen`).toBeGreaterThan(0);
          roundId = links[0].replace(/^\/round\//, '');
          await board.open(links[0]);
          const found = (await board.slots()).find(s => s.date && s.groups.some(g => g.name === 'Available' && g.names.some(n => n.startsWith(UMP1.name))));
          expect(found, 'a slot with Test Umpire under Available').toBeTruthy();
          return { label: found!.label, date: found!.date! };
        });
        const game = await board.fixtureOf(slot.label);

        await When('the officer allocates Test Umpire to the game and publishes', async () => {
          await board.pick(slot.label, UMP1.pid);
          await board.save();
          await board.publish(/^Published: umpires can see their allocations/);
          await snap(officer, 'the officer has published Test Umpire');
        });

        await Then('Test Umpire sees the appointment card for the game', async () => {
          await appointments.reload();
          await expect(appointments.day(game, slot.date), `${game} on ${slot.date} is on My Appointments`).toBeVisible();
          await snap(umpire, 'the appointment card');
        });

        await When('Test Umpire pulls out of the game', async () => {
          const said = await appointments.pullOut(game, slot.date);
          expect(said).toContain('You are marked not available for that day');
          await appointments.reload();
          await expect(appointments.card(game), 'the game is no longer on their appointments').toHaveCount(0);
          await snap(umpire, 'after pulling out');
        });

        await Then('the officer is told that Test Umpire has pulled out', async () => {
          const allocate = new AllocatePage(officer);
          await allocate.open();
          await expect(allocate.pullOuts).toContainText('1 umpire has pulled out of published games');
          const text = await allocate.openPullOuts();
          expect(text).toContain(UMP1.name);
          expect(text).toContain(slot.date);
          await snap(officer, 'the pull-out notice');
        });

        await And('Test Umpire is marked Not Available for that day', async () => {
          const list = new AvailabilitiesPage(officer);
          await list.open(picked);
          await list.search(UMP1.name);
          await expect(list.rows).toHaveCount(1);
          expect((await list.answers())[slot.date]).toBe('no');
        });

        await And('the board has taken Test Umpire off the game and is ready to be published again', async () => {
          await board.open(`round/${roundId}`);
          await expect(board.slotPicker(slot.label), 'the slot is empty again').toHaveValue('');
          await expect(board.noteOf(slot.label)).toContainText(`${UMP1.name} is no longer available`);
          await expect(board.mainButton).toHaveText('Re-publish');
          const now = (await board.slots()).find(s => s.label === slot.label)!;
          expect(now.groups.find(g => g.name === 'Unavailable')?.names.some(n => n.startsWith(UMP1.name)), 'Test Umpire is listed under Unavailable').toBe(true);
          await snap(officer, 'the board ready to Re-publish');
        });

        await When('the officer allocates another umpire to the game and re-publishes', async () => {
          await board.pick(slot.label, OFFICER_UMP.pid);
          await board.save();
          await board.publish(/^Re-published: umpires can see the changes/);
          await snap(officer, 'the officer has re-published');
        });

        await Then('the other umpire sees the appointment card for the game', async () => {
          await secondAppointments.reload();
          await expect(secondAppointments.day(game, slot.date), `${game} on ${slot.date} is on their My Appointments`).toBeVisible();
          await snap(second, 'the other umpire\'s appointment card');
        });

        await But('Test Umpire is not on the game any more', async () => {
          await appointments.reload();
          await expect(appointments.card(game)).toHaveCount(0);
        });

        await And('the officer can put the notice away', async () => {
          const allocate = new AllocatePage(officer);
          await allocate.open();
          if (await allocate.pullOuts.count()) {
            await allocate.openPullOuts();
            await allocate.pullOuts.getByRole('button', { name: 'Got it' }).click();
          }
          await expect(allocate.pullOuts).toHaveCount(0);
        });
      } finally {
        // leave the association as the test found it: nothing published or allocated on the round, no pull-out left, availability as it was
        await test.step('clean up', async () => {
          if (roundId) {
            const games = (await api<{ id: string }[]>(officer, 'GET', `games?select=id&association_id=eq.${A}&round_id=eq.${roundId}`)).body || [];
            if (games.length) await api(officer, 'DELETE', `appointments?association_id=eq.${A}&game_id=in.(${games.map(g => g.id).join(',')})`);
            await api(officer, 'PATCH', `rounds?association_id=eq.${A}&id=eq.${roundId}`, { published: false });
          }
          await api(officer, 'DELETE', `withdrawals?association_id=eq.${A}`);
          await restoreAvailability();
        });
      }
    });
});
