// The appointments officer never creates rounds by hand. Each competition's NEXT round is built
// automatically from the PlayHQ fixtures, and the season dates umpires answer for are
// rebuilt from the same fetch.

import { fixtureApi, fetchSeasons, fetchCompetitions, loadFixtures, mergeFixtures } from './fixtures.js';
import { buildCalendar, mergeAdded, restamp, stampDates, compKeyOf, summarise, changedStamp, COMPS, groupOrder, suggestGroups, suggestUmpires, firstGroup, needsUmpires } from './logic.js';
import { applyOrg } from './org-setup.js';

// Bump when the information saved on each round changes shape, so stored rounds are rebuilt on the next visit.
export const SCHEMA = 11;  // 11: the round on each start line; 10: stale 'No longer in the fixture list' warnings cleared; 6: rounds by calendar week and group; 7: every week of the season; 8: grades set to None leave no dates; 9: games filled on tiles
export const STALE_MS = 12 * 60 * 60 * 1000;   // refetch the fixtures at most twice a day on its own
export const PULL_GAP_MS = 2 * 60 * 1000;      // a pull to refresh on Allocate fetches from PlayHQ only if the last fetch was longer ago than this
export const pullNeedsSync = (season, now = Date.now()) => !season || !season.updatedAt || now - Date.parse(season.updatedAt) >= PULL_GAP_MS;

export const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lastDay = g => g.days[g.days.length - 1].date;

// New games start with the grades the officer ticked last time (none the first time).
export function defaultSlotsFn(settings) {
  return g => (settings && settings.slotsByGrade && settings.slotsByGrade[g.grade]) || 0;
}

// The first day of the week a date falls in. Weeks run Monday to Sunday unless the association says
// otherwise (startDay: 0 = Sunday ... 6 = Saturday).
export const weekOf = (iso, startDay = 1) => {
  const d = new Date(iso + 'T00:00:00Z').getUTCDay();
  return addDays(iso, -((d - startDay + 7) % 7));
};

// A group's rounds, soonest first: one per calendar week, holding the games whose FIRST day is in that
// week (Friday nights, Saturdays and Sundays together). A two-day game belongs to the week it starts in,
// where both its days are allocated; its second day is shown in the next week as "continuing".
// A week, not a round number, because grades number their rounds differently and associations play
// on different days.
export function roundWindows(games, today, max = Infinity, startDay = 1) {
  const live = games.filter(g => !g.removed && lastDay(g) >= today);
  // Only weeks with games that need umpires; a grade set to None does not make a week of its own.
  const weeks = [...new Set(live.filter(needsUmpires).map(g => weekOf(g.days[0].date, startDay)))].sort().slice(0, max);
  return weeks.map(from => ({ from, to: addDays(from, 6), games: live.filter(g => weekOf(g.days[0].date, startDay) === from) }));
}

export const nextRoundWindow = (games, today) => roundWindows(games, today, 1)[0] || null;

// 'Round 5' = the round name most of the games share.
export function majorityRound(games) {
  const n = new Map();
  for (const g of games) n.set(g.roundName, (n.get(g.roundName) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true }))[0][0] || 'Next round';
}

// A round's dates are the days of its games that need umpires.
const datesOf = games => { const need = games.filter(needsUmpires); return [...new Set((need.length ? need : games).flatMap(g => g.days.map(d => d.date)))].sort(); };

export function buildRound({ key, win, games, season, compIds = [], source = null }) {
  const dates = datesOf(games);
  return {
    id: `${key}-${win.from}`, comp: key, title: majorityRound(games),
    start: dates[0], end: dates[dates.length - 1], dates, published: false,
    season: { id: season.id, name: season.name },
    // A season the officer started before PlayHQ had it keeps its own id (its answers are saved under it); PlayHQ's id is playhqId.
    source: source || { type: 'playhq', seasonId: season.playhqId || season.id, comps: compIds, from: win.from, to: win.to },
    ...summarise(games),
  };
}

