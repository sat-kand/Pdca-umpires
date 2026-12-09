import { expect, type Page } from '@playwright/test';
import { api } from './api';
import { ACCOUNTS } from './env';
import { addDays, pastSaturdays, sydneyToday } from './dates';
import { EXTRA_UMPIRES, OFFICER_UMP, PAST_GAMES, SENT_REPORTS, TEST_ORG, UMP1, type Format, type PastGame } from './test-data';

const A = TEST_ORG.id;

/** Remove everything an earlier run left in the test association (its dates are in the past now). The officer does it. */
export async function wipeTestAssociation(officer: Page): Promise<void> {
  for (const t of ['match_reports', 'report_reopens', 'withdrawals', 'appointments', 'game_days', 'games', 'rounds', 'seasons']) {
    const r = await api(officer, 'DELETE', `${t}?association_id=eq.${A}`);
    expect(r.status, `cleared ${t}`).toBeLessThan(300);
  }
  await api(officer, 'PATCH', `availability?association_id=eq.${A}`, { data: {} });   // availability has no delete rule: emptied instead
}

/** The members on the played games who have no sign-in of their own. */
export async function addExtraUmpires(officer: Page): Promise<void> {
  for (const u of EXTRA_UMPIRES) {
    const have = await api<unknown[]>(officer, 'GET', `memberships?select=pid&association_id=eq.${A}&pid=eq.${u.pid}`);
    if (have.body?.length) continue;
    const person = await api(officer, 'POST', 'rpc/officer_add_person',
      { aid: A, p: { email: u.email, first_name: u.first, last_name: u.last, name: `${u.first} ${u.last}` } });
    expect([200, 204], `${u.first} ${u.last} added as a person`).toContain(person.status);
    const member = await api(officer, 'POST', 'memberships',
      { association_id: A, email: u.email, pid: u.pid, active: true, approved: true, membership: 'Ordinary member', member_since: sydneyToday() });
    expect([200, 201], `${u.first} ${u.last} is a member`).toContain(member.status);
  }
}

/** The officer's own account as a member too (a person and a membership, as the extra umpires have), so it can sign in as an umpire. */
export async function addOfficerAsUmpire(officer: Page): Promise<void> {
  const email = ACCOUNTS.officer.email.toLowerCase();
  const have = await api<unknown[]>(officer, 'GET', `memberships?select=pid&association_id=eq.${A}&email=eq.${email}`);
  if (have.body?.length) return;
  const person = await api(officer, 'POST', 'rpc/officer_add_person', { aid: A, p: { email, first_name: 'Test', last_name: 'Officer', name: OFFICER_UMP.name } });   // kept as it is when the person exists
  expect([200, 204], 'the officer is a person').toContain(person.status);
  const member = await api(officer, 'POST', 'memberships',
    { association_id: A, email, pid: OFFICER_UMP.pid, active: true, approved: true, membership: 'Ordinary member', member_since: sydneyToday() });
  expect([200, 201], 'the officer is a member').toContain(member.status);
}

const gameDates = (sat: string, g: PastGame) => g.days.map(d => addDays(sat, d));
export const pastRoundId = (comp: string, round: number) => `${comp}-${pastSaturdays()[round]}`;