// Rounds this module builds (id = '<competition>-<first day>') that have not finished; older all-competition rounds are ignored.
export const upcomingRounds = (rounds, today) => rounds
  .filter(r => r.comp && COMPS.some(c => c.key === r.comp) && new RegExp(`^${r.comp}-\\d{4}-\\d{2}-\\d{2}$`).test(r.id) && (r.end || '') >= today)
  .sort((a, b) => (a.start || '').localeCompare(b.start || ''));

// A competition's soonest unfinished round.
export const currentRound = (rounds, key, today) => upcomingRounds(rounds, today).find(r => r.comp === key) || null;

// The order tiles are shown in: the association's group order.
export const tileOrder = groupOrder;

// Rounds grouped by the week they start in, soonest first; within a week, in the association's group
// order. Each set carries its week (`set.week`, its first day).
export function roundSets(rounds, today, startDay = 1) {
  const by = new Map();
  for (const r of upcomingRounds(rounds, today)) {
    const w = weekOf(r.start, startDay);
    if (!by.has(w)) by.set(w, []);
    by.get(w).push(r);
  }
  return [...by.keys()].sort().map(w => Object.assign(
    by.get(w).sort((a, b) => groupOrder(a.comp) - groupOrder(b.comp) || a.start.localeCompare(b.start)), { week: w }));
}

// Which sets to show. At first enough sets for every competition that plays within the fortnight to appear once;
// each `more` adds the next set.
export function visibleRounds(rounds, today, more = 0, startDay = 1) {
  const sets = roundSets(rounds, today, startDay);
  if (!sets.length) return { sets: [], hasMore: false };
  const horizon = addDays(sets[0][0].start, 13);
  const needed = new Set(sets.flat().filter(r => r.start <= horizon).map(r => r.comp));
  const seen = new Set();
  let n = 0;
  while (n < sets.length && (n === 0 || [...needed].some(k => !seen.has(k)))) { sets[n].forEach(r => seen.add(r.comp)); n++; }
  n = Math.min(sets.length, n + more);
  return { sets: sets.slice(0, n), hasMore: n < sets.length };
}

export function needsSync(season, rounds, today, now = Date.now(), org = null) {
  if (org && !org.gradeComps) return true;                   // the grade list from PlayHQ has not been saved yet
  if (!season || !season.calendar || season.schema !== SCHEMA) return true;
  if (now - Date.parse(season.updatedAt || 0) > STALE_MS) return true;
  // Dates the officer added have no games until PlayHQ publishes them, so they never call for a fetch on their own.
  return season.calendar.some(c => !c.added && !currentRound(rounds, c.comp || firstGroup(), today) && c.dates.some(d => d >= today));
}

// A round's games as members may see them: no allocations, no officer notes.
export function fixtureList(round, games) {
  return {
    roundId: round.id, comp: round.comp, dates: round.dates || [], start: round.start, end: round.end, title: round.title || '',
    games: games.filter(g => !g.removed).map(g => ({
      id: g.id, grade: g.grade, comp: g.comp, home: { name: g.home.name }, away: { name: g.away.name },
      ground: g.ground || '', matchType: g.matchType || '', days: g.days.map(d => ({ date: d.date, day: d.day, time: d.time || '' })),
    })),
  };
}

// Save a freshly fetched set of games into a round, keeping allocations. Returns a summary.
export async function applyFresh(store, round, fresh, settings) {
  const old = await store.listGames(round.id);
  const res = mergeFixtures(old, fresh, defaultSlotsFn(settings));
  if (res.games.length) await store.saveGames(round.id, res.games);
  const byId = new Map(old.map(g => [g.id, g]));
  for (const g of res.games) byId.set(g.id, g);
  const all = [...byId.values()];
  const dates = datesOf(all.filter(g => !g.removed));
  const patch = { id: round.id, dates, start: dates[0] || round.start, end: dates[dates.length - 1] || round.end, ...summarise(all), changedAt: changedStamp(round, all.filter(g => !g.removed)) };
  await store.saveRound(patch);
  if (store.saveFixtureList) await store.saveFixtureList(round.id, fixtureList({ ...round, ...patch }, all));
  return { ...res, all };
}

// 'playcricket' is how rounds made before the move to PlayHQ were tagged; they are refreshed the same way.
const isFixtureSource = src => !!src && (src.type === 'playhq' || src.type === 'playcricket');

// Each association has its own PlayHQ organisation id (set in Settings).
// The association's PlayHQ organisation id (the Edge Function reads it from the database itself).
function playhqOrgId(store) {
  const id = (store.org || {}).playhqOrgId;
  if (!id) throw new Error('This association is not connected to PlayHQ yet. Contact Third Umpire to set it up.');
  return id;
}

// Fetch the whole season, rebuild the umpires' date list, and create / update each competition's next round.
export async function syncFixtures(store, { today, onProgress } = {}) {
  const pc = playhqOrgId(store);
  const api = fixtureApi(store);
  const seasons = await fetchSeasons(api, pc);
  const cur = seasons.find(x => x.current) || seasons[0];
  if (!cur) throw new Error('No season found');
  const comps = await fetchCompetitions(api, pc, cur.id);
  const games = await loadFixtures({ api, comps, from: '0000-01-01', to: '9999-12-31', onProgress });
  return saveSeasonAndRounds(store, { season: { id: cur.id, name: cur.name }, games, comps, today });
}

// Keep the association's groups in step with its fixtures. The first time, groups are suggested from
// its competitions' own names ("Shires", "Frank Gray", ...). Every sync after that puts each grade in the
// group of the competition PlayHQ currently lists it under (an existing group of that name, or a new one) when
// it is new or its competition changed; a grade the officer moved keeps its group,
// drops grades no longer in the fixtures, and removes groups left with no grades. Umpire counts stand.
// A competition new to the association whose games fall on dates the officer added to a group of their own (one made in
// Add dates, e.g. Friday Night) joins that group: silently when only one such group has its dates; when several do, it
// goes in the one with most of them and the officer is asked (org.groupChoices) on Allocate.
export function ownGroupFor(compDates, ownGroups, added) {
  const hits = ownGroups.map(g => ({ key: g.key, n: ((added || {})[g.key] || []).filter(d => compDates.has(d)).length })).filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n);
  return { key: hits.length ? hits[0].key : null, options: hits.map(x => x.key) };
}