/** Played, published rounds: One Day, Two Day and T20 games, some with two umpires, written as the app writes a published round. */
export async function seedPastRounds(officer: Page): Promise<string> {
  const synced = (await api(officer, 'GET', `rounds?select=*&association_id=eq.${A}&order=start_date&limit=1`)).body?.[0];
  expect(synced, 'the synced fixtures are there to take the competition from').toBeTruthy();
  const comp: string = synced.comp;
  const grades = [...new Set(((await api<{ grade: string }[]>(officer, 'GET', `games?select=grade&association_id=eq.${A}`)).body || []).map(g => g.grade))].sort().slice(0, 2);
  expect(grades, 'the test association has its two grades').toHaveLength(2);
  await addExtraUmpires(officer);
  const publishedAt = new Date().toISOString();
  for (const [ri, sat] of pastSaturdays().entries()) {
    const mine = PAST_GAMES.filter(g => g.round === ri);
    const publishedAlloc: Record<string, Record<string, { p: string; n: string }[]>> = {};
    const byUmpire: Record<string, number> = {};
    let needed = 0;
    for (const g of mine) {
      for (const d of gameDates(sat, g)) { (publishedAlloc[g.id] ||= {})[d] = g.umpires.map(u => ({ p: u.pid, n: u.name })); needed += g.umpires.length; }
      for (const u of g.umpires) byUmpire[u.pid] = (byUmpire[u.pid] || 0) + 1;
    }
    const formats = (['One Day', 'Two Day', 'T20'] as Format[]).filter(f => mine.some(g => g.format === f));
    const dates = [...new Set(mine.flatMap(g => gameDates(sat, g)))].sort();
    const rid = pastRoundId(comp, ri);
    const round = await api(officer, 'POST', 'rounds', {
      association_id: A, id: rid, comp, title: `Round ${ri + 1}`, start_date: dates[0], end_date: dates.at(-1), published: true,
      data: {
        dates, other: '', stats: { games: mine.length, filled: needed, needed, gamesFilled: mine.length, byUmpire },
        picked: grades.length, season: synced.data?.season, source: synced.data?.source,
        starts: formats.map(f => ({ n: mine.filter(g => g.format === f).length, date: sat, type: f, round: `Round ${ri + 1}`, later: [], noLater: 0 })),
        formats: formats.join(' & '), publishedAt, publishedAlloc,
      },
    });
    expect(round.status, `past round ${rid} saved: ${JSON.stringify(round.body).slice(0, 150)}`).toBe(201);
    for (const g of mine) {
      const game = await api(officer, 'POST', 'games', {
        association_id: A, id: g.id, round_id: rid, grade: grades[g.grade], comp, round_name: `Round ${ri + 1}`, format: g.format,
        home_name: `${grades[g.grade]} Home`, away_name: `${grades[g.grade]} Away`, status: 'COMPLETED', slots: g.umpires.length, removed: false,
        extra: { homeOrg: 'Test Club', awayOrg: 'Test Club' },
      });
      expect(game.status, `past game ${g.id} (${g.format}) saved: ${JSON.stringify(game.body).slice(0, 150)}`).toBe(201);
      const days = await api(officer, 'POST', 'game_days', gameDates(sat, g).map((date, i) => ({
        association_id: A, game_id: g.id, day_no: i + 1, date, start_time: '10:00', ground: 'Test Oval', address: '1 Test St', lat: -33.8, lng: 151.0,
      })));
      expect(days.status, `the days of ${g.id} saved`).toBe(201);
      const appts = await api(officer, 'POST', 'appointments', gameDates(sat, g).flatMap(date => g.umpires.map((u, slot_index) => ({
        association_id: A, game_id: g.id, date, slot_index, pid: u.pid, name: u.name, status: 'published',
      }))));
      expect(appts.status, `the umpires on ${g.id} saved: ${JSON.stringify(appts.body).slice(0, 150)}`).toBe(201);
    }
  }
  return comp;
}

function reportAnswers(format: Format, homeWon: boolean, incident: boolean) {
  const two = format === 'Two Day';
  const times = { start: '10:00', end: '17:30' };
  const perDay = <T>(v: T) => (two ? { 1: v, 2: v } : v);
  return {
    attended: perDay('yes'), times: perDay(times), playStatus: perDay('Played'),
    scores: two
      ? { home: { runs: '246', wickets: '8', overs: '80', declared: true, second: { runs: '120', wickets: '3', overs: '30' } },
          away: { runs: '198', wickets: '10', overs: '70', second: { runs: '140', wickets: '6', overs: '40' } } }
      : { home: { runs: '182', wickets: '6', overs: '40' }, away: { runs: '170', wickets: '10', overs: '38' } },
    result: two ? 'Outright win' : 'Win', winner: homeWon ? 'home' : 'away', incidents: incident ? 'yes' : 'no',
    comments: 'Good game played in the right spirit.',
    ...(incident ? { incidents__detail: 'A player was spoken to about dissent.' } : {}),
  };
}

/** The test umpire sends match reports for some of their played games. They are past their due date, so the officer opens each
 *  one again first, as they would, and the umpire then saves it with their own session (the database checks it is their game). */
export async function sendMatchReports(officer: Page, umpire: Page, comp: string): Promise<void> {
  const until = new Date(Date.now() + 20 * 3600_000).toISOString();
  const questions = await umpire.evaluate(async () => {
    const r = await import('/js/reports.js' as string);
    return r.DEFAULT_QUESTIONS().map(r.cleanQuestion);
  });
  const sats = pastSaturdays();
  for (const sent of SENT_REPORTS) {
    const g = PAST_GAMES.find(x => x.id === sent.game)!;
    const sat = sats[g.round];
    await api(officer, 'POST', 'report_reopens', { association_id: A, game_id: g.id, pid: UMP1.pid, until, by_email: ACCOUNTS.officer.email });
    const r = await api(umpire, 'POST', 'match_reports', {
      association_id: A, game_id: g.id, pid: UMP1.pid, email: ACCOUNTS.umpire.email.toLowerCase(), round_id: pastRoundId(comp, g.round),
      game_date: addDays(sat, Math.max(...g.days)), submitted_at: new Date().toISOString(),
      data: {
        name: UMP1.name, answers: reportAnswers(g.format, sent.homeWon, sent.incident), questions,
        game: { round: `Round ${g.round + 1}`, comp, grade: '', home: '', away: '', ground: 'Test Oval', days: gameDates(sat, g) },
      },
    });
    expect(r.status, `the umpire's match report for ${g.id} (${g.format}) saved: ${JSON.stringify(r.body).slice(0, 150)}`).toBe(201);
  }
}

/** Match reports on, with the usual due time. */
export async function turnReportsOn(officer: Page): Promise<void> {
  const cfg = (await api(officer, 'GET', `associations?select=config&id=eq.${A}`)).body?.[0]?.config || {};
  cfg.reportForm = { enabled: true, dueDays: 2 };
  const r = await api(officer, 'PATCH', `associations?id=eq.${A}`, { config: cfg });
  expect(r.status, 'match reports turned on').toBeLessThan(300);
}

/** Put a round the test published back as it was: nothing allocated or published, and no pull-outs left. The officer does it. */
export async function resetRound(officer: Page, roundId: string): Promise<void> {
  const games = (await api<{ id: string }[]>(officer, 'GET', `games?select=id&association_id=eq.${A}&round_id=eq.${roundId}`)).body || [];
  if (games.length) await api(officer, 'DELETE', `appointments?association_id=eq.${A}&game_id=in.(${games.map(g => g.id).join(',')})`);
  await api(officer, 'PATCH', `rounds?association_id=eq.${A}&id=eq.${roundId}`, { published: false });
  await api(officer, 'DELETE', `withdrawals?association_id=eq.${A}`);
}

/** The association's settings now (the match report questions and due date live there), and a way to put them back exactly as they were. */
export async function rememberConfig(officer: Page): Promise<() => Promise<void>> {
  const was = (await api(officer, 'GET', `associations?select=config&id=eq.${A}`)).body?.[0]?.config ?? {};
  return async () => {
    const r = await api(officer, 'PATCH', `associations?id=eq.${A}`, { config: was });
    expect(r.status, 'the association\'s settings put back').toBeLessThan(300);
  };
}

/** Nothing is open for edit any more: the officer clears every "open for 24 hours" the setup and tests added. */
export async function closeAllReopens(officer: Page): Promise<void> {
  const r = await api(officer, 'DELETE', `report_reopens?association_id=eq.${A}`);
  expect(r.status, 'reopened reports closed again').toBeLessThan(300);
}

/** The officer opens a played game's report again for the umpire for 20 hours, as "Allow edit for 24 hours" does. */
export async function reopenReport(officer: Page, gameId: string, pid: string): Promise<void> {
  const until = new Date(Date.now() + 20 * 3600_000).toISOString();
  const r = await api(officer, 'POST', 'report_reopens', { association_id: A, game_id: gameId, pid, until, by_email: ACCOUNTS.officer.email });
  expect(r.status, 'the report opened again').toBeLessThan(300);
}

/** Remove a report an umpire sent in a test. */
export async function removeReport(officer: Page, gameId: string, pid: string): Promise<void> {
  await api(officer, 'DELETE', `match_reports?association_id=eq.${A}&game_id=eq.${gameId}&pid=eq.${pid}`);
}