export async function ensureGroups(store, games, comps = [], added = null) {
  const org = store.org;
  if (!org || !store.saveOrg || !games.length) return false;
  const gradeComp = new Map();
  for (const g of games) if (!gradeComp.has(g.grade)) gradeComp.set(g.grade, g.comp || '');
  // Each competition's game dates, to match against the officer's own groups' added dates.
  const compDates = new Map();
  for (const g of games) { const c = g.comp || ''; if (!compDates.has(c)) compDates.set(c, new Set()); for (const d of g.days || []) compDates.get(c).add(d.date); }
  const ownGroups = (org.groups || []).filter(g => g.own);
  const choices = [...(org.groupChoices || [])];
  const compNames = [...new Set([...comps.map(c => c.name), ...gradeComp.values()])].filter(Boolean);
  let groups = (org.groups || []).map(g => ({ ...g }));
  const gradeGroups = { ...(org.gradeGroups || {}) };
  const gradeUmpires = { ...(org.gradeUmpires || {}) };
  const sug = suggestGroups(compNames, org.name || '', groups);
  for (const [grade, comp] of gradeComp) {
    if (!(grade in gradeUmpires)) gradeUmpires[grade] = suggestUmpires(grade, comp, { juniors: !!org.juniorsUmpired });
    // A grade still in the competition it was in last time keeps the group it is in: the officer may have moved it
    // in Settings (T20 into Seniors, say). Only a new grade, or one PlayHQ now lists elsewhere, is placed again.
    const was = gradeGroups[grade];
    if (was && groups.some(g => g.key === was) && (!org.gradeComps || !(grade in org.gradeComps) || org.gradeComps[grade] === comp)) continue;
    // A new competition on the officer's own group's dates goes there.
    const own = ownGroupFor(compDates.get(comp) || new Set(), ownGroups, added);
    if (own.key) {
      gradeGroups[grade] = own.key;
      if (own.options.length > 1) {
        const at = choices.find(x => x.comp === comp);
        if (at) { if (!at.grades.includes(grade)) at.grades.push(grade); } else choices.push({ comp, grades: [grade], options: own.options });
      }
      continue;
    }
    const s = sug.groups.find(g => g.key === sug.compGroup[comp]) || sug.groups[0];
    const same = groups.find(g => g.name === s.name);
    if (same) gradeGroups[grade] = same.key;
    // A group added once the association already had groups is new to members who already answered.
    else { const g = { ...s, ...((org.groups || []).length ? { addedAt: new Date().toISOString() } : {}) }; groups.push(g); gradeGroups[grade] = g.key; }
  }
  for (const gr of Object.keys(gradeGroups)) if (!gradeComp.has(gr)) delete gradeGroups[gr];
  for (const gr of Object.keys(gradeUmpires)) if (!gradeComp.has(gr)) delete gradeUmpires[gr];
  groups = groups.filter(g => g.own || Object.values(gradeGroups).includes(g.key));   // the officer's own groups stay, grades or not
  // Groups the officer had keep their order; new ones follow in the suggested order (Senior, Junior, T20 first).
  const had = (org.groups || []).map(g => g.key);
  const rank = g => (had.includes(g.key) ? had.indexOf(g.key) : 1000 + sug.groups.findIndex(x => x.key === g.key));
  groups.sort((a, b) => rank(a) - rank(b));
  // The grades and competitions as PlayHQ lists them now: Settings shows exactly these, not games kept from earlier syncs.
  const gradeComps = Object.fromEntries(gradeComp);
  const groupChoices = choices.filter(x => x.grades.some(gr => gradeComp.has(gr)));
  const same = JSON.stringify([org.groups, org.gradeGroups, org.gradeUmpires, org.gradeComps, org.groupChoices || []]) === JSON.stringify([groups, gradeGroups, gradeUmpires, gradeComps, groupChoices]);
  if (same) return false;
  await store.saveOrg({ groups, gradeGroups, gradeUmpires, gradeComps, groupChoices, updatedAt: new Date().toISOString() });
  applyOrg(store.org);
  return true;
}

// Shared with the demo: turn a season's games into the calendar plus one next round per competition.
// Which saved season a PlayHQ season is. The same one (by id, or linked earlier); or a season the officer started
// with their own dates before PlayHQ had it, which joins the first PlayHQ season other than the one before it.
export function seasonRecord(stored, season) {
  if (!stored) return { ...season };
  const keep = { added: stored.added, kept: stored.kept };
  if (stored.id === season.id) return { ...season, ...keep };
  if (stored.playhqId === season.id) return { ...season, id: stored.id, playhqId: season.id, ...keep };
  if (stored.manual && !stored.playhqId) {
    if (stored.after && stored.after === season.id) return null;          // PlayHQ still has the season before: wait
    return { ...season, id: stored.id, playhqId: season.id, linkedAt: new Date().toISOString(), ...keep };
  }
  return { ...season };
}

export async function saveSeasonAndRounds(store, { season, games, comps = [], today, source = undefined }) {
  const stored = store.getSeason ? await store.getSeason().catch(() => null) : null;
  await ensureGroups(store, games, comps, stored && stored.added);
  const rec = seasonRecord(stored, season);
  const at = new Date().toISOString();
  if (!rec) {
    // The officer's new season is not in PlayHQ yet: keep it (only its check time moves on) and leave the old season's games alone.
    const cal = mergeAdded(stored.calendar, stored.added);
    await store.saveSeason({ ...stored, calendar: cal, firstSeen: restamp(stored, cal), schema: SCHEMA, updatedAt: at });
    return [];
  }
  const cal = mergeAdded(buildCalendar(games), rec.added);
  // Dates new since the last fetch are stamped now; a season seen for the first time has all its dates stamped as old.
  const same = stored && rec.id === stored.id;
  await store.saveSeason({ ...rec, ...(same ? { notices: stored.notices } : {}), calendar: cal, firstSeen: same ? restamp(stored, cal) : stampDates(cal), schema: SCHEMA, updatedAt: at });
  season = { id: rec.id, name: rec.name, ...(rec.playhqId ? { playhqId: rec.playhqId } : {}) };
  const settings = await store.getSettings();
  const existing = await store.listRounds();
  const made = [];
  const jobs = [];                       // the saves, done several at a time afterwards: one round trip each is slow when run in a line
  const startDay = (store.org && Number.isInteger(store.org.weekStart)) ? store.org.weekStart : 1;
  const ROUND_ID = /^[a-z0-9_-]+-(\d{4}-\d{2}-\d{2})$/;
  for (const { key } of COMPS) {
    const list = games.filter(g => compKeyOf(g) === key);
    const compIds = [...new Set(list.map(g => g.compId).filter(Boolean))].concat(comps.filter(c => compKeyOf(c.name) === key).map(c => c.id));
    for (const win of roundWindows(list, today, Infinity, startDay)) {      // every week left in the season
      const id = `${key}-${win.from}`;
      // Keep the round already made for this group and week (rounds made before weeks were used were
      // named after their first game's date), so its allocations carry over.
      const have = existing.find(r => r.id === id)
        || existing.find(r => r.comp === key && !made.includes(r.id) && (r.end || '') >= today
          && ROUND_ID.test(r.id) && weekOf(r.start || r.id.match(ROUND_ID)[1], startDay) === win.from);
      if (have) {
        jobs.push(async () => {
          await applyFresh(store, have, win.games, settings);
          if (isFixtureSource(have.source)) {                       // also moves rounds tagged 'playcricket' over to 'playhq'
            const next = { ...have.source, type: 'playhq', comps: compIds, from: win.from, to: win.to };
            const cur = have.source;
            if (cur.type !== 'playhq' || cur.from !== win.from || cur.to !== win.to || JSON.stringify(cur.comps || []) !== JSON.stringify(compIds)) await store.saveRound({ id: have.id, source: next });
          }
        });
        made.push(have.id);
        continue;
      }
      const fullGames = win.games.map(g => ({ ...g, slots: defaultSlotsFn(settings)(g), alloc: {} }));
      const round = buildRound({ key, win, games: fullGames, season, compIds, source });
      jobs.push(async () => {
        await store.saveRound(round);
        await store.saveGames(id, fullGames);
        if (store.saveFixtureList) await store.saveFixtureList(id, fixtureList(round, fullGames));
      });
      made.push(id);
    }
  }
  // Upcoming rounds no longer made (their grades moved to another group, or the group was removed):
  // their games are marked as gone, so nothing is shown twice. Allocations stay with the games.
  for (const r of existing) {
    if (made.includes(r.id) || !ROUND_ID.test(r.id) || (r.end || '') < today) continue;
    jobs.push(() => applyFresh(store, r, [], settings));
  }
  await runLimited(jobs, 8);
  return made;
}

// Run the jobs at most `limit` at a time; the first failure stops the rest from starting and is thrown.
async function runLimited(jobs, limit) {
  let next = 0, failed = null;
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, async () => {
    while (next < jobs.length && !failed) {
      try { await jobs[next++](); } catch (e) { failed = failed || e; }
    }
  }));
  if (failed) throw failed;
}

// "Update fixtures" on one round: refetch its competition for the same week and merge.
export async function refreshRound(store, round, settings) {
  const src = round.source || {};
  if (!isFixtureSource(src) || !store.playhq) return null;
  const api = fixtureApi(store);
  const comps = (await fetchCompetitions(api, playhqOrgId(store), src.seasonId)).filter(c => (src.comps || []).includes(c.id));
  // Only this group's games: a competition can feed more than one group.
  const fresh = (await loadFixtures({ api, comps, from: src.from, to: src.to })).filter(g => compKeyOf(g) === round.comp);
  return applyFresh(store, round, fresh, settings);
}
