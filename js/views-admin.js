// Screens for the appointments officer.

import { h, NAME_RULE, providerInput, toast, setChildren, busy, copyText, mapsLink, todayLocal, navigate, ask, popup, filterPopup, filterButton , pageHead, sectionHead } from './ui.js';
import {
  fmtDay, fmtRange, gradeShort, compareGrades, groupSections, allocFor, buildBusyMap, assignmentWarnings,
  slotOptions, recount, summarise, formatSummary, publishState, nameParts, fullName, compareMembers, seasonLoads, autoAllocate, applyChanges, umpireText, slotCount, isPicked, newPid, emailKey,
  joinFieldsFor, joinSettings,
  availStatus, availKey, seasonStartOf, compLabel, compKeyOf, roundColumns, COMPS, reliabilityOf, publishedSnapshot, changedStamp, roundShort, umpiresForGrade, suggestUmpires, firstGroup, setGroups, groupNeedsUmpires, memberStatus, STATUS_LABEL, STATUS_CHIP, membershipOf, MEMBERSHIP_LABEL, MEMBERSHIP_CHIP, MEMBER_CHANGE, canUmpire, isActiveUmpire,
} from './logic.js';
import { saveReportPdf } from './report-pdf.js';
import { can, isFullAdmin } from './perms.js';
import { applyWithdrawals, dismissWithdrawals } from './withdrawals.js';
import { applyPlayerUmpires, claimsFrom, playerUmpireAllowed } from './player-umpire.js';
const puEnabled = store => playerUmpireAllowed(store.org) && !!(store.org.playerUmpire && store.org.playerUmpire.enabled);
import { membershipTypes, feeFor, money } from './views-org.js';
import { membershipLink } from './views-member.js';
const profileLink = (u, text) => h('a', { class: 'member-link', href: `/member/${encodeURIComponent(u.pid)}`, title: 'Open profile' }, text === undefined ? u.name : text);
import { applyImport, planAvailability, guessAvailColumns, answerCode, answerKey, calendarFor, choiceDates, roundOptions, AVAIL_FIELDS, ANSWER_CHOICES } from './import-availability.js';
import { planMembers, applyMembers, FILLABLE, MEMBER_FIELDS, VALUE_FIELDS, matchColumns, providerGuess, headKey } from './import-members.js';
import { readXlsx } from './xlsx-read.js';
import { parseTable } from './import-availability.js';
import { openAddDates, openGroupChoice, seasonIsOver } from './added-dates.js';
import { syncFixtures, currentRound, visibleRounds, needsSync, pullNeedsSync, addDays, weekOf, upcomingRounds } from './rounds.js';

// Suspended or rejected: not offered for games and left off availability sheets.
const barred = u => ['suspended', 'rejected'].includes(membershipOf(u));
const homeMembers = { umpiring: [], mship: [], mtype: [], openFilter: '', panel: false, draft: null, q: '', sort: null, importOpen: false, comp: '', avail: { importOpen: true } };   // kept while the page is open


const roundHeading = r => `${r.comp ? compLabel(r.comp) + ' · ' : ''}${r.title}`;

// Every round, finished or not, stays open: an admin can change its umpires and save or publish it again at any time.
function tabs(rid, active, email = true) {
  const t = [['', 'Assign'], ['/availability', 'Availability'], ['/report', email ? 'Report & email' : 'Report']];
  return h('nav', { class: 'tabs noprint' }, t.map(([p, label]) =>
    h('a', { class: 'tab' + (active === p ? ' active' : ''), href: `/round/${rid}${p}` }, label)));
}

// ---------------------------------------------------------------------------
// Allocate: one tile per competition showing its next round
// ---------------------------------------------------------------------------

// "Select grades" popup: tick the grades the committee wants umpires for. Only ticked grades are
// listed on the board, and the slot totals follow. `onDone` runs after saving.
async function openGradesModal({ store, round, chosenGames = new Set(), onDone }) {
  const [games, settings] = await Promise.all([store.listGames(round.id), store.getSettings()]);
  // Every grade of the group that plays this round. Grades that start with no umpires (juniors, Blast, ...) are
  // unticked; ticking one here turns it on for the association (Settings no longer sets this).
  const live = games.filter(g => !g.removed && compKeyOf(g) === (round.comp || firstGroup()));
  const grades = [...new Set(live.map(g => g.grade))].sort(compareGrades);
  const count = gr => live.filter(g => g.grade === gr).length;
  // Umpires per game: what the board has, else what the association set for the grade, else 1.
  const perGame = g => ((g.slots || 0) || umpiresForGrade(g.grade) || 1);
  // A game turned on only because a player umpire chose it does not count as selecting its grade.
  const want = Object.fromEntries(grades.map(gr => [gr, live.some(g => g.grade === gr && isPicked(g) && !g.puOnly)]));
  const hasPu = g => Object.values(g.alloc || {}).some(arr => (arr || []).some(a => a && a.pu));
  const isPuGame = g => chosenGames.has(g.id) || hasPu(g);         // chosen right now, or in it as a player umpire
  const puGames = gr => live.filter(g => g.grade === gr && isPicked(g) && isPuGame(g)).length;
  const typeOf = gr => formatSummary(live.filter(g => g.grade === gr));              // the competition's match type: One Day / Two Day / T20

  const dlg = h('dialog', { class: 'modal', 'aria-label': 'Select grades' });
  const total = h('span', { class: 'muted' });
  const rows = grades.map(gr => {
    const cb = h('input', { type: 'checkbox', checked: want[gr], id: 'g-' + gr.replace(/\W+/g, '_') });
    cb.onchange = () => { want[gr] = cb.checked; showTotal(); };
    return { gr, cb, row: h('label', { class: 'grade-row' }, cb, h('span', { class: 'chip grade' }, gradeShort(gr)), h('span', { class: 'muted' }, `${count(gr)} game${count(gr) === 1 ? '' : 's'}`),
      h('span', { class: 'muted' }, typeOf(gr)),
      puGames(gr) > 0 && h('span', { class: 'chip pu' }, `${puGames(gr)} player umpire game${puGames(gr) === 1 ? '' : 's'}`)) };
  });
  function showTotal() {
    const picked = grades.filter(gr => want[gr]);
    const slots = picked.reduce((n, gr) => n + live.filter(g => g.grade === gr).reduce((m, g) => m + perGame(g) * g.days.length, 0), 0);
    total.textContent = picked.length ? `${picked.length} grade${picked.length === 1 ? '' : 's'} · ${slots} umpire slots` : 'No grades selected';
  }
  const setAll = on => { rows.forEach(r => { r.cb.checked = on; want[r.gr] = on; }); showTotal(); };
  const done = h('button', { class: 'btn primary', type: 'button' }, 'Done');
  done.onclick = busy(done, async () => {
    const changed = [];
    for (const g of games) {
      const mine = !g.removed && (g.grade in want) && compKeyOf(g) === (round.comp || firstGroup());
      if (!mine) continue;
      if (want[g.grade]) {                                   // the grade is selected: every game, and none is "player umpire only" any more
        const n = perGame(g);
        if (n !== (g.slots || 0) || g.puOnly) { g.slots = n; g.puOnly = false; changed.push({ ...g }); }
      } else if (isPuGame(g)) {
        // A game a player umpire chose stays on by itself when its grade is unticked.
        if (!g.puOnly || !g.slots) { g.slots = g.slots || 1; g.puOnly = true; changed.push({ ...g }); }
      } else if (g.slots) { g.slots = 0; changed.push({ ...g }); }
    }
    // Grades that were set to no umpires and are ticked now: they need umpires from here on, everywhere (this
    // round's slots, later rounds, and the dates members give availability for).
    const turnedOn = grades.filter(gr => want[gr] && umpiresForGrade(gr) === 0);
    if (turnedOn.length) {
      const gradeUmpires = { ...((store.org && store.org.gradeUmpires) || {}) };
      for (const gr of turnedOn) gradeUmpires[gr] = Math.max(1, ...live.filter(g => g.grade === gr).map(perGame));
      await store.saveOrg({ gradeUmpires, updatedAt: new Date().toISOString() });
      setGroups({ ...store.org, gradeUmpires });
      const season = await store.getSeason();
      if (season) await store.saveSeason({ ...season, updatedAt: '1970-01-01T00:00:00.000Z' });   // availability dates rebuilt with them
    }
    if (changed.length) await store.saveGames(round.id, changed);
    const patch = { ...summarise(games), changedAt: changedStamp(round, games) };
    await store.saveRound({ id: round.id, ...patch });
    Object.assign(round, patch);
    const slotsByGrade = { ...(settings.slotsByGrade || {}) };
    for (const gr of grades) slotsByGrade[gr] = want[gr] ? Math.max(...live.filter(g => g.grade === gr).map(perGame)) : 0;   // remembered for the next round
    await store.saveSettings({ slotsByGrade });
    dlg.close(); dlg.remove();
    if (onDone) await onDone();
  });
  const cancel = h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); dlg.remove(); } }, 'Cancel');
  dlg.append(
    h('h2', {}, `${compLabel(round.comp || firstGroup())} · ${round.title}`),
    h('p', { class: 'muted' }, 'Tick the grades that need umpires.', games.some(g => !g.removed && g.puOnly) && ' A game a player umpire chose stays on the board until they withdraw.'),
    h('div', { class: 'row-between' }, total, h('span', {}, h('button', { class: 'link', type: 'button', onclick: () => setAll(true) }, 'All'), ' · ', h('button', { class: 'link', type: 'button', onclick: () => setAll(false) }, 'None'))),
    h('div', { class: 'grade-list' }, rows.map(r => r.row), !grades.length && h('p', { class: 'muted' }, 'No games in this round.')),
    h('div', { class: 'modal-actions' }, cancel, done));
  dlg.addEventListener('cancel', () => dlg.remove());
  document.body.append(dlg);
  showTotal();
  dlg.showModal();
}

const homeWeeks = { more: 0 };             // kept for this page load only

export async function viewAdminHome(ctx) {
  const { store, S } = ctx;
  const today = todayLocal();
  const wrap = h('div', { class: 'alloc-home' });
  // Weeks loaded with "Load next week" stay loaded until the page is refreshed or the browser closed.
  const state = { rounds: [], season: null, syncing: false, error: '', more: homeWeeks.more, dropouts: [] };

  async function load() {
    state.dropouts = await applyWithdrawals(store);         // umpires who pulled out of a published round, until the officer says 'Got it'
    try { state.pu = await applyPlayerUmpires(store, { today, enabled: puEnabled(store) }); } catch (e) { console.error('player umpires', e); }
    [state.rounds, state.season] = await Promise.all([store.listRounds(), store.getSeason()]);
  }

  const empty = c => h('div', { class: 'card comp-tile empty' }, h('h2', {}, c.label), h('p', { class: 'muted' }, state.syncing ? 'Loading fixtures…' : 'No upcoming games'));

  const startDay = Number.isInteger(store.org && store.org.weekStart) ? store.org.weekStart : 1;
  // A tile shows only its own week's days; a two-day game's second day next week is a note, not a date.
  function tile(r, week, cont = []) {
    const c = COMPS.find(x => x.key === r.comp) || { label: compLabel(r.comp) };
    const st = r.stats || { needed: 0, filled: 0 };
    const picked = r.picked || 0;
    const end = addDays(week, 6);
    const here = (r.dates || []).filter(d => d >= week && d <= end);
    const later = (r.dates || []).filter(d => d > end);
    const pub = publishState(r);
    // Games, not places: a two-day game is one game, filled only when every place on both days is.
    const n = st.gamesFilled ?? 0, of = st.games || 0;
    const pct = of ? Math.round(n / of * 100) : 0;
    return h('div', { class: 'card comp-tile' },
      h('a', { class: 'tile-body', href: `/round/${r.id}` },
        h('div', { class: 'tile-top' },
          h('h2', {}, c.label),
          picked > 0 && h('span', { class: 'tag ' + (pub.key === 'live' ? 'ok' : pub.key === 'stale' ? 'warn' : '') }, pub.short)),
        Array.isArray(r.starts) && r.starts.length
          // One line per start day, so games on Saturday and on Sunday are not read as one two-day game.
          ? h('ul', { class: 'plain tile-starts' }, r.starts.map(s => h('li', {},
            h('strong', { class: 'tile-round' }, fmtDay(s.date)), ' ',
            // Date · round · count, on one line: the later day drops its weekday when it is the same as the start day's.
            h('span', { class: 'muted' }, (s.round ? `· ${roundShort(s.round)} · ` : '') + `${s.n} ${s.type ? s.type + ' ' : ''}game${s.n === 1 ? '' : 's'}`
              + (s.later.length ? `, ${s.later.length === 1 ? 'day 2' : 'then'} ${s.later.map(d => (fmtDay(d).split(',')[0] === fmtDay(s.date).split(',')[0] ? fmtDay(d).replace(/^\w+, /, '') : fmtDay(d)).replace(/ /g, '\u00a0')).join(' or ')}` : '')
              + (s.noLater ? ` (${s.noLater} with no day 2 in the fixtures yet)` : '')))))
          : h('ul', { class: 'plain tile-starts' }, h('li', {}, h('strong', { class: 'tile-round' }, here.map(d => fmtDay(d)).join(' & ')), ' ',
            h('span', { class: 'muted' }, r.formats || '', later.length ? ` · continues ${later.map(fmtDay).join(' & ')}` : ''))),
        picked
          ? h('div', { class: 'tile-stats' },
              h('div', { class: 'tile-count' }, h('span', {}, `${picked} grade${picked === 1 ? '' : 's'} selected`),
                h('span', {}, h('strong', {}, n), ` of ${of} games filled`)),
              h('div', { class: 'pbar' + (of && n >= of ? ' done' : '') }, h('span', { style: `width:${pct}%` })))
          : h('div', { class: 'tile-stats tile-choose' }, h('span', {}, 'No grades chosen yet'), h('span', { class: 'go', onclick: () => OPEN_GRADES.add(r.id) }, 'Choose Grades →'))),
      contLines(cont, week));
  }
  // Inside a group's tile: its two-day games from an earlier week whose second day is this week.
  const contLines = (cont, week) => cont.length > 0 && h('ul', { class: 'plain tile-cont' }, cont.map(r => h('li', { class: 'info-panel' },
    h('span', { class: 'info-i', 'aria-hidden': 'true' }, 'i'),
    h('span', {}, `Day 2 of the two-day games from ${fmtDay(r.start)}, allocated ${weekOf(r.start, startDay) === addDays(week, -7) ? 'last week' : `in the week of ${fmtDay(weekOf(r.start, startDay))}`}.`))));
  // A group with only second days this week still gets its tile, so it sits with the group.
  const contTile = (comp, cont, week) => h('div', { class: 'card comp-tile cont-only' },
    h('h2', {}, compLabel(comp)), contLines(cont, week));
  const weekName = w => {
    const now = weekOf(today, startDay);
    return w === now ? 'This Week' : w === addDays(now, 7) ? 'Next Week' : w < now ? 'Started Last Week' : `Week of ${fmtDay(w)}`;
  };
  // Second days of two-day games that started in an earlier week, shown in their group's tile for the week they fall in.
  const continuing = week => upcomingRounds(state.rounds, today).filter(r => groupNeedsUmpires(r.comp))
    .filter(r => weekOf(r.start, startDay) < week && (r.dates || []).some(d => d >= week && d <= addDays(week, 6)));
  const weekTiles = set => {
    const cont = continuing(set.week);
    const of = comp => cont.filter(r => (r.comp || firstGroup()) === (comp || firstGroup()));
    const used = new Set();
    const tiles = set.map(r => { const c = used.has(r.comp) ? [] : of(r.comp); used.add(r.comp); return tile(r, set.week, c); });
    const alone = [...new Set(cont.map(r => r.comp))].filter(c => !used.has(c)).map(c => contTile(c, of(c), set.week));
    return [...tiles, ...alone];
  };

  // "Fixtures updated 10 min ago": when the fixtures were last brought in from PlayHQ.
  const ago = iso => {
    const m = Math.round((Date.now() - Date.parse(iso || 0)) / 60000);
    if (!iso || !Number.isFinite(m)) return '';
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 60 * 24 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
  };
  function draw() {
    // Groups whose grades are all set to None need no umpires: no tile.
    const shown = visibleRounds(state.rounds.filter(r => groupNeedsUmpires(r.comp)), today, state.more, startDay);
    setChildren(wrap,
      pageHead({ under: state.season && state.season.name, title: 'Allocate', cls: 'home-head', actions: h('div', { class: 'home-sync' },
          h('span', { class: 'muted small' }, state.syncing ? 'Updating fixtures…' : state.season && state.season.updatedAt ? `Fixtures updated ${ago(state.season.updatedAt)}` : '')) }),
      state.error && h('p', { class: 'notice warn' }, state.error, ' ', h('button', { class: 'link', type: 'button', onclick: () => sync() }, 'Try again')),
      // A new PlayHQ competition on the dates of more than one of the officer's own groups: which one it joins.
      ((store.org && store.org.groupChoices) || []).map(ch => h('div', { class: 'notice warn added-conflicts' },
        h('span', {}, `PlayHQ has a new competition, ${ch.comp}. Choose its group.`), ' ',
        h('button', { class: 'btn small', type: 'button', onclick: () => openGroupChoice({ store, choice: ch, onSaved: () => (store.playhq ? sync() : draw()) }) }, 'Choose'))),
      state.dropouts.length > 0 && h('section', { class: 'dropouts alert-bad' },
        h('button', { class: 'alert-head', type: 'button', 'aria-expanded': String(!!state.dropsOpen), onclick: () => { state.dropsOpen = !state.dropsOpen; draw(); } },
          h('strong', {}, `${state.dropouts.length} ${state.dropouts.length === 1 ? 'umpire has' : 'umpires have'} pulled out of published games`),
          h('span', { class: 'alert-toggle' }, state.dropsOpen ? 'Hide' : 'Review')),
        state.dropsOpen && h('div', { class: 'alert-body' },
          h('ul', { class: 'plain' }, state.dropouts.map(d => h('li', {}, h('strong', {}, d.name), ' can’t do ',
            d.shown.map((g, i) => [i ? ', ' : '', h('a', { href: `/round/${g.roundId}` }, `${g.label} (${fmtDay(g.date)})`)])))),
          h('p', { class: 'muted small' }, 'Those places are now empty and the games are flagged on the board.'),
          h('button', { class: 'btn small', type: 'button', onclick: async ev => { ev.currentTarget.disabled = true; await dismissWithdrawals(store, state.dropouts); state.dropouts = []; draw(); } }, 'Got it'))),
      state.pu && (state.pu.added.length + state.pu.removed.length + state.pu.blocked.length) > 0 && h('div', { class: 'notice pu-note' },
        h('span', { class: 'tag info' }, 'Player Umpires'),
        h('ul', { class: 'plain' },
          state.pu.added.map(x => h('li', {}, `${x.name} chose `, h('a', { href: `/round/${x.roundId}` }, `${x.label} (${fmtDay(x.date)})`), ' — added to the board')),
          state.pu.removed.map(x => h('li', {}, `${x.name} no longer wants `, h('a', { href: `/round/${x.roundId}` }, `${x.label} (${fmtDay(x.date)})`), ' — taken off')),
          state.pu.blocked.map(x => h('li', { class: 'warn-text' }, `${x.name} chose `, h('a', { href: `/round/${x.roundId}` }, `${x.label} (${fmtDay(x.date)})`), ', but both places are taken')))),
      shown.sets.map(set => h('section', { class: 'week' },
        sectionHead(weekName(set.week), `${fmtDay(set.week)} – ${fmtDay(addDays(set.week, 6))}`, 'week-head'),
        h('div', { class: 'cards' }, weekTiles(set)))),
      (e => e.length > 0 && h('div', { class: 'cards' }, e.map(empty)))(COMPS.filter(c => groupNeedsUmpires(c.key) && !currentRound(state.rounds, c.key, today))),
      shown.hasMore && h('div', { class: 'load-more' }, h('button', { class: 'btn', type: 'button', onclick: () => { state.more = ++homeWeeks.more; draw(); } }, 'Load next week')));
  }

  async function sync() {
    if (state.syncing) return;
    state.syncing = true; state.error = ''; draw();
    try { await syncFixtures(store, { today }); await load(); }
    catch (e) { console.error(e); state.error = `Could not load the fixtures (${e.message || e}).`; }
    state.syncing = false; draw();
  }

  await load();
  draw();
  // First visit, or fixtures more than half a day old, or a competition has no round yet: fetch in the background.
  // A pull to refresh on this page (set by the app, see app.js) also fetches, unless that was done a moment ago.
  const pulled = !!S.pulledAt && Date.now() - S.pulledAt < 10000; S.pulledAt = 0;
  if (store.playhq && (needsSync(state.season, state.rounds, today, Date.now(), store.org) || (pulled && pullNeedsSync(state.season)))) sync();
  return wrap;
}

// Past allocations: finished rounds that were worked on (something allocated, or published), newest first.
export async function viewPastAllocations(ctx) {
  const { store } = ctx;
  const today = todayLocal();
  const past = (await store.listRounds()).filter(r => (r.end || '') < today && (r.published || ((r.stats || {}).filled || 0) > 0))
    .sort((x, y) => (y.start || '').localeCompare(x.start || ''));
  return h('div', {},
    pageHead({ title: 'Past Allocations' }),
    h('section', { class: 'card past-rounds' },
      !past.length && h('p', { class: 'muted' }, 'Nothing here yet. A round moves here once its last day has passed, if it was published or had umpires allocated.'),
      h('ul', { class: 'plain' }, past.map(r => { const st = r.stats || { needed: 0, filled: 0 };
        return h('li', {}, h('a', { class: 'past-row', href: `/round/${r.id}` },
          h('strong', {}, fmtRange(r.dates || [r.start, r.end])), h('span', {}, r.comp ? compLabel(r.comp) : (r.title || '')), h('span', { class: 'muted' }, r.formats || ''),
          h('span', { class: 'chip' }, `${st.filled}/${st.needed} slots filled`), h('span', { class: 'chip ' + (r.published ? 'ok' : 'warn') }, r.published ? 'Published' : 'Not published'))); }))));
}

// ---------------------------------------------------------------------------
// Allocation board
// ---------------------------------------------------------------------------

const OPEN_GRADES = new Set();                   // round ids whose grade picker opens as soon as the board does (tapped "Choose Grades" on a tile)
const DRAFTS = new Map();                         // round id → unsaved board changes (see viewBoard)
export async function viewBoard(ctx, rid) {
  const { store } = ctx;
  const mayPublish = can(ctx.S, 'publish');                    // without it: allocate and save; an admin who can publish sends it out
  try { await applyWithdrawals(store); } catch (e) { console.error('dropouts', e); }               // anyone who pulled out, first
  try { await applyPlayerUmpires(store, { today: todayLocal(), enabled: puEnabled(store) }); } catch (e) { console.error('player umpires', e); }   // games members chose themselves
  const round = await store.getRound(rid);
  if (!round) return h('p', { class: 'notice warn' }, 'Round not found.');
  const [games, umpires, availList, rounds, settings] = await Promise.all([
    store.listGames(rid), store.listUmpires(), store.listAvailability((round.season && round.season.id) || 'manual'), store.listRounds(), store.getSettings(),
  ]);
  // Anyone with availability can be picked (non-members in a group of their own); suspended or rejected
  // people are never offered, whatever their availability says.
  const pickable = umpires.filter(u => !barred(u));
  const B = { ui: { grades: false, warns: false }, round, games, umpires: pickable, settings, availByEmail: Object.fromEntries(availList.map(a => [a.email, a])) };
  const { claimOf, chosenGames } = claimsFrom(availList, umpires, puEnabled(store));   // games player umpires chose: they come first
  // A game is a player umpire game only while someone has chosen it or is in it as one. Tidy up any
  // left marked from a choice that has since been given back.
  const puIn = g => Object.values(g.alloc || {}).some(arr => (arr || []).some(a => a && a.pu));
  for (const g of games) {
    if (!(g.puOnly || g.puGame) || chosenGames.has(g.id) || puIn(g)) continue;
    const anyone = Object.values(g.alloc || {}).some(arr => (arr || []).some(Boolean));
    if (g.puOnly && !anyone) { g.slots = 0; g.puOnly = false; }
    g.puGame = false;
    await store.saveGame(rid, g);
  }
  // Picking umpires is kept on this device until the officer presses Save or Publish: nothing goes to the cloud (and nothing is
  // checked against other people's changes) before then. What is kept is only the board's own fields of each game, plus the game as it
  // was first read, so that Save can tell what someone else changed in the meantime.
  // Kept for as long as the page is open (moving between the round's tabs keeps them); refreshing the browser starts again from
  // the last saved draft or the published version.
  const drafts = (DRAFTS.has(rid) ? DRAFTS : DRAFTS.set(rid, { games: {}, bases: {} })).get(rid);
  const persistDraft = () => {};
  const mineOf = g => ({ alloc: structuredClone(g.alloc || {}), slots: g.slots, changeNote: g.changeNote || '' });
  const unsaved = () => Object.keys(drafts.games).length;
  // The saved games with this device's unsaved changes laid over them.
  const overlay = list => {
    for (const id of Object.keys(drafts.games)) {
      const g = list.find(x => x.id === id);
      if (!g) { delete drafts.games[id]; delete drafts.bases[id]; continue; }                // the game is gone: nothing to keep
      Object.assign(g, structuredClone(drafts.games[id]));
      if (store.setGameBase) store.setGameBase(rid, drafts.bases[id]);                     // changes by others are told apart from this copy
    }
    persistDraft();
    return list;
  };
  overlay(games);
  const hadDrafts = unsaved() > 0;
  // An umpire who has a later day of an earlier round's multi-day game (a Two Day game's second day lands in this round's week) is
  // busy that day here too, even if this round's game that day lasts one day: those earlier games count towards who is free.
  const myDates = new Set(games.flatMap(g => (g.days || []).map(d => d.date)));
  const carried = [];
  for (const r of rounds) {
    if (r.id === rid || !r.season || !round.season || r.season.id !== round.season.id) continue;
    if (!(r.starts || []).some(x => (x.later || []).some(d => myDates.has(d)))) continue;
    try { carried.push(...(await store.listGames(r.id)).filter(g => !g.removed && (g.days || []).some(d => myDates.has(d.date)))); } catch (e) { console.error('earlier round', e); }
  }
  const otherStats = rounds.filter(r => r.id !== rid && r.season && round.season && r.season.id === round.season.id).map(r => r.stats);
  const wrap = h('div', { class: 'assign-board' });
  const FIXTURE_NOTE = /^(Teams changed|Ground:|Date\/time:)/, seenNotes = new Map(), seenSave = [];

  // Every change to the allocation is stamped, so the board can say whether what umpires can see is current.
  const applyStats = () => { const patch = { ...summarise(B.games), changedAt: changedStamp(B.round, B.games) }; Object.assign(B.round, patch); return patch; };
  const persistStats = async () => { const patch = applyStats(); await store.saveRound({ id: rid, ...patch }); };
  if (hadDrafts) applyStats();                   // unsaved changes already count towards "changed since published"
  // Only the grades the officer picked are listed; the rest of the competition stays out of the way.
  const visible = () => B.games.filter(isPicked);
  // Redrawing keeps the screen where it was: whatever the officer was working on (the box they just used, else the first one in
  // view) stays at the same place on the screen, even when something above it appears or disappears (the warnings box, the chips).
  const draw = () => {
    const y = window.scrollY, act = document.activeElement;
    const slots = () => [...wrap.querySelectorAll('select.slot')];
    const anchor = act && act.matches && act.matches('select.slot') ? act : slots().find(s => { const t = s.getBoundingClientRect().top; return t >= 0 && t < innerHeight; });
    const key = anchor && anchor.getAttribute('aria-label'), top = anchor ? anchor.getBoundingClientRect().top : 0, had = anchor === act;
    setChildren(wrap, build());
    window.scrollTo(0, y);
    const now = key && slots().find(s => s.getAttribute('aria-label') === key);
    if (now) {
      const d = now.getBoundingClientRect().top - top;
      if (Math.abs(d) > 0.5) window.scrollBy(0, d);
      if (had) now.focus({ preventScroll: true });
    }
  };
  const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(e.message || String(e), 'err'); draw(); } };

  // A "no longer available" note goes as soon as the officer puts someone new in that game.
  const DROPOUT = / is no longer available on /;
  const newPeople = (g, alloc) => Object.entries(alloc || {}).some(([date, arr]) => {
    const had = new Set(((g.alloc || {})[date] || []).filter(Boolean).map(a => a.p));     // someone new on that day
    return (arr || []).some(a => a && !had.has(a.p));
  });
  // A change is made here at once and kept on this device; the cloud hears about it at Save or Publish.
  function touch(g, before) {
    if (!drafts.bases[g.id]) drafts.bases[g.id] = before;
    drafts.games[g.id] = mineOf(g);
    persistDraft();
  }
  async function writeGame(g, patch) {
    if (patch.alloc && DROPOUT.test(g.changeNote || '') && newPeople(g, patch.alloc)) patch = { ...patch, changeNote: '' };
    const before = structuredClone(g);
    Object.assign(g, patch);
    touch(g, before);
    applyStats();
  }
  function writeGameFast(g, patch) {
    if (patch.alloc && DROPOUT.test(g.changeNote || '') && newPeople(g, patch.alloc)) patch = { ...patch, changeNote: '' };
    const before = structuredClone(g);
    Object.assign(g, patch);
    touch(g, before);
    applyStats();                                  // the counts and the "changed since published" note follow at once too
    draw();
    return Promise.resolve();
  }
  // Everything on the board read again from the cloud, so what others changed (even where it did not clash with this device's
  // changes) shows up. Used right after Save and Publish, when nothing is waiting on this device any more.
  async function reloadFromCloud() {
    if (store.refreshData) store.refreshData();
    const [fresh, round_, av, um] = await Promise.all([
      store.listGames(rid), store.getRound(rid), store.listAvailability((round.season && round.season.id) || 'manual'), store.listUmpires()]);
    B.games = overlay(fresh);
    if (round_) B.round = round_;
    B.availByEmail = Object.fromEntries(av.map(a => [a.email, a]));
    B.umpires = um.filter(u => !barred(u));
  }
  // Save: send this device's changes to the cloud, checking each game against what others have saved since it was read.
  // Only a field both people changed asks anything. Returns how many games were saved.
  async function saveDraft() {
    let n = 0;
    for (const id of Object.keys(drafts.games)) {
      const g = B.games.find(x => x.id === id);
      if (!g) { delete drafts.games[id]; delete drafts.bases[id]; persistDraft(); continue; }
      let res;
      try { res = await store.saveGame(rid, { ...g }); }
      catch (e) {
        if (e && e.reload) { delete drafts.games[id]; delete drafts.bases[id]; persistDraft(); }     // they chose the other person's version
        throw e;
      }
      if (res && res.theirs) Object.assign(g, res.merged);
      delete drafts.games[id]; delete drafts.bases[id]; persistDraft();
      n++;
    }
    if (n) await persistStats();
    return n;
  }

  async function setAlloc(g, date, i, entry) {
    const alloc = structuredClone(g.alloc || {});
    const arr = (alloc[date] ||= []);
    while (arr.length <= i) arr.push(null);
    arr[i] = entry;
    await writeGameFast(g, { alloc });
  }


  function collectWarnings() {
    const busy = buildBusyMap([...B.games, ...carried]), out = [];
    for (const g of visible()) {
      if (g.removed) continue;
      for (const d of g.days) {
        allocFor(g, d.date).forEach((a, i) => {
          if (!a) return;
          const u = B.umpires.find(x => x.pid === a.p);
          if (!u) { out.push({ g, d, text: `${a.n}: umpire not found in the umpire list` }); return; }
          const w = assignmentWarnings({ game: g, date: d.date, slotIndex: i, umpire: u, availByEmail: B.availByEmail, busy, claimOf });
          if (w.length) out.push({ g, d, text: `${u.name}: ${w.join('; ')}` });
        });
      }
    }
    return out;
  }

  // The warning sign: hovering shows the reasons on a laptop; tapping (or Enter) opens a small box with them, which closes by
  // itself after a few seconds, or when you tap elsewhere, scroll or press Escape.
  let openWarn = null;
  function warnIcon(msgs) {
    const icon = h('button', { type: 'button', class: 'warn-icon', title: msgs.join('\n'), 'aria-label': `Warning: ${msgs.join('. ')}` }, '\u26a0');
    icon.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      const wasMine = openWarn && openWarn.icon === icon;
      if (openWarn) openWarn.close();
      if (wasMine) return;
      const pop = h('div', { class: 'warn-pop', role: 'status' }, msgs.map(m => h('div', {}, m)));
      document.body.append(pop);
      const r = icon.getBoundingClientRect(), pw = pop.offsetWidth;
      pop.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - pw / 2, innerWidth - pw - 8))}px`;
      pop.style.top = `${Math.min(r.bottom + 6, innerHeight - pop.offsetHeight - 8)}px`;
      const timer = setTimeout(() => cur.close(), 6000);
      const away = ev => { if (!pop.contains(ev.target)) cur.close(); };
      const esc = ev => { if (ev.key === 'Escape') cur.close(); };
      const cur = openWarn = { icon, close() {
        clearTimeout(timer); pop.remove(); openWarn = null;
        document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc); removeEventListener('scroll', cur.close, true);
      } };
      document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc); addEventListener('scroll', cur.close, true);
    };
    return icon;
  }

  // The umpire list for one slot on a phone: a sheet over the lower part of the screen, with a search box.
  function pickerSheet({ title, sub, groups, opts, label, cur, sel }) {
    const dlg = h('dialog', { class: 'pick-sheet', 'aria-label': title });
    const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
    const choose = pid => { close(); if ((sel.value || '') === pid) return; sel.value = pid; sel.dispatchEvent(new Event('change')); };
    const q = h('input', { type: 'search', class: 'pick-q', placeholder: 'Search umpires', 'aria-label': 'Search umpires', autocomplete: 'off' });
    const list = h('div', { class: 'pick-list' });
    const row = (name, subText, pid, dim) => h('button', { type: 'button', class: 'pick-row' + (dim ? ' dim' : '') + ((cur ? cur.p : '') === pid ? ' on' : ''), onclick: () => choose(pid) },
      h('span', {}, h('span', { class: 'pn' }, name), subText && h('span', { class: 'ps' }, subText)), h('span', { class: 'pr', 'aria-hidden': 'true' }));
    const draw = () => {
      const t = q.value.trim().toLowerCase(), kids = [];
      if (!t) kids.push(row('\u2014 Unallocated \u2014', 'Clear this slot', '', false));
      if (cur && !opts.some(o => o.umpire.pid === cur.p) && (!t || cur.n.toLowerCase().includes(t))) kids.push(row(`${cur.n} (inactive)`, '', cur.p, false));
      for (const [k, name] of groups) {
        const items = opts.filter(o => o.group === k && (!t || o.umpire.name.toLowerCase().includes(t)));
        if (!items.length) continue;
        kids.push(h('div', { class: 'pick-head' }, name));
        items.forEach(o => kids.push(row(o.umpire.name, o.elsewhere ? 'Player umpire elsewhere' : '', o.umpire.pid, k === 'unavailable' || k === 'allocated' || k === 'none')));
      }
      if (!kids.length) kids.push(h('p', { class: 'muted pick-none' }, 'No umpire matches'));
      setChildren(list, ...kids);
    };
    q.addEventListener('input', draw);
    dlg.append(h('span', { class: 'pick-grip', 'aria-hidden': 'true' }),
      h('div', { class: 'pick-top' }, h('div', {}, h('strong', {}, title), h('div', { class: 'muted' }, sub)),
        h('button', { type: 'button', class: 'pick-x', 'aria-label': 'Close', onclick: close }, '\u2715')),
      h('div', { class: 'pick-qwrap' }, q), list);
    dlg.addEventListener('click', e => { if (e.target === dlg) close(); });         // the dimmed area above the sheet
    dlg.addEventListener('close', () => dlg.remove());
    draw(); document.body.append(dlg); dlg.showModal();
    const on = list.querySelector('.pick-row.on'); if (on) on.scrollIntoView({ block: 'center' });
  }

  function slotSelect(g, date, i, busyMap, loads) {
    const cur = allocFor(g, date)[i];
    const opts = slotOptions({ game: g, date, slotIndex: i, umpires: B.umpires, availByEmail: B.availByEmail, busy: busyMap, loads, claimOf });
    const multi = g.days.length > 1;
    // Two-day games: umpires free on every day come first, so one pick can cover both days.
    const GROUPS = multi
      ? [['chosen', 'Player umpire (chose this game)'], ['both', 'Available Both Days'], ['ok', 'Available This Day Only'], ['nonmember', 'Available Non-Member'], ['allocated', 'Already allocated'], ['none', 'No Response Yet'], ['unavailable', 'Unavailable']]
      : [['chosen', 'Player umpire (chose this game)'], ['ok', 'Available'], ['nonmember', 'Available Non-Member'], ['allocated', 'Already allocated'], ['none', 'No Response Yet'], ['unavailable', 'Unavailable']];
    const label = o => `${o.umpire.name}${o.elsewhere ? ' · player umpire elsewhere' : ''}`;
    const sel = h('select', { class: 'slot' + (cur ? '' : ' empty'), 'aria-label': `Umpire ${i + 1}, ${gradeShort(g.grade)} ${g.home.name}, ${fmtDay(date)}`,
      onchange: guard(async () => {
        const u = B.umpires.find(x => x.pid === sel.value);
        if (!u) { await setAlloc(g, date, i, null); return; }
        // Picking someone for Day 1 of a two-day game also fills the empty later days when that
        // umpire is free and clean there. Day 2 can still be changed on its own.
        const alloc = structuredClone(g.alloc || {});
        // Putting a player umpire back in the game they chose marks them as the player umpire again.
        const put = (dt) => { const arr = (alloc[dt] ||= []); while (arr.length <= i) arr.push(null); arr[i] = claimOf(u.pid, dt, compKeyOf(g)) === g.id ? { p: u.pid, n: u.name, pu: true } : { p: u.pid, n: u.name }; };
        put(date);
        const cleanPick = !assignmentWarnings({ game: g, date, slotIndex: i, umpire: u, availByEmail: B.availByEmail, busy: busyMap, claimOf }).length;
        if (cleanPick && g.days.length > 1 && date === g.days[0].date) {
          for (const d of g.days.slice(1)) {
            if (allocFor(g, d.date)[i]) continue;
            if (!assignmentWarnings({ game: g, date: d.date, slotIndex: i, umpire: u, availByEmail: B.availByEmail, busy: busyMap, claimOf }).length) { put(d.date); }
          }
        }
        await writeGameFast(g, { alloc });
      }) },
    h('option', { value: '' }, '— unallocated —'),
    GROUPS.map(([k, name]) => {
      const items = opts.filter(o => o.group === k);
      return items.length > 0 && h('optgroup', { label: name }, items.map(o => h('option', { value: o.umpire.pid, selected: !!cur && cur.p === o.umpire.pid }, label(o))));
    }));
    if (cur && !opts.some(o => o.umpire.pid === cur.p)) sel.append(h('option', { value: cur.p, selected: true }, `${cur.n} (inactive)`));
    if (cur) sel.title = cur.n;                                    // the full name, when a long one is cut short
    const warn = cur ? (() => {
      const u = B.umpires.find(x => x.pid === cur.p);
      return u ? assignmentWarnings({ game: g, date, slotIndex: i, umpire: u, availByEmail: B.availByEmail, busy: busyMap, claimOf }) : ['Umpire not in list'];
    })() : [];
    // What shows is a plain field with the person's initials and name; the phone's own list still opens on a tap,
    // because the real picker lies invisibly over it.
    const ini = cur ? (cur.n || '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() : '';
    // On a phone the phone's own list would fill the screen with no way out but picking someone, so a sheet of ours opens
    // instead: it can be closed (the X, a tap above it, or the back swipe) and searched. It hands the choice to the same <select>.
    const phone = typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;
    const hit = phone && h('button', { type: 'button', class: 'slot-hit', 'aria-label': sel.getAttribute('aria-label') + (cur ? ': ' + cur.n : ': unallocated'),
      onclick: () => pickerSheet({ title: `Umpire ${i + 1}`, sub: `${gradeShort(g.grade)} ${g.home.name} \u00b7 ${fmtDay(date)}`, groups: GROUPS, opts, label, cur, sel }) });
    if (phone) sel.tabIndex = -1;
    const face = h('div', { class: 'slot-face' + (phone ? ' sheet' : '') + (cur ? '' : ' empty') + (warn.length ? ' warned' : '') },
      cur && h('span', { class: 'ini', 'aria-hidden': 'true' }, ini),
      h('span', { class: 'nm', 'aria-hidden': 'true' }, cur ? cur.n : 'Unallocated'),
      h('span', { class: 'caret', 'aria-hidden': 'true' }, '\u25be'), sel, hit);
    return h('div', { class: 'slot-wrap' }, face,
      // The tag follows the person, not the entry: it shows whenever the one who chose this game is in it.
      cur && (cur.pu || claimOf(cur.p, date, compKeyOf(g)) === g.id) && h('span', { class: 'chip pu', title: 'Chose this game themselves' }, 'Player Umpire'),
      warn.length > 0 && warnIcon(warn));
  }

  function gameRow(g, busyMap, loads) {
    const n = slotCount(g);
    return h('tr', { class: (g.removed ? 'removed ' : '') + (gradeShort(g.grade).length > 3 ? 'long-grade ' : '') + (n && allocFor(g, g.days[0].date).some(a => !a) ? 'needs' : '') },
      h('td', { class: 'c-grade' }, h('span', { class: 'chip grade' }, gradeShort(g.grade))),
      h('td', { class: 'c-fix' }, h('div', { class: 'fixture' }, g.home.name, h('span', { class: 'muted' }, ' v '), g.away.name),
        g.puOnly && h('div', null, h('span', { class: 'chip pu', title: 'A player umpire chose this game, so it stays on the board even though its grade is not ticked' }, 'Player umpire game')),
        (g.changeNote || seenNotes.get(g.id)) && h('div', { class: 'change' }, '✎ ', g.changeNote || seenNotes.get(g.id), ' ',
          h('button', { class: 'link', type: 'button', onclick: guard(async () => { seenNotes.delete(g.id); if (g.changeNote) await writeGame(g, { changeNote: '' }); draw(); }) }, 'dismiss'))),
      h('td', { class: 'c-ground' }, mapsLink(g) ? h('a', { href: mapsLink(g), target: '_blank', rel: 'noopener' }, g.ground || '—') : (g.ground || '—'),
        g.days[0].time && h('span', { class: 'muted time' }, g.days[0].time)),
      // The umpires: one picker per place. The 2nd umpire's place holds a small dashed "+ person" button until
      // it is wanted; then it is the 2nd picker, with an × to take it away again (set on the first day for all days).
      h('td', { class: 'c-ump' }, g.removed ? h('span', { class: 'chip warn' }, 'removed')
        : n ? g.days.map((d, di) => h('div', { class: 'day-block' },
          g.days.length > 1 && h('div', { class: 'day-label' }, h('strong', {}, `Day ${d.day}`), ` · ${fmtDay(d.date)}`),
          h('div', { class: 'slots' },
            Array.from({ length: n }, (_, i) => slotSelect(g, d.date, i, busyMap, loads)),
            // The + and × sit in a side column of their own (later days keep a blank of the same size, so the pickers line up).
            n === 1 && (di === 0 ? h('button', { class: 'slot-add', type: 'button', 'aria-label': 'Add 2nd umpire', title: 'Add 2nd umpire', onclick: () => setUmpires(g, 2) },
              h('span', { 'aria-hidden': 'true' }, '+'), personIcon())
              : h('span', { class: 'slot-add spacer', 'aria-hidden': 'true' })),
            n === 2 && (di === 0 ? h('button', { class: 'slot-remove', type: 'button', 'aria-label': 'Remove 2nd umpire', title: 'Remove 2nd umpire', onclick: () => setUmpires(g, 1) }, '×')
              : h('span', { class: 'slot-remove spacer', 'aria-hidden': 'true' })))))
          : h('span', { class: 'muted' }, 'No umpire needed')));
  }
  // One umpire or two. Taking the 2nd away clears whoever was in that place, asking first if someone was.
  const setUmpires = (g, want) => guard(async () => {
    const alloc = structuredClone(g.alloc || {});
    if (want < 2) {
      const named = g.days.map(d => (alloc[d.date] || [])[1]).filter(Boolean);
      if (named.length && !await ask(`Take ${named[0].n} off as 2nd umpire${g.days.length > 1 ? ' (all days)' : ''}?`, { ok: 'Take off', danger: true })) return;
      for (const d of g.days) if (alloc[d.date]) alloc[d.date] = alloc[d.date].slice(0, 1);
    }
    await writeGame(g, { slots: want, alloc });
    draw();
  })();
  const personIcon = () => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'person-icon');
    svg.innerHTML = '<circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4.5 20c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
    return svg;
  };

  function build() {
    const loads = seasonLoads([...otherStats, recount(B.games)]);
    const busyMap = buildBusyMap([...B.games, ...carried]);
    const st = recount(B.games);
    const warnings = collectWarnings();
    const sections = groupSections(visible());

    // Publishing is a button, not a tick box, so the state is always readable:
    // never published → Publish; published and current → Published <when>; changed since → Re-publish.
    const pub = publishState(B.round);
    const publishBtn = h('button', { class: 'btn pub-main ' + (pub.key === 'live' ? '' : 'primary'), type: 'button', title: pub.label },
      pub.key === 'stale' ? 'Re-publish' : pub.key === 'live' ? pub.label : 'Publish');
    publishBtn.disabled = pub.key === 'live';
    publishBtn.onclick = busy(publishBtn, guard(async () => {
      publishBtn.textContent = pub.key === 'stale' ? 'Re-publishing…' : 'Publishing…';      // the tap shows at once
      await saveDraft();                         // this device's changes are checked against others' and saved first
      await reloadFromCloud();                   // ...and what others changed comes in, so it is in what gets published
      // Umpires see this copy until the next publish; the officer can keep working on the board meanwhile.
      const patch = { published: true, publishedAt: new Date().toISOString(), publishedAlloc: publishedSnapshot(B.games) };
      Object.assign(B.round, patch);
      await store.saveRound({ id: rid, ...patch });
      const left = recount(B.games).needed - recount(B.games).filled;
      toast((pub.key === 'stale' ? 'Re-published: umpires can see the changes' : 'Published: umpires can see their allocations')
        + (left > 0 ? ` (${left} place${left === 1 ? '' : 's'} still empty)` : ''), 'ok');
      draw();
    }));
    const draftBtn = h('button', { class: 'btn pub-main primary', type: 'button', title: 'Save these changes so other admins can see them. Umpires only see them once published.' }, 'Save');
    draftBtn.onclick = busy(draftBtn, guard(async () => {
      const n = await saveDraft();
      await reloadFromCloud();
      if (!B.round.draftSavedAt) { const patch = { draftSavedAt: new Date().toISOString() }; Object.assign(B.round, patch); await store.saveRound({ id: rid, ...patch }); }
      toast('Saved: other admins can see it. Umpires will not until you publish.', 'ok');
      draw();
    }));
    const unpublishBtn = h('button', { class: 'link', type: 'button' }, 'Unpublish');
    unpublishBtn.onclick = guard(async () => {
      if (!await ask('Hide these allocations from umpires again?', { ok: 'Unpublish', danger: true })) return;
      Object.assign(B.round, { published: false, draftSavedAt: '' });      // back to step 1: Save, then Publish
      await store.saveRound({ id: rid, published: false, draftSavedAt: '' });
      toast('Unpublished: umpires can no longer see this round');
      draw();
    });

    const toggle = (label, field, hint, confirmFn) => {
      const cb = h('input', { type: 'checkbox', checked: !!B.round[field], onchange: guard(async () => {
        if (cb.checked && confirmFn && !await ask(confirmFn())) { cb.checked = false; return; }
        B.round[field] = cb.checked; await store.saveRound({ id: rid, [field]: cb.checked });
        toast(`${label}: ${cb.checked ? 'on' : 'off'}`);
      }) });
      return h('label', { class: 'toggle' }, cb, h('span', {}, h('strong', {}, label), h('small', { class: 'muted' }, hint)));
    };

    const nGrades = new Set(visible().filter(g => !g.puOnly).map(g => g.grade)).size;      // grades ticked: a game kept only for a player umpire is not a ticked grade
    const gradesBtn = h('button', { class: 'btn', type: 'button', 'data-act': 'grades', onclick: () => openGradesModal({ store, round: B.round, chosenGames, onDone: async () => {
        // The picker has just saved how many umpires each game needs: that wins over a slot count kept in this device's unsaved edits.
        const saved = await store.listGames(rid);
        for (const g of saved) if (drafts.games[g.id]) { drafts.games[g.id].slots = g.slots; if (drafts.bases[g.id]) drafts.bases[g.id].slots = g.slots; }
        B.games = overlay(saved); B.settings = await store.getSettings(); B.round = await store.getRound(rid); draw(); } }) },
      'Select grades', nGrades > 0 && h('span', { class: 'count' }, String(nGrades)));

    const clearBtn = h('button', { class: 'btn danger', type: 'button' }, 'Clear all');
    clearBtn.onclick = guard(async () => {
      for (const g of B.games) {
        if (!Object.keys(g.alloc || {}).length) continue;
        const before = structuredClone(g);
        g.alloc = {}; touch(g, before);
      }
      applyStats(); draw();
    });
    const pct = st.needed ? Math.round(100 * st.filled / st.needed) : 0;
    // Umpires allocated: of the people who said they are available for these games, how many have a game. Where there are two-day
    // games, those free on every day are counted apart from those free on only some of the days.
    const pools = (() => {
      const games = visible().filter(g => !g.removed);
      const dates = [...new Set(games.flatMap(g => g.days.map(d => d.date)))].sort();
      const comps = [...new Set(games.map(g => compKeyOf(g)))];
      const heldOver = buildBusyMap(carried);            // already on a game of an earlier round that runs into these days
      const held = (u, d, c) => ((heldOver[availKey(c, d)] || {})[u.pid] || []).length > 0;
      const free = (u, d) => comps.some(c => (availStatus(B.availByEmail, u, c, d) === 'yes' || claimOf(u.pid, d, c)) && !held(u, d, c));      // said yes, or chose a game as a player umpire, and is not already on an earlier round's game that day
      const onDays = new Map();               // umpire -> the days they have a game on
      for (const g of games) for (const [d, arr] of Object.entries(g.alloc || {})) for (const x of (arr || [])) if (x) (onDays.get(x.p) || onDays.set(x.p, new Set()).get(x.p)).add(d);
      const who = B.umpires.map(u => ({ u, days: dates.filter(d => free(u, d)).length })).filter(x => x.days > 0);
      // Someone free on every day only counts once they have a game on every day: a game on just one of them is still work to do.
      const row = (label, list, both) => {
        const got = x => { const n = (onDays.get(x.u.pid) || new Set()).size; return both ? n >= dates.length : n > 0; };
        const kindOf = u => dates.some(d => comps.some(c => claimOf(u.pid, d, c))) ? 'player' : canUmpire(u) ? 'member' : 'non';
        return { label, of: list.length, n: list.filter(got).length, todo: list.filter(x => !got(x)).map(x => {
          const mine = [...(onDays.get(x.u.pid) || [])].sort();
          return { u: x.u, dates: dates.filter(d => free(x.u, d)), kind: kindOf(x.u), partial: mine }; }) };
      };
      if (!games.length) return [];
      if (!games.some(g => g.days.length > 1)) return [row('', who, false)];
      return [row('Both Days', who.filter(x => x.days === dates.length), true), row('One Day Only', who.filter(x => x.days < dates.length), false)];
    })();
    // Tapping an umpires bar lists who is still without a game, in a window that closes on a tap outside it, the cross, or Escape.
    const showTodo = (p) => {
      const dlg = h('dialog', { class: 'modal todo-pop', 'aria-label': 'Not yet allocated' });
      const close = () => { dlg.close(); dlg.remove(); };
      const kinds = [['member', 'Members'], ['non', 'Non-members'], ['player', 'Player umpires']];
      const part = p.todo.filter(x => x.partial.length);      // two-day umpires with a game on only some of their days
      const groups = list => kinds.map(([k, t]) => [t, list.filter(x => x.kind === k).sort((a, b) => compareMembers(a.u, b.u))]).filter(([, l]) => l.length).map(([t, l]) => [
        h('p', { class: 'todo-sec' }, `${t} · ${l.length}`), ...l.map(x => h('div', { class: 'todo-row' }, x.u.name))]);
      const partSec = () => part.length ? [h('p', { class: 'todo-sec' }, `Allocated one day only · ${part.length}`), ...part.sort((a, b) => compareMembers(a.u, b.u)).map(x => h('div', { class: 'todo-row' }, x.u.name, h('span', { class: 'todo-on' }, ' · on ' + x.partial.map(d => fmtDay(d)).join(', '))))] : [];
      const days = [...new Set(p.todo.flatMap(x => x.dates))].sort();
      const body = p.label === 'One Day Only'
        ? days.map(d => [h('p', { class: 'todo-day' }, fmtDay(d)), ...groups(p.todo.filter(x => x.dates.includes(d)))])
        : [...groups(p.todo.filter(x => !x.partial.length)), ...partSec()];
      dlg.append(h('div', { class: 'todo-head' }, h('h2', {}, `${p.todo.length} not yet allocated${p.label ? ' · ' + p.label : ''}`),
        h('button', { type: 'button', class: 'todo-x', 'aria-label': 'Close', onclick: close }, '\u00d7')), h('div', { class: 'todo-list' }, body));
      dlg.addEventListener('click', e => { if (e.target === dlg) close(); });       // a tap on the dim area round the box
      dlg.addEventListener('close', () => dlg.remove());
      document.body.append(dlg); dlg.showModal();
    };
    const fillRow = (n, of, text, p) => h('div', Object.assign({ class: 'summary fill' + (of && n === of ? ' done' : '') + (p && p.todo.length ? ' tappable' : '') },
      p && p.todo.length ? { role: 'button', tabindex: '0', onclick: () => showTodo(p), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showTodo(p); } } } : {}),
      h('div', { class: 'pbar', 'aria-hidden': 'true' }, h('span', { style: `width:${of ? Math.round(100 * n / of) : 0}%` })),
      h('span', {}, h('strong', {}, String(n)), text));
    const openOf = s => s.games.reduce((n, g) => n + (g.removed ? 0 : g.days.reduce((m, d) => m + allocFor(g, d.date).filter(a => !a).length, 0)), 0);
    return [
      pageHead({ back: { href: '/allocate', label: 'Allocate' }, title: roundHeading(B.round), sub: fmtRange(B.round.dates), cls: 'board-head' }),
      tabs(rid, '', isFullAdmin(ctx.S)),
      h('div', { class: 'board-tools' },
        h('div', { class: 'actions' }, gradesBtn, clearBtn),
        // Two steps, one button at a time: with changes only on this device it is Save (other admins can then see them);
        // once they are saved it turns into Publish / Re-publish (umpires see them), or says when it was published.
        h('div', { class: 'publish' }, (unsaved() || (!B.round.published && !B.round.draftSavedAt) || !mayPublish) ? draftBtn : publishBtn, mayPublish && B.round.published && unpublishBtn,
          !mayPublish && !unsaved() && B.round.draftSavedAt && publishState(B.round).key !== 'live' && h('span', { class: 'muted small no-publish' }, 'Saved. An admin who can publish sends it to umpires.')),
        h('div', { class: 'fills' },
          fillRow(st.filled, st.needed, ` of ${st.needed} slots filled`),
          pools.map(p => fillRow(p.n, p.of, ` of ${p.of} Available Umpires Allocated${p.label ? ' · ' + p.label : ''}`, p)))),
      warnings.length > 0 && h('details', { class: 'warns', open: B.ui.warns, ontoggle: e => { B.ui.warns = e.target.open; } },
        h('summary', {}, h('span', { class: 'w-ico', 'aria-hidden': 'true' }, '\u26a0'), h('strong', {}, `${warnings.length} warning${warnings.length > 1 ? 's' : ''}`),
          h('span', { class: 'w-toggle' }, h('span', { class: 'show' }, 'Review'), h('span', { class: 'hide' }, 'Hide'))),
        h('ul', {}, warnings.map(w => h('li', {}, `${gradeShort(w.g.grade)} ${w.g.home.name} v ${w.g.away.name}, ${fmtDay(w.d.date)} — ${w.text}`)))),
      sections.map(s => h('section', { class: 'card board-sec' },
        h('div', { class: 'sec-head' }, h('h2', {}, s.label),
          h('span', { class: 'muted small' }, fmtRange(s.dates), ' · ', (n => n ? `${n} open` : 'All filled')(openOf(s)))),
        h('div', { class: 'table-wrap' }, h('table', { class: 'board alloc-board' },        // stacks into cards on a phone
          h('thead', {}, h('tr', {}, ['Grade', 'Fixture', 'Ground', 'Umpires'].map(c => h('th', {}, c)))),
          h('tbody', {}, s.games.map(g => gameRow(g, busyMap, loads))))))),
      !sections.length && h('p', { class: 'muted' }, 'No grades selected yet. Press Select grades to choose the grades that need umpires.'),
    ];
  }

  // A "Teams changed" / ground / time note is shown once: it stays on screen while this page is open, and is cleared in the cloud as
  // soon as it has been drawn, so coming back to the page later does not show it again. (Games with unsaved picks are left alone.)
  for (const g of B.games) {
    if (isPicked(g) && FIXTURE_NOTE.test(g.changeNote || '') && !drafts.games[g.id]) { seenNotes.set(g.id, g.changeNote); g.changeNote = ''; seenSave.push(g); }
  }
  draw();
  if (OPEN_GRADES.delete(rid)) { const b = wrap.querySelector('[data-act="grades"]'); if (b) b.click(); }
  for (const g of seenSave) Promise.resolve(store.saveGame(rid, { ...g })).catch(e => console.error('Could not clear a fixture note', e));
  return wrap;
}

// ---------------------------------------------------------------------------
// Availability overview
// ---------------------------------------------------------------------------

export async function viewAvailabilityOverview(ctx, rid) {
  const { store } = ctx;
  const round = await store.getRound(rid);
  if (!round) return h('p', { class: 'notice warn' }, 'Round not found.');
  const [umpires, availList, allGames] = await Promise.all([store.listUmpires(), store.listAvailability((round.season && round.season.id) || 'manual'), store.listGames(rid)]);
  const by = Object.fromEntries(availList.map(a => [a.email, a]));
  // Members, then people who are not members (yet) but gave availability; never suspended or rejected.
  const active = umpires.filter(u => canUmpire(u) || (!barred(u) && by[u.email] && Object.keys(by[u.email].days || {}).length)).sort(compareMembers);
  // Every playing date of the round, whether or not its grades are selected yet: availability is
  // about the day, and is what helps decide which grades to cover.
  const cols = roundColumns(allGames);
  // Player umpires: the game they chose shows in its competition's column; other competitions show
  // their answers as usual.
  const { pickOf } = claimsFrom(availList, umpires, puEnabled(store));
  const multi = new Set(cols.map(c => c.comp)).size > 1;
  const colName = c => (multi ? `${compLabel(c.comp)} · ` : '') + fmtDay(c.date);
  const ICON = { yes: ['✓', 'ok'], no: ['✗', 'no'], none: ['–', 'none'] };
  const counts = c => { const n = { yes: 0, no: 0, none: 0, pu: 0 }; active.forEach(u => { n[pickOf(u.pid, c.date, c.comp) ? 'pu' : availStatus(by, u, c.comp, c.date)]++; }); return n; };
  // Available every day of the round, then some days, then non-members who gave availability (they are not on the
  // Members list, but they are available: above everyone below), then player umpires (chose a game here), then
  // not available, then no answer; by last name within each, members before non-members.
  const rank = u => {
    if (cols.some(c => pickOf(u.pid, c.date, c.comp))) return 2;
    const s = cols.map(c => availStatus(by, u, c.comp, c.date));
    const yes = s.filter(x => x === 'yes').length;
    if (!canUmpire(u) && yes) return cols.length && yes === cols.length ? 1.5 : 1.6;
    return cols.length && yes === cols.length ? 0 : yes ? 1 : s.includes('no') ? 3 : 4;
  };
  const ordered = [...active].sort((a, b) => rank(a) - rank(b) || Number(!canUmpire(a)) - Number(!canUmpire(b)) || compareMembers(a, b));

  // Any column can be sorted from its heading, like the Members list: first click one way, second the other, third back
  // to the order above. A date column goes "available first" (then player umpire, not available, no reply).
  const sort = { col: null, dir: 'asc' };
  const cellRank = (u, c) => pickOf(u.pid, c.date, c.comp) ? 1 : ({ yes: 0, no: 2, none: 3 })[availStatus(by, u, c.comp, c.date)];
  const place = new Map(ordered.map((u, i) => [u, i]));
  const shown = () => {
    if (sort.col === null) return ordered;
    const sign = sort.dir === 'desc' ? -1 : 1;
    const c = typeof sort.col === 'number' ? cols[sort.col] : null;
    const first = (a, b) => nameParts(a).firstName.localeCompare(nameParts(b).firstName, undefined, { sensitivity: 'base' }) || compareMembers(a, b);
    const by_ = c ? (a, b) => cellRank(a, c) - cellRank(b, c) : sort.col === 'first' ? first : compareMembers;
    return [...ordered].sort((a, b) => sign * by_(a, b) || place.get(a) - place.get(b));
  };
  const sortHead = (key, label) => {
    const on = sort.col === key ? sort.dir : '';
    return h('th', { 'aria-sort': on === 'asc' ? 'ascending' : on === 'desc' ? 'descending' : 'none' },
      h('button', { type: 'button', class: 'sort-btn' + (on ? ' on' : ''), title: `Sort by ${label}`, 'data-sort': String(key),
        onclick: () => { sort.col === key ? (sort.dir === 'asc' ? sort.dir = 'desc' : sort.col = null) : (sort.col = key, sort.dir = 'asc'); drawTable(); const b = card.querySelector(`[data-sort="${key}"]`); if (b) b.focus({ preventScroll: true }); } },
        label, h('span', { class: 'sort-arrow', 'aria-hidden': 'true' }, on === 'asc' ? '\u25b2' : on === 'desc' ? '\u25bc' : '\u21c5')));
  };
  // The first and last name are two cells but one link: the whole row opens the profile (one link, on the first name, read
  // out as the full name) and the two names light up together, so there is no separate underline on each.
  const row = u => h('tr', { class: 'm-row' + (canUmpire(u) ? '' : ' nonmember'), 'data-pid': u.pid,
      onclick: e => { if (!e.target.closest('a, button, select, input')) { const a = e.currentTarget.querySelector('a.member-link'); if (a) a.click(); } } },
    h('td', { class: 'm-first' }, h('a', { class: 'member-link', href: `/member/${encodeURIComponent(u.pid)}`, 'aria-label': `${u.name}, open profile` }, nameParts(u).firstName || u.name)),
    h('td', { class: 'm-last' }, nameParts(u).lastName && h('span', { class: 'm-name' }, nameParts(u).lastName), !canUmpire(u) && h('span', { class: 'chip warn tag' }, 'Non-member')),
    cols.map(c => {
      const p = pickOf(u.pid, c.date, c.comp);
      if (p) return h('td', { class: 'av pu', title: `Chose ${gradeShort(p.grade)}: ${p.label}` },
        h('span', { class: 'chip pu' }, 'Player Umpire'), h('div', { class: 'muted small' }, `${gradeShort(p.grade)} \u00b7 ${p.label}`));
      const [t, k] = ICON[availStatus(by, u, c.comp, c.date)]; return h('td', { class: 'av ' + k }, t); }),
    h('td', {}));
  const tableBox = h('div', { class: 'table-wrap' });
  const drawTable = () => setChildren(tableBox, h('table', { class: 'board sheet' },
    h('thead', {}, h('tr', {}, sortHead('first', 'First Name'), sortHead('last', 'Last Name'), cols.map((c, i) => sortHead(i, colName(c))), h('th', {}, ''))),
    h('tbody', {}, shown().map(row))));

  const card = h('div', { class: 'card' },
      h('div', { class: 'summary' }, cols.map(c => { const n = counts(c); return h('span', { class: 'chip' }, `${colName(c)}: ${n.yes} available \u00b7 ${n.no} not available \u00b7 ${n.none} no reply${n.pu ? ` \u00b7 ${n.pu} player umpire${n.pu === 1 ? '' : 's'}` : ''}`); })),
      tableBox);
  drawTable();
  return h('div', {},
    pageHead({ back: { href: '/allocate', label: 'Allocate' }, title: roundHeading(round), sub: fmtRange(round.dates) }),
    tabs(rid, '/availability', isFullAdmin(ctx.S)),
    card);
}

// ---------------------------------------------------------------------------
// Season availability: every umpire against every round / date of one competition
// ---------------------------------------------------------------------------

export async function viewSeasonAvailability(ctx) {
  const mayEmail = isFullAdmin(ctx.S);                // emailing members is for Full Admins only
  const { store } = ctx;
  const today = todayLocal();
  const season = await store.getSeason();
  const again = () => navigate(location.pathname + location.search, { replace: true });
  // Nothing left to answer (no season yet, or the last one is over): the next season can start with the officer's own
  // dates, before PlayHQ has published even its first round.
  if (seasonIsOver(season, today)) {
    return h('div', {}, pageHead({ under: store.org && store.org.name, title: 'Availabilities' }),
      h('div', { class: 'card empty-dates' },
        h('h2', {}, 'No dates yet'),
        h('p', { class: 'muted' }, 'When PlayHQ publishes the fixtures, their dates show here on their own. To get availability sooner, add the dates you know now.'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => openAddDates({ store, season, newSeason: true, onSaved: again }) }, 'Add dates')));
  }
  const seasonId = season.id || 'manual';
  const [umpires, availList] = await Promise.all([store.listUmpires(), store.listAvailability(seasonId)]);
  const by = Object.fromEntries(availList.map(a => [a.email, a]));
  // Everyone whose availability is held, members first. Only active members can be appointed, so the
  // rest are marked: they still appear, because their answers came in with the season's import.
  let people = umpires.slice().sort((a, b) => Number(canUmpire(b)) - Number(canUmpire(a)) || compareMembers(a, b));
  const members = () => people.filter(canUmpire);
  const comps = COMPS.filter(c => groupNeedsUmpires(c.key) && season.calendar.some(e => (e.comp || firstGroup()) === c.key));
  const wrap = h('div');
  const ui = { comp: comps[0].key, past: false, q: '', on: null, ans: [], mem: [], sort: null };   // on = only umpires available that date; ans/mem = Filter choices
  const ICON = { yes: '\u2713', no: '\u2717', none: '' };
  const KLASS = { yes: 'ok', no: 'no', none: 'none' };
  const NEXT = { none: 'yes', yes: 'no', no: 'none' };
  const openImport = () => popup('avail-import-pop', `Bulk upload ${compLabel(ui.comp)} availability`,
    availabilityImportCard({ store, season, comp: () => ui.comp, people: () => people, by: () => Object.values(by), reload, ui, bare: true }));
  const draw = () => setChildren(wrap, build());
  const addDates = () => openAddDates({ store, season, comp: ui.comp, onSaved: again });
  const reload = async () => {
    const [us, list] = await Promise.all([store.listUmpires(), store.listAvailability(seasonId)]);
    people = us.slice().sort((a, b) => Number(canUmpire(b)) - Number(canUmpire(a)) || compareMembers(a, b));
    for (const k of Object.keys(by)) delete by[k];
    for (const a of list) by[a.email] = a;
    draw();
  };

  // The officer's change is saved straight away and marked, so it can be told apart from the umpire's own answer.
  async function setCell(u, date, value) {
    const rec = by[u.email] || { seasonId, email: u.email, name: u.name, days: {} };
    const key = availKey(ui.comp, date);
    const days = { ...(rec.days || {}) }, edited = { ...(rec.edited || {}) };
    if (value === 'none') delete days[key]; else days[key] = value;
    edited[key] = true;
    const next = { ...rec, seasonId, email: u.email, name: u.name, days, edited, updatedAt: new Date().toISOString() };
    await store.saveAvailability(next);
    by[u.email] = next;
  }

  function build() {
    // Every competition is laid out the same way: one column per playing date, upcoming dates first.
    const all = [...new Set(season.calendar.filter(e => (e.comp || firstGroup()) === ui.comp).flatMap(e => e.dates))].sort();
    const dates = ui.past ? all : all.filter(d => d >= today);
    const hasPast = all.some(d => d < today);
    if (ui.on && !dates.includes(ui.on)) ui.on = null;
    const st = (u, d) => availStatus(by, u, ui.comp, d);
    const answered = u => (by[u.email] && by[u.email].days && Object.keys(by[u.email].days).some(k => k.startsWith(ui.comp + ':')));
    const mem = members();
    // Someone who has said they don't do this competition (or only chooses their own games) has nothing to answer here.
    const optedOut = u => { const m = (by[u.email] || {}).modes; return !!m && (m.regular === false || (Array.isArray(m.comps) && !m.comps.includes(ui.comp))); };
    const missing = mem.filter(u => !answered(u) && !optedOut(u));
    const emails = missing.map(u => u.email);
    const others = people.filter(u => !canUmpire(u) && !barred(u) && answered(u));
    const q = ui.q.trim().toLowerCase();
    const shownPeople = [...mem, ...others];
    // Filter: answers (answered / not answered yet) and membership (member, or where a non-member stands). Ticks in one
    // group add together; the two groups narrow each other.
    const ansOf = u => missing.includes(u) ? 'no' : 'yes';
    const memOf = u => canUmpire(u) ? 'member' : memberStatus(u);
    const inAns = u => !ui.ans.length || ui.ans.includes(ansOf(u));
    const inMem = u => !ui.mem.length || ui.mem.includes(memOf(u));
    const filtered = shownPeople.filter(u => (!q || u.name.toLowerCase().includes(q)) && (!ui.on || st(u, ui.on) === 'yes') && inAns(u) && inMem(u));
    // Default order is the one the Assign board uses: last name, then first name. A heading's sort button sorts by that
    // column (A to Z or available first, then the reverse on the next tap); people with no answer stay at the end.
    const RANK = { yes: 0, no: 1 };
    const dirOf = key => (ui.sort && ui.sort.key === key ? ui.sort.dir : '');
    const sortOn = key => { const cur = dirOf(key); ui.sort = cur === 'asc' ? { key, dir: 'desc' } : cur === 'desc' ? null : { key, dir: 'asc' }; draw(); const b = wrap.querySelector(`[data-sort="${key}"]`); if (b) b.focus(); };
    const sortBtn = (key, label, title) => { const on = dirOf(key);
      return h('button', { type: 'button', class: 'sort-btn' + (on ? ' on' : ''), 'data-sort': key, title, 'aria-label': title, onclick: () => sortOn(key) },
        label, h('span', { class: 'sort-arrow', 'aria-hidden': 'true' }, on === 'asc' ? '\u25b2' : on === 'desc' ? '\u25bc' : '\u21c5')); };
    const rows = filtered.slice().sort((a, b) => {
      if (ui.sort) {
        const { key, dir } = ui.sort, sign = dir === 'desc' ? -1 : 1;
        if (key === 'first' || key === 'last') {
          const x = nameParts(a)[key === 'first' ? 'firstName' : 'lastName'] || '', y = nameParts(b)[key === 'first' ? 'firstName' : 'lastName'] || '';
          if (!x !== !y) return x ? -1 : 1;
          const c = x.localeCompare(y, undefined, { sensitivity: 'base' }) * sign; if (c) return c;
        } else {
          const x = RANK[st(a, key)] ?? 2, y = RANK[st(b, key)] ?? 2;
          if ((x === 2) !== (y === 2)) return x === 2 ? 1 : -1;
          if (x !== y) return (x - y) * sign;
        }
      }
      return compareMembers(a, b);
    });
    const months = [];
    for (const d of dates) { const m = new Date(d + 'T00:00:00Z').toLocaleDateString('en-AU', { month: 'long', timeZone: 'UTC' }); if (months.length && months[months.length - 1][0] === m) months[months.length - 1][1]++; else months.push([m, 1]); }
    const dayHead = d => { const x = new Date(d + 'T00:00:00Z'); return [x.toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' }), String(x.getUTCDate())]; };

    // Tapping anywhere in a name cell opens that person's profile, like a row on the Assign board.
    const openProfile = e => { if (!e.target.closest('a')) e.currentTarget.parentElement.querySelector('a.member-link').click(); };
    const cell = (u, d) => {
      const td = h('td', {});
      const btn = h('button', { type: 'button', class: 'avbtn' });
      const paint = () => {
        const v = st(u, d);
        td.className = 'av ' + KLASS[v] + (d < today ? ' past' : '');
        btn.textContent = ICON[v];
        btn.title = `${u.name}, ${fmtDay(d)}: ${v === 'yes' ? 'Available' : v === 'no' ? 'Not Available' : 'No Answer'}${by[u.email] && by[u.email].edited && by[u.email].edited[availKey(ui.comp, d)] ? ' (set by the officer)' : ''}. Click to change.`;
        btn.classList.toggle('edited', !!(by[u.email] && by[u.email].edited && by[u.email].edited[availKey(ui.comp, d)]));
      };
      btn.onclick = async () => {
        try { await setCell(u, d, NEXT[st(u, d)]); } catch (e) { console.error(e); toast(e.message || String(e), 'err'); }
        paint();
      };
      paint();
      td.append(btn);
      return td;
    };

    const search = h('input', { type: 'search', placeholder: 'Find an umpire', value: ui.q, 'aria-label': 'Find an umpire', class: 'grid-search' });
    search.oninput = () => { ui.q = search.value; draw(); const s2 = wrap.querySelector('.grid-search'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } };
    const toggleIn = (list, k) => { const at = list.indexOf(k); if (at >= 0) list.splice(at, 1); else list.push(k); };
    const memKeys = [...new Set(shownPeople.map(memOf))];
    const nOn = ui.ans.length + ui.mem.length + (ui.past ? 1 : 0);
    const openFilter = () => filterPopup({
      groups: () => [
        { title: 'Answers', items: [['yes', 'Answered'], ['no', 'Not Answered']].map(([k, t]) => ({ label: t, n: shownPeople.filter(u => ansOf(u) === k && inMem(u)).length, on: ui.ans.includes(k), toggle: () => toggleIn(ui.ans, k) })) },
        memKeys.length > 1 && { title: 'Membership', items: memKeys.map(k => ({ label: k === 'member' ? 'Member' : STATUS_LABEL[k], n: shownPeople.filter(u => memOf(u) === k && inAns(u)).length, on: ui.mem.includes(k), toggle: () => toggleIn(ui.mem, k) })) },
        hasPast && { title: 'Dates', items: [{ label: 'Show Past Dates', on: ui.past, toggle: () => { ui.past = !ui.past; } }] }],
      onChange: draw, onClear: () => { ui.ans = []; ui.mem = []; ui.past = false; } });
    // Not answered yet: an email to them all (BCC), or the addresses copied when there are too many for a draft.
    const emailRest = async () => {
      const url = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent(`${compLabel(ui.comp)} availability`)}&body=${encodeURIComponent('Hi,\n\nPlease mark your availability for the season in Third Umpire.\n\nThanks')}`;
      if (url.length > 1900) { const ok = await copyText(emails.join(', ')); toast(ok ? 'Too many for a draft, so the emails were copied. Paste them into BCC.' : 'Could not copy', ok ? 'warn' : 'err'); }
      else location.href = url;
    };
    const emailLabel = `Email ${emails.length} not answered`;
    const moreBtn = h('button', { type: 'button', class: 'btn tools-more', 'aria-label': 'More actions', onclick: () => {
      const p = popup('tools-menu', 'More', h('div', { class: 'menu-list' },
        mayEmail && emails.length > 0 && h('button', { type: 'button', class: 'menu-item', onclick: () => { p.close(); emailRest(); } }, emailLabel),
        h('button', { type: 'button', class: 'menu-item', onclick: () => { p.close(); addDates(); } }, 'Add dates'),
        h('button', { type: 'button', class: 'menu-item', onclick: () => { p.close(); openImport(); } }, 'Bulk upload')));
    } }, '\u22ef');

    return [
      pageHead({ under: season.name, title: 'Availabilities' }),
      h('nav', { class: 'tabs noprint' }, comps.map(c => h('button', { class: 'tab' + (c.key === ui.comp ? ' active' : ''), type: 'button', onclick: () => { ui.comp = c.key; ui.on = null; ui.mem = []; draw(); } }, c.label))),
      h('div', { class: 'page-tools noprint' },
        search, filterButton(nOn, openFilter),
        h('span', { class: 'tools-gap' }),
        h('button', { type: 'button', class: 'btn tools-wide', onclick: addDates }, 'Add dates'),
        h('button', { type: 'button', class: 'btn tools-wide', onclick: openImport }, 'Bulk upload'),
        mayEmail && emails.length > 0 && h('button', { type: 'button', class: 'btn tools-wide', onclick: emailRest }, emailLabel),
        moreBtn),
      h('div', { class: 'card season-card' },
        !dates.length ? h('p', { class: 'muted' }, 'No upcoming dates in this competition.')
          : h('div', { class: 'table-wrap season-grid' }, h('table', { class: 'board' },
            h('thead', {},
              h('tr', { class: 'months' }, h('th', { colspan: 2, class: 'namehead' }, ''), months.map(([m, n]) => h('th', { colspan: n }, m))),
              h('tr', {}, h('th', { class: 'namehead' }, sortBtn('first', 'First Name', 'Sort by first name')), h('th', { class: 'namehead' }, sortBtn('last', 'Last Name', 'Sort by last name')),
                dates.map(d => { const [w, n] = dayHead(d);
                  const on = dirOf(d);
                  return h('th', { class: d < today ? 'past' : '', 'aria-sort': on === 'asc' ? 'ascending' : on === 'desc' ? 'descending' : 'none' },
                    h('button', { type: 'button', class: 'sort-btn datebtn' + (on ? ' on' : ''), 'data-sort': d, title: 'Sort by ' + fmtDay(d), 'aria-label': 'Sort by ' + fmtDay(d), onclick: () => sortOn(d) },
                      h('span', { class: 'sub' }, w), h('span', {}, n), h('span', { class: 'sort-arrow', 'aria-hidden': 'true' }, on === 'asc' ? '\u25b2' : on === 'desc' ? '\u25bc' : '\u21c5'))); })),
            ),
            h('tbody', {}, rows.map(u => h('tr', { class: canUmpire(u) ? '' : 'nonmember' },
              h('td', { class: 'm-first m-tap', onclick: openProfile }, profileLink(u, nameParts(u).firstName || u.name)),
              h('td', { class: 'm-last m-tap', onclick: openProfile }, nameParts(u).lastName && h('span', { class: 'm-name' }, nameParts(u).lastName),
                !canUmpire(u) && h('span', { class: 'chip warn tag' }, STATUS_LABEL[memberStatus(u)])),
              dates.map(d => cell(u, d)))),
              !rows.length && h('tr', {}, h('td', { class: 'muted', colspan: 2 }, 'Nobody matches'), dates.map(() => h('td', {})))))),
        ),
      h('p', { class: 'muted small grid-hint' }, 'Tap a cell to change it: \u2713 available \u2192 \u2717 not available \u2192 blank (no answer). A dot marks cells you set. Tap a date to sort by who is free that day, or a name to open their profile.'),
    ];
  }
  draw();
  return wrap;
}

// ---------------------------------------------------------------------------
// Report + email
// ---------------------------------------------------------------------------


export async function viewReport(ctx, rid) {
  const { store } = ctx;
  const [round, games, umpires] = await Promise.all([store.getRound(rid), store.listGames(rid), store.listUmpires()]);
  if (!round) return h('p', { class: 'notice warn' }, 'Round not found.');
  const sections = groupSections(games.filter(g => !g.removed && isPicked(g)));
  const st = recount(games);
  const pids = new Set(st.byUmpire ? Object.keys(st.byUmpire) : []);
  const emails = umpires.filter(u => pids.has(u.pid)).map(u => u.email);
  const subject = `Umpire allocations: ${round.title}`;
  const link = location.origin + '/';
  const body = `Hi all,\n\nUmpire allocations for ${round.title} are attached/below.\n\nYou can also see your own appointments at ${link}\n\nThanks`;

  const heading = roundHeading(round);
  const save = h('button', { class: 'btn primary', type: 'button', onclick: () => {
    try { saveReportPdf({ heading, dates: round.dates || [], sections }); toast('PDF saved to your downloads', 'ok'); }
    catch (e) { console.error(e); toast('Could not make the PDF: ' + (e.message || e), 'err'); }
  } }, 'Download PDF');
  const copyEmails = h('button', { class: 'btn', type: 'button', onclick: async () => { const ok = (await copyText(emails.join(', '))); toast(ok ? `${emails.length} email addresses copied` : 'Could not copy', ok ? 'ok' : 'err'); } }, `Copy umpire emails (${emails.length})`);
  const draft = h('button', { class: 'btn', type: 'button', onclick: async () => {
    const url = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    if (url.length > 1900) { await copyText(emails.join(', ')); toast('Too many addresses for a draft, so the emails were copied. Paste them into BCC.', 'warn'); location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`; }
    else location.href = url;
  } }, 'Open email draft');

  return h('div', {},
    pageHead({ back: { href: '/allocate', label: 'Allocate' }, title: roundHeading(round), sub: fmtRange(round.dates), cls: 'noprint' }),
    tabs(rid, '/report', isFullAdmin(ctx.S)),
    h('div', { class: 'card noprint' },
      !round.published && h('p', { class: 'notice' }, 'This round is not published yet, so umpires cannot see it in the app. Publish it from the Assign tab.'),
      isFullAdmin(ctx.S) ? [h('p', {}, save, ' ', copyEmails, ' ', draft),
        h('p', { class: 'muted' }, 'Download the PDF, then attach it to the email draft.')] : h('p', {}, save)),
    h('div', { class: 'report' }, sections.map(s => h('section', { class: 'report-section' },
      h('h2', {}, `${s.label} – ${fmtRange(s.dates)}`),
      h('div', { class: 'table-wrap' }, h('table', { class: 'report-table' },
        h('thead', {}, h('tr', {}, ['', 'HOME TEAM', 'AWAY TEAM', 'GROUND', 'UMPIRES'].map(c => h('th', {}, c)))),
        h('tbody', {}, s.games.map(g => h('tr', {}, h('td', {}, gradeShort(g.grade)), h('td', {}, g.home.name.toUpperCase()), h('td', {}, g.away.name.toUpperCase()),
          h('td', {}, g.ground.toUpperCase()), h('td', { class: slotCount(g) && /—/.test(umpireText(g)) ? 'gap' : '' }, umpireText(g)))))))))));
}

// Bringing in the availability sheet an association already keeps for one group, so umpires do not answer twice.
// The same way as the membership list: an Excel or CSV file (or rows pasted from a sheet); each column matched to a
// field or a round (guessed, then whatever the admin chose last time); each different answer turned into Available,
// Not Available, Day 1 only, Day 2 only or left blank; then a preview of who is new, updated, unchanged or not a
// member before anything is written. The choices are kept for the association, so next season's sheet comes in the
// same way. `chooser`, when given, is shown above it (the group to import into).
export function availabilityImportCard({ store, season, comp, people, by, reload, ui, chooser = null, bare = false }) {
  const saved = () => (store.org && store.org.availImport) || { columns: {}, answers: {} };
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const box = h('textarea', { rows: 4, class: 'import-paste', placeholder: 'Name\tRound 1 - 20th & 27th Sep\tRound 2 - 11th & 18th Oct\nJ Smith\tDay 1, Day 2\tNot Available' });
  const mapOut = h('div', { class: 'import-map' });
  const out = h('div', { class: 'import-out' });
  const checkBtn = h('button', { class: 'btn', type: 'button', disabled: true }, 'Check it');
  const importBtn = h('button', { class: 'btn primary', type: 'button', disabled: true }, 'Import');
  const addNew = h('input', { type: 'checkbox', onchange: () => { if (plan) drawPlan(); } });
  let rows = null, head = [], choice = [], guesses = [], answers = {}, plan = null, showAll = false;
  const cal = () => calendarFor(season, comp());
  const stale = () => { plan = null; importBtn.disabled = true; setChildren(out); };
  const sample = i => rows.slice(1).map(r => String(r[i] == null ? '' : r[i]).trim()).filter(Boolean).slice(0, 2).join(' · ');
  const roundName = e => `${e.label ? e.label + ': ' : ''}${e.dates.map(fmtDay).join(' + ')}`;

  const drawMap = () => {
    const c = cal();
    const { rounds, single } = roundOptions(c, head);
    const fieldSel = i => h('select', { class: 'in-sm', 'aria-label': `Field for ${head[i] || 'column ' + (i + 1)}`, onchange: e => { choice[i] = e.target.value; stale(); drawMap(); } },
      h('optgroup', { label: 'Who' }, AVAIL_FIELDS.map(([k, label]) => h('option', { value: k, selected: choice[i] === k }, label))),
      h('optgroup', { label: `Answers for ${compLabel(comp())}` }, rounds.map(o => h('option', { value: o.id, selected: choice[i] === o.id }, roundName(o)))),
      single.length > 0 && h('optgroup', { label: 'One Date' }, single.map(o => h('option', { value: o.id, selected: choice[i] === o.id }, roundName(o)))),
      h('option', { value: '', selected: !choice[i] }, 'Not brought in'));
    const shown = head.map((hd, i) => i).filter(i => choice[i] || guesses[i]);
    const removed = head.map((hd, i) => i).filter(i => !choice[i] && head[i]);
    // The different answers in the round columns, each turned into what Third Umpire keeps.
    const roundCols = head.map((hd, i) => i).filter(i => choiceDates(choice[i], c));
    const distinct = [...new Map(roundCols.flatMap(i => rows.slice(1).map(r => String(r[i] == null ? '' : r[i]).trim()))
      .filter(Boolean).map(v => [answerKey(v), v])).values()];
    let answerCard = null;
    if (distinct.length && distinct.length <= 30) {
      const sv = saved().answers || {};
      for (const v of distinct) { const k = answerKey(v); if (!(k in answers)) answers[k] = k in sv ? sv[k] : (answerCode(v) ?? ''); }
      const unsure = distinct.filter(v => answerCode(v) === null);
      const chipFor = (v, code) => !code ? h('span', { class: 'chip muted-chip' }, 'Left Blank')
        : answerCode(v) === code ? h('span', { class: 'chip ok' }, 'Understood') : h('span', { class: 'chip new' }, 'Your Choice');
      const row = v => {
        const k = answerKey(v);
        const chip = h('span', { class: 'map-chip' }, chipFor(v, answers[k]));
        return h('li', { class: 'map-row' }, h('span', { class: 'map-from' }, v), h('span', { class: 'map-arrow', 'aria-hidden': 'true' }, '→'),
          h('span', { class: 'map-to' },
            h('select', { class: 'in-sm', 'aria-label': `What "${v}" means`, onchange: e => { answers[k] = e.target.value; setChildren(chip, chipFor(v, answers[k])); stale(); } },
              ANSWER_CHOICES.map(([c, label]) => h('option', { value: c, selected: answers[k] === c }, label))), chip));
      };
      answerCard = h('details', { class: 'value-map', 'data-field': 'answers', open: unsure.length > 0 },
        h('summary', {}, h('strong', {}, 'Answers in Your Sheet'), ' ',
          unsure.length ? h('span', { class: 'chip warn' }, `${unsure.length} not understood`) : h('span', { class: 'chip ok' }, 'All understood')),
        h('p', { class: 'muted small' }, 'What each answer means. Day 1 and Day 2 are the first and second day of a round. Your choices are kept for next time.'),
        h('div', { class: 'map-head muted small' }, h('span', {}, 'Answer in Your Sheet'), h('span'), h('span', {}, 'Means')),
        h('ul', { class: 'plain map-list' }, distinct.map(row)));
    }
    const has = f => choice.includes(f);
    setChildren(mapOut,
      h('h4', {}, 'Match Your Columns'),
      h('p', { class: 'muted small' }, `Each column of your sheet and what it holds: who the umpire is, or their answers for a ${compLabel(comp())} round. We guessed from the headings; change any that are wrong. Your choices are kept for next time.`),
      h('div', { class: 'map-head muted small' }, h('span', {}, 'Column in Your Sheet'), h('span'), h('span', {}, 'In Third Umpire')),
      h('ul', { class: 'plain map-list' }, shown.map(i => h('li', { class: 'map-row', 'data-col': i },
        h('span', { class: 'map-from' }, h('strong', {}, head[i] || `Column ${i + 1}`), h('span', { class: 'muted small map-sample' }, sample(i))),
        h('span', { class: 'map-arrow', 'aria-hidden': 'true' }, '→'),
        h('span', { class: 'map-to' }, fieldSel(i),
          h('button', { class: 'link map-remove', type: 'button', 'aria-label': `Do not bring in ${head[i] || 'column ' + (i + 1)}`,
            onclick: () => { choice[i] = ''; guesses[i] = ''; stale(); drawMap(); } }, 'Remove'))))),
      removed.length > 0 && h('p', { class: 'muted small map-removed' }, 'Not brought in: ',
        removed.map((i, n) => [n ? ', ' : '', h('button', { class: 'link', type: 'button', title: 'Choose what this column holds',
          onclick: () => { choice[i] = guesses[i] || 'name'; guesses[i] = guesses[i] || choice[i]; stale(); drawMap(); } }, head[i])])),
      !(has('name') || has('firstName') || has('lastName') || has('email')) && h('p', { class: 'notice warn' }, 'Choose which column has the name or the email address.'),
      !roundCols.length && h('p', { class: 'notice warn' }, `No column is matched to a ${compLabel(comp())} round yet. Choose the round for each column of answers.`),
      answerCard);
  };

  const load = r => {
    rows = r; showAll = false; answers = {}; stale();
    if (!rows || rows.length < 2) { setChildren(mapOut, h('p', { class: 'notice warn' }, 'The sheet needs a heading row and at least one umpire.')); checkBtn.disabled = true; return; }
    if (!cal().dates.length) { setChildren(mapOut, h('p', { class: 'notice warn' }, `${compLabel(comp())} has no dates in the season calendar yet.`)); checkBtn.disabled = true; return; }
    head = rows[0].map(x => String(x == null ? '' : x).trim());
    choice = guessAvailColumns(head, cal(), saved().columns || {});
    guesses = [...choice];
    checkBtn.disabled = false;
    drawMap();
  };

  // What the import will do: first answers, changed answers, nothing to change, and people not on the Members list.
  const STATUS = { new: ['chip st-new', 'New'], updated: ['chip st-upd', 'Updated'], existing: ['chip st-old', 'No Change'],
    stranger: ['chip warn', 'Not a Member'], blank: ['chip muted-chip', 'No Answers'] };
  const ORDER = { new: 0, updated: 1, stranger: 2, existing: 3, blank: 4 };
  const check = () => {
    plan = planAvailability({ rows, choice, answers, comp: comp(), season, members: people(), availability: by() });
    importBtn.disabled = !!plan.error || !plan.people.some(p => p.status === 'new' || p.status === 'updated' || p.status === 'stranger');
    if (plan.error) { setChildren(out, h('p', { class: 'notice warn' }, plan.error)); return; }
    drawPlan();
  };
  const drawPlan = () => {
    const list = [...plan.people].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
    const LIMIT = 10;
    const count = (n, label, cls) => h('span', { class: `import-count ${cls}` }, h('strong', {}, String(n)), ` ${label}`);
    const strangerNote = p => !addNew.checked ? 'Not on the Members list: skipped unless you add them below.'
      : p.email ? 'Not on the Members list: added as a non-member.' : 'Not on the Members list, and the sheet has no email address for them: skipped.';
    const nNoEmail = plan.notMembers.filter(p => !p.email).length;
    setChildren(out,
      h('p', { class: 'import-counts' }, count(plan.added.length, 'new', 'is-new'), count(plan.updated.length, 'updated', 'is-upd'),
        count(plan.unchanged.length, 'no change', 'is-old'), plan.notMembers.length > 0 && count(plan.notMembers.length, 'not a member', 'is-warn')),
      plan.repeated.length > 0 && h('p', { class: 'notice' }, `${plan.repeated.length} ${plan.repeated.length === 1 ? 'person is' : 'people are'} in the sheet more than once: the last row for each is used (${plan.repeated.slice(0, 3).join(', ')}${plan.repeated.length > 3 ? ', and more' : ''}).`),
      h('p', { class: 'muted small' }, `New: first answers for these dates. Updated: some answers change. ${compLabel(comp())} answers for dates not in the sheet, and other groups, are left alone.`),
      plan.notMembers.length > 0 && h('label', { class: 'inline import-add' }, addNew,
        ` Add the ${plan.notMembers.length} not on the Members list as non-members${nNoEmail ? ` (${nNoEmail} cannot be: no email address in the sheet)` : ''}`),
      h('ul', { class: 'plain import-preview' }, (showAll ? list : list.slice(0, LIMIT)).map(p => h('li', { class: 'row-between', 'data-status': p.status },
        h('span', {}, h('strong', {}, p.name || p.email), ' ',
          h('span', { class: 'muted small' }, [p.email, p.yes && `Available ${p.yes}`, p.no && `Not available ${p.no}`].filter(Boolean).join(' · ')),
          p.status === 'updated' && h('div', { class: 'small upd-what' }, `Changes ${p.changes} answer${p.changes === 1 ? '' : 's'}`),
          p.status === 'stranger' && h('div', { class: 'small upd-what' }, strangerNote(p)),
          p.member && !canUmpire(p.member) && h('div', { class: 'muted small' }, `Membership: ${MEMBERSHIP_LABEL[membershipOf(p.member)]}`),
          p.unknown > 0 && h('div', { class: 'muted small' }, `${p.unknown} answer${p.unknown === 1 ? '' : 's'} not understood: left blank`)),
        h('span', { class: STATUS[p.status][0] }, STATUS[p.status][1])))),
      list.length > LIMIT && h('p', {}, h('button', { class: 'show-all', type: 'button', onclick: () => { showAll = !showAll; drawPlan(); } },
        showAll ? 'Show fewer' : `… Show all ${list.length}`)));
  };

  file.onchange = async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    box.value = '';
    if (/\.xlsx$/i.test(f.name)) {
      try { load(await readXlsx(await f.arrayBuffer())); } catch (e) { console.error(e); setChildren(mapOut, h('p', { class: 'notice warn' }, `Could not read ${f.name}: ${e.message}. Save it as CSV, or copy the rows and paste them.`)); }
    } else load(parseTable(await f.text()));
  };
  let pasteT = 0;
  box.oninput = () => { clearTimeout(pasteT); pasteT = setTimeout(() => { file.value = ''; if (box.value.trim()) load(parseTable(box.value)); else { rows = null; setChildren(mapOut); stale(); checkBtn.disabled = true; } }, 250); };
  checkBtn.onclick = check;

  importBtn.onclick = busy(importBtn, async () => {
    const label = importBtn.textContent;
    check();
    if (!plan || plan.error) return;
    const n = plan.added.length + plan.updated.length + (addNew.checked ? plan.notMembers.filter(p => p.email).length : 0);
    if (!await ask(`Bring in ${compLabel(comp())} availability for ${n} ${n === 1 ? 'person' : 'people'}? Their answers for the dates in the sheet are replaced.`, { ok: 'Import' })) return;
    checkBtn.disabled = true;
    try {
      importBtn.textContent = `Importing… 0 of ${plan.people.length}`;
      await new Promise(r => requestAnimationFrame(() => setTimeout(r)));      // show it before the work starts
      const res = await applyImport(store, plan, { comp: comp(), season, addStrangers: addNew.checked, newPid,
        onProgress: (k, of) => { importBtn.textContent = `Importing… ${k} of ${of}`; } });
      // Keep the column and answer choices for this association's next sheet.
      const sv = saved();
      const columns = { ...(sv.columns || {}) };
      head.forEach((hd, i) => { if (hd) columns[answerKey(hd)] = choice[i] || ''; });
      const availImport = { columns, answers: { ...(sv.answers || {}), ...answers } };
      await store.saveOrg({ availImport }).catch(e => console.error('import settings', e));
      if (store.org) try { store.org.availImport = availImport; } catch (e) { /* a copy in some stores */ }
      toast(`${res.saved} imported${res.added ? `, ${res.added} added as non-members` : ''}${res.unchanged ? `, ${res.unchanged} already up to date` : ''}${res.skipped ? `, ${res.skipped} skipped` : ''}`, res.skipped ? 'warn' : 'ok');
      file.value = ''; box.value = ''; rows = null; plan = null; setChildren(out); setChildren(mapOut);
      await reload();
    } catch (e) { console.error(e); toast(e.message || String(e), 'err'); }
    finally { importBtn.textContent = label; checkBtn.disabled = !rows; }
  });

  if (bare) return h('div', { class: 'avail-import' }, chooser,
    h('div', { class: 'import-step' },
      h('p', { class: 'muted' }, `Bring in the availability sheet you already keep for ${compLabel(comp())}: one row per umpire, a column for each round. Only the dates in the sheet change; everything else is left alone.`),
      h('p', {}, h('label', {}, 'Choose a file (.xlsx or .csv) ', file)),
      mapOut,
      h('p', {}, checkBtn, ' ', importBtn), out));
  return h('details', { class: 'card import-card avail-import', open: ui.importOpen, ontoggle: e => { ui.importOpen = e.currentTarget.open; } },
    h('summary', {}, 'Bulk Upload Availability'),
    chooser,
    h('div', { class: 'import-step' },
      h('p', { class: 'muted' }, `Bring in the availability sheet you already keep for ${compLabel(comp())}: one row per umpire, a column for each round. Only the dates in the sheet change; everything else is left alone.`),
      h('p', {}, h('label', {}, 'Choose a file (.xlsx or .csv) ', file)),
      mapOut,
      h('p', {}, checkBtn, ' ', importBtn), out));
}

// ---------------------------------------------------------------------------
// Umpire list
// ---------------------------------------------------------------------------

export async function viewUmpires(ctx) {
  const { store } = ctx;
  let [members, season] = await Promise.all([store.listUmpires(), store.getSeason ? store.getSeason() : null]);
  // Active umpire or Inactive member comes from this season's availability, never set by hand.
  let availBy = {}, appointed = new Set();
  const loadAvail = async () => {
    const today = todayLocal();
    [availBy, appointed] = await Promise.all([
      season ? store.listAvailability(season.id || 'manual').then(l => Object.fromEntries(l.map(a => [a.email, a]))) : {},
      store.listAppointed ? store.listAppointed(seasonStartOf(today), today).then(l => new Set(l)).catch(() => new Set()) : new Set(),   // on a published game already played this season
    ]);
  };
  await loadAvail();
  const statusOf = u => memberStatus(u, availBy[u.email], appointed.has(u.pid));
  const wrap = h('div');
  const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(e.message || String(e), 'err'); } };
  const ui = homeMembers;                                // the filter and open cards stay while the page is open
  // The sort and filter choices are also kept on this device until they are cleared or the person signs out.
  const FKEY = `tu-member-filters:${(store.org && store.org.id) || ''}`;
  if (ui.loadedFor !== FKEY) {
    ui.loadedFor = FKEY;
    try { const f = JSON.parse(localStorage.getItem(FKEY) || 'null'); if (f) for (const k of ['umpiring', 'mship', 'mtype']) ui[k] = Array.isArray(f[k]) ? f[k] : []; if (f) ui.sort = f.sort || null; } catch { /* none kept */ }
  }
  const keepFilters = () => { try {
    if (ui.umpiring.length || ui.mship.length || ui.mtype.length || ui.sort) localStorage.setItem(FKEY, JSON.stringify({ umpiring: ui.umpiring, mship: ui.mship, mtype: ui.mtype, sort: ui.sort }));
    else localStorage.removeItem(FKEY);
  } catch { /* private mode */ } };
  const reload = async () => { members = await store.listUmpires(); types = membershipTypes(store.org); await loadAvail(); draw(); };

  // A member's own details (name, date of birth, address, mobile, accreditation) are theirs to keep up
  // to date; the officer only sets what the association decides: approval and membership type.
  const save = (u, patch, redraw = false) => guard(async () => {
    Object.assign(u, patch);
    await store.saveUmpire({ ...u, updatedAt: new Date().toISOString() });
    if (store.saveMembershipLink) store.saveMembershipLink(u.email, membershipLink(store.org, u)).catch(e => console.error('membership link', e));
    if (redraw) draw();
  })();
  const text = v => (v ? v : h('span', { class: 'muted' }, '—'));
  let types = membershipTypes(store.org);
  // The type is only read here; it is changed on the member's profile.
  const membershipTypeCell = u => {
    if (!u.membership) return h('span', { class: 'muted no-type' }, '—');
    const fee = feeFor(store.org, u.membership);
    return h('span', { class: 'member-type' }, u.membership, fee ? h('span', { class: 'muted fee' }, ` \u00b7 ${money(fee)}`) : null);
  };
  // An email draft to a group: their addresses in BCC, so no one sees anyone else's.
  const emailBtn = (label, list) => h('button', { class: 'btn', type: 'button', disabled: !list.length, onclick: async () => {
    const emails = list.map(u => u.email);
    const subject = `${store.org.name || 'Umpires'}: `;
    const url = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent(subject)}`;
    if (url.length > 1900) {
      await copyText(emails.join(', '));
      toast('Too many addresses for a draft, so they were copied. Paste them into BCC.', 'warn');
      location.href = `mailto:?subject=${encodeURIComponent(subject)}`;
    } else location.href = url;
  } }, `${label} (${list.length})`);

  // Bringing in the lists an association already keeps: its membership file, then one availability
  // file per group. Both can be repeated; nothing a member typed themselves is overwritten.
  // The membership list an association already keeps, in its own shape: an Excel or CSV file, or rows pasted
  // from a sheet. Each column is matched to a field (guessed from its heading, then whatever the admin chose
  // last time), and short lists of answers (membership type, accreditation) can be translated. The choices are
  // kept for the association, so next season's file comes in the same way.
  function membershipImport() {
    const saved = (store.org && store.org.memberImport) || { columns: {}, values: {} };
    const file = h('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const mapOut = h('div', { class: 'import-map' });
    const out = h('div', { class: 'import-out' });
    const checkBtn = h('button', { class: 'btn', type: 'button', disabled: true }, 'Check it');
    const importBtn = h('button', { class: 'btn primary', type: 'button', disabled: true }, 'Import');
    let rows = null, head = [], choice = {}, values = {}, plan = null, headless = false, showAll = false, guesses = {};
    const guessFor = i => guesses[i] || 'new';

    // A column is one of Third Umpire's fields, one of the association's own fields (q:<key>), a new field of its
    // own ('new': added on import, named after the heading), or removed (''): not brought in.
    const ownQs = () => joinSettings(store.org).custom;
    const qKey = hd => 'q' + headKey(hd).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
    const cols = () => { const c = {}; head.forEach((hd, i) => { const f = choice[i]; if (f && f !== 'new' && !f.startsWith('q:') && !(f in c)) c[f] = i; }); return c; };
    const customCols = () => head.map((hd, i) => choice[i] === 'new' ? { i, key: qKey(hd), label: hd, fresh: true }
      : (choice[i] || '').startsWith('q:') ? { i, key: choice[i].slice(2), label: (ownQs().find(q => q.key === choice[i].slice(2)) || {}).label || hd } : null)
      .filter(Boolean).filter((c, n, all) => all.findIndex(x => x.key === c.key) === n);
    const distinct = i => [...new Set(rows.slice(1).map(r => String(r[i] || '').trim()).filter(Boolean))];
    const drawMap = () => {
      const c = cols();
      const fieldSel = i => h('select', { class: 'in-sm', 'aria-label': `Field for ${head[i] || 'column ' + (i + 1)}`, onchange: e => { choice[i] = e.target.value; plan = null; importBtn.disabled = true; drawMap(); } },
        MEMBER_FIELDS.map(([k, label]) => h('option', { value: k, selected: choice[i] === k }, label)),
        ownQs().map(q => h('option', { value: 'q:' + q.key, selected: choice[i] === 'q:' + q.key }, q.label)),
        h('option', { value: 'new', selected: choice[i] === 'new' }, `New field: ${head[i] || 'column ' + (i + 1)}`));
      const unremove = i => { choice[i] = guessFor(i); plan = null; importBtn.disabled = true; drawMap(); };
      const removed = head.map((hd, i) => i).filter(i => !choice[i]);
      const sample = i => rows.slice(1).map(r => String(r[i] || '').trim()).filter(Boolean).slice(0, 2).join(' · ');
      // Short lists of answers, each turned into a value Third Umpire keeps. Every row says whether that value is
      // one the association already has, or a new one the import adds.
      const STD_PROVIDERS = ['Cricket Australia', 'Cricket NSW', 'NSW Cricket Umpires & Scorers Association'];
      const known = f => f === 'membership' ? types.map(t => t.name)
        : [...new Set([...STD_PROVIDERS, ...members.map(u => (u.accreditationProvider || '').trim()).filter(Boolean)])];
      const isKnown = (f, val) => known(f).some(x => headKey(x) === headKey(val));
      const TEXT = {
        membership: { title: 'Membership Types', to: 'Membership Type in Third Umpire', have: 'Your membership types in Settings',
          none: 'You have no membership types in Settings yet, so each one below is added as a new type.',
          old: 'Existing Type', fresh: 'New Type', summary: n => `${n} new membership type${n === 1 ? '' : 's'} will be added to Settings on import, with no fee yet: `, after: 'You can set their fees in Settings.' },
        accreditationProvider: { title: 'Accreditation Providers', to: 'Provider in Third Umpire', have: 'Providers already in use',
          old: 'Already in use', fresh: 'New provider', summary: n => `${n} new provider name${n === 1 ? '' : 's'} will be saved on these members: `, after: '' },
      };
      const valueCards = VALUE_FIELDS.filter(f => f in c).map(f => {
        const vals = distinct(c[f]);
        if (!vals.length || vals.length > 20) return null;
        values[f] = values[f] || {};
        const T = TEXT[f], listId = `known-${f}`;
        const summary = h('p', { class: 'map-summary' });
        const chipFor = val => !val ? h('span', { class: 'chip muted-chip' }, 'Left Blank')
          : isKnown(f, val) ? h('span', { class: 'chip ok' }, T.old) : h('span', { class: 'chip new' }, T.fresh);
        const drawSummary = () => {
          const fresh = [...new Set(Object.values(values[f]).filter(x => x && !isKnown(f, x)))];
          setChildren(summary, fresh.length ? [h('strong', {}, T.summary(fresh.length)), fresh.join(', '), '. ', T.after] : h('span', { class: 'muted' }, 'Nothing new will be added.'));
        };
        const row = v => {
          const k = headKey(v);
          if (!(k in values[f])) values[f][k] = (saved.values && saved.values[f] && k in saved.values[f]) ? saved.values[f][k]
            : f === 'membership' ? ((types.find(t => headKey(t.name) === k) || {}).name || v) : providerGuess(v);
          const chip = h('span', { class: 'map-chip' });
          const removeBtn = h('button', { class: 'link map-remove', type: 'button', 'aria-label': `Do not add ${v}`,
            onclick: () => { values[f][k] = ''; input.value = ''; showChip(); drawSummary(); plan = null; importBtn.disabled = true; } }, 'Remove');
          const showChip = () => { setChildren(chip, chipFor(values[f][k])); removeBtn.hidden = !values[f][k] || isKnown(f, values[f][k]); };
          const input = h('input', { class: 'in-sm', value: values[f][k], list: listId, 'aria-label': `${T.to} for ${v}`, placeholder: 'Leave blank',
            oninput: e => { const val = e.target.value.trim(); const hit = known(f).find(x => headKey(x) === headKey(val)); values[f][k] = hit || val; showChip(); drawSummary(); } });
          showChip();
          return h('li', { class: 'map-row' }, h('span', { class: 'map-from' }, v), h('span', { class: 'map-arrow', 'aria-hidden': 'true' }, '→'),
            h('span', { class: 'map-to' }, input, chip, removeBtn));
        };
        const rowsEl = vals.map(row);
        // Every answer is already one the association has: nothing to decide, so the card is not shown.
        if (vals.every(v => { const x = values[f][headKey(v)]; return x && isKnown(f, x); })) return null;
        drawSummary();
        const have = known(f);
        return h('div', { class: 'value-map', 'data-field': f },
          h('h4', {}, T.title),
          have.length ? h('p', { class: 'muted small' }, `${T.have}: `, have.map(x => h('span', { class: 'chip ok' }, x)))
            : h('p', { class: 'muted small' }, T.none),
          h('datalist', { id: listId }, have.map(x => h('option', { value: x }))),
          h('div', { class: 'map-head muted small' }, h('span', {}, 'Answer in Your Sheet'), h('span'), h('span', {}, T.to)),
          h('ul', { class: 'plain map-list' }, rowsEl),
          summary);
      });
      setChildren(mapOut,
        h('h4', {}, 'Match Your Columns'),
        h('p', { class: 'muted small' }, 'Each column of your sheet and what it holds. We guessed from the headings; change any that are wrong. Your choices are kept for next time.'),
        h('div', { class: 'map-head muted small' }, h('span', {}, 'Column in Your Sheet'), h('span'), h('span', {}, 'Field in Third Umpire')),
        h('ul', { class: 'plain map-list' }, head.map((hd, i) => choice[i] && h('li', { class: 'map-row', 'data-col': i },
          h('span', { class: 'map-from' }, h('strong', {}, hd || `Column ${i + 1}`), h('span', { class: 'muted small map-sample' }, sample(i))),
          h('span', { class: 'map-arrow', 'aria-hidden': 'true' }, '→'),
          h('span', { class: 'map-to' }, fieldSel(i),
            choice[i] === 'new' && h('span', { class: 'chip new' }, 'New Field'),
            choice[i] === 'new' && h('button', { class: 'link map-remove', type: 'button', 'aria-label': `Do not bring in ${hd || 'column ' + (i + 1)}`,
              onclick: () => { choice[i] = ''; plan = null; importBtn.disabled = true; drawMap(); } }, 'Remove'))))),
        customCols().some(c => c.fresh) && h('p', { class: 'muted small' }, 'New fields are added to your association (Settings → New umpires → Your own questions) and each member\'s answer is kept. Remove any you do not need.'),
        removed.length > 0 && h('p', { class: 'muted small map-removed' }, 'Not brought in: ',
          removed.map((i, n) => [n ? ', ' : '', h('button', { class: 'link', type: 'button', title: 'Bring this column in', onclick: () => unremove(i) }, head[i] || `Column ${i + 1}`)])),
        !('email' in c) && h('p', { class: 'notice warn' }, 'Choose which column has the email address.'),
        valueCards.filter(Boolean));
    };
    const load = r => {
      rows = r; plan = null; setChildren(out); importBtn.disabled = true;
      if (!rows || rows.length < 2) { setChildren(mapOut, h('p', { class: 'notice warn' }, 'The sheet needs a heading row and at least one member.')); checkBtn.disabled = true; return; }
      head = rows[0].map(x => String(x || '').trim());
      headless = head.some(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));       // no heading row: the old fixed order
      checkBtn.disabled = false;
      if (headless) { setChildren(mapOut, h('p', { class: 'muted small' }, 'No heading row, so each line is read as First name, Last name, email, mobile, accreditation no.')); return; }
      const guess = matchColumns(head, saved.columns || {});
      choice = {}; values = {};
      for (const [f, i] of Object.entries(guess)) choice[i] = f;
      // Columns with no field: one of the association's own fields by name, a saved choice, else a new field
      // (unless it was removed last time). Empty columns are left out.
      head.forEach((hd, i) => {
        if (choice[i]) return;
        const k = headKey(hd);
        const sv = (saved.columns || {})[k];
        if (sv !== undefined && sv !== 'new' && !(sv || '').startsWith('q:')) { choice[i] = ''; return; }
        const own = ownQs().find(q => headKey(q.label) === k);
        choice[i] = own ? 'q:' + own.key : (sv || '').startsWith('q:') && ownQs().some(q => 'q:' + q.key === sv) ? sv : (hd && distinct(i).length ? 'new' : '');
      });
      guesses = { ...choice };
      checkBtn.disabled = false;
      drawMap();
    };
    const check = () => {
      plan = planMembers({ rows, cols: headless ? undefined : cols(), values, members, types, custom: headless ? [] : customCols() });
      importBtn.disabled = !!plan.error;
      if (plan.error) { setChildren(out, h('p', { class: 'notice warn' }, plan.error)); return; }
      drawPlan();
    };
    // What the import will do: new people, people already on the list whose record changes (and how), and people
    // already on the list with nothing to change. New first, then updated, then existing.
    const STATUS = { new: ['chip st-new', 'New'], updated: ['chip st-upd', 'Updated'], existing: ['chip st-old', 'Existing'] };
    const drawPlan = () => {
      const order = { new: 0, updated: 1, existing: 2 };
      const list = [...plan.people].sort((a, b) => order[a.status] - order[b.status]);
      const LIMIT = 10;
      const shownPeople = showAll ? list : list.slice(0, LIMIT);
      const count = (n, label, cls) => h('span', { class: `import-count ${cls}` }, h('strong', {}, String(n)), ` ${label}`);
      setChildren(out,
        h('p', { class: 'import-counts' }, count(plan.added.length, 'new', 'is-new'), count(plan.updated.length, 'updated', 'is-upd'), count(plan.unchanged.length, 'existing, no change', 'is-old')),
        plan.updated.length > 0 && h('p', { class: 'muted small' }, 'Updated: the file fills in details these members have left blank, or changes their membership type. Details they already have stay as they keep them.'),
        plan.unknownTypes.length > 0 && h('p', { class: 'notice' }, `New membership types, added when you import: ${plan.unknownTypes.join(', ')}.`),
        plan.bad.length > 0 && h('p', { class: 'notice warn' }, `${plan.bad.length} row(s) skipped: they need an email address and a name. First: ${plan.bad[0]}`),
        h('ul', { class: 'plain import-preview' }, shownPeople.map(p => h('li', { class: 'row-between', 'data-status': p.status },
          h('span', {}, h('strong', {}, p.name || p.email), ' ', h('span', { class: 'muted small' }, [p.email, p.phone, p.membership, p.accreditationProvider].filter(Boolean).join(' · ')),
            p.status === 'updated' && h('div', { class: 'small upd-what' }, 'Adds: ', p.changes.join(', ')),
            p.kept && p.kept.length > 0 && h('div', { class: 'muted small' }, `Kept as they have it: ${p.kept.join(', ')}`)),
          h('span', { class: STATUS[p.status][0] }, STATUS[p.status][1])))),
        list.length > LIMIT && h('p', {}, h('button', { class: 'show-all', type: 'button', onclick: () => { showAll = !showAll; drawPlan(); } },
          showAll ? 'Show fewer' : `… Show all ${list.length}`)));
    };
    file.onchange = guard(async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      showAll = false;
      if (/\.xlsx$/i.test(f.name)) {
        try { load(await readXlsx(await f.arrayBuffer())); } catch (e) { console.error(e); setChildren(mapOut, h('p', { class: 'notice warn' }, `Could not read ${f.name}: ${e.message}. Save it as CSV, or copy the rows and paste them.`)); }
      } else load(parseTable(await f.text()));
    });
    checkBtn.onclick = check;
    importBtn.onclick = busy(importBtn, guard(async () => {
      const label = importBtn.textContent;
      importBtn.textContent = 'Importing…';
      checkBtn.disabled = true;
      await new Promise(r => requestAnimationFrame(() => setTimeout(r)));   // show it before the work starts
      check();
      if (!plan || plan.error) { importBtn.textContent = label; checkBtn.disabled = false; return; }
      importBtn.textContent = `Importing… 0 of ${plan.people.length}`;
      const res = await applyMembers(store, plan, { newPid, onProgress: (n, of) => { importBtn.textContent = `Importing… ${n} of ${of}`; } });
      for (const p of plan.people) if (store.saveMembershipLink && p.status !== 'existing') {
        const u = { ...(p.existing || {}), email: p.email, membership: p.membership || (p.existing && p.existing.membership) || '', active: true };
        store.saveMembershipLink(p.email, membershipLink(store.org, u)).catch(e => console.error('membership link', e));
      }
      // Keep the column and answer choices for this association's next file.
      const columns = { ...(saved.columns || {}) };
      if (!headless) head.forEach((hd, i) => { if (hd) columns[headKey(hd)] = choice[i] || ''; });
      const vals = { ...(saved.values || {}) };
      for (const f of Object.keys(values)) vals[f] = { ...(vals[f] || {}), ...values[f] };
      const memberImport = { columns, values: vals };
      const newTypes = [...new Set(plan.people.map(p => p.membership).filter(t => t && !types.some(x => headKey(x.name) === headKey(t))))];
      if (newTypes.length) {
        const org = store.org || {};
        await store.saveOrg({ membership: { ...(org.membership || {}), types: [...membershipTypes(org), ...newTypes.map(name => ({ name, fee: 0 }))] } });
      }
      // New fields from the sheet become the association's own fields (asked of new members too, optional).
      const fresh = headless ? [] : customCols().filter(c => c.fresh && !ownQs().some(q => q.key === c.key));
      if (fresh.length) {
        const j = (store.org && store.org.joining) || {};
        const all = [...ownQs(), ...fresh.map(c => ({ key: c.key, label: c.label, type: 'text', options: [], level: 'optional' }))];
        await store.saveOrg({ joining: { ...j, custom: all } });
        if (store.org) try { store.org.joining = { ...j, custom: all }; } catch (e) { /* a copy */ }
        if (!headless) head.forEach((hd, i) => { if (choice[i] === 'new') columns[headKey(hd)] = 'q:' + qKey(hd); });
      }
      await store.saveOrg({ memberImport }).catch(e => console.error('import settings', e));
      if (store.org) try { store.org.memberImport = memberImport; } catch (e) { /* a copy in some stores */ }
      toast(`${res.added} added, ${res.updated} updated, ${res.unchanged} already up to date`, 'ok');
      file.value = ''; rows = null; plan = null; setChildren(out); setChildren(mapOut); checkBtn.disabled = true;
      await reload();
    }));
    return h('div', { class: 'import-step' },
      h('p', {}, h('label', {}, 'Choose a file (.xlsx or .csv) ', file)), mapOut,
      h('p', {}, checkBtn, ' ', importBtn), out);
  }

  // Adding one person by hand, in a pop-up: name and email, then the details this association asks people who join
  // for (Settings → New umpires, its own questions included), all optional here. They become a member straight away.
  function addMemberModal() {
    const fields = joinFieldsFor(store.org);
    const inp = (attrs) => h('input', { autocomplete: 'off', ...attrs });
    const first = inp({ required: true, ...NAME_RULE }), last = inp({ required: true, ...NAME_RULE }), email = inp({ type: 'email', required: true });
    const extra = fields.map(f => ({ f, el: !f.custom ? (f.list ? providerInput('', { 'data-field': f.key }) : inp({ type: f.type, 'data-field': f.key, placeholder: f.type === 'date' ? '' : 'Optional' }))
      : f.type === 'text' ? inp({ 'data-field': f.key, placeholder: 'Optional' })
      : h('select', { 'data-field': f.key }, h('option', { value: '' }, '—'), (f.type === 'yesno' ? ['Yes', 'No'] : f.options).map(o => h('option', { value: o }, o))) }));
    const type = types.length ? h('select', {}, h('option', { value: '' }, '—'), types.map(t => h('option', { value: t.name }, t.name))) : null;
    const dlg = h('dialog', { class: 'modal add-member-modal', 'aria-label': 'Add a Member' });
    const close = () => { dlg.close(); dlg.remove(); };
    const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Add member');
    const form = h('form', { class: 'add-member', onsubmit: busy(btn, guard(async e => {
      e.preventDefault();
      const key = emailKey(email.value);
      const had = members.find(u => u.email === key) || null;
      if (had && ['member', 'suspended'].includes(membershipOf(had))) { toast(`${had.name || key} is already a member.`, 'warn'); return; }
      const given = { firstName: first.value.trim(), lastName: last.value.trim() };
      const answers = {};
      for (const { f, el } of extra) { const v = el.value.trim(); if (!v) continue; if (f.custom) answers[f.key] = v; else given[f.key] = v; }
      const p = { email: key, ...given, name: had ? had.name : fullName(given.firstName, given.lastName), membership: type ? type.value : '', existing: had,
        ...(Object.keys(answers).length ? { answers } : {}) };
      if (had) {
        p.status = 'updated';
        p.fills = Object.fromEntries(FILLABLE.filter(([k]) => given[k] && !String(had[k] || '').trim()).map(([k]) => [k, given[k]]));
        if (p.answers) p.fills.answers = { ...(had.answers || {}), ...p.answers };
      } else p.status = 'new';
      await applyMembers(store, { people: [p] }, { newPid });
      if (store.saveMembershipLink) store.saveMembershipLink(key, membershipLink(store.org, { ...(had || {}), email: key, membership: p.membership, active: true })).catch(err => console.error('membership link', err));
      toast(`${p.name} added as a member`, 'ok');
      close();
      await reload();
    })) },
      h('h2', {}, 'Add a Member'),
      h('div', { class: 'two-up' }, h('label', {}, 'First Name', first), h('label', {}, 'Last Name', last)),
      h('label', {}, 'Email', email),
      extra.map(({ f, el }) => h('label', {}, f.label, el)),
      type && h('label', {}, 'Membership Type', type),
      h('p', { class: 'muted small' }, 'They can sign in with this email to see their games, give their availability and fill in the rest of their details.'),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel'), btn));
    dlg.append(form);
    dlg.addEventListener('cancel', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    first.focus();
  }

  // The list: waiting for approval first, then everyone else, by last name. Approving and rejecting is done in the
  // Join requests card above it (or on the member's profile); so is suspending.
  // Three filters, all about the person's place here: umpiring (active / inactive this season), membership (where they
  // stand) and membership type. With the membership filter on "All", rejected people and non-members stay off the list.
  const MSHIPS = ['member', 'applied', 'suspended', 'rejected', 'nonmember'];
  // Each filter is a set of ticked choices (none ticked = all). Choices are ticked first and applied together.
  for (const k of ['umpiring', 'mship', 'mtype']) if (!Array.isArray(ui[k])) ui[k] = ui[k] ? [ui[k]] : [];
  const inFilter = (u, f = ui) => {
    const m = membershipOf(u);
    if (f.mship.length ? !f.mship.includes(m) : ['rejected', 'nonmember'].includes(m)) return false;
    if (f.umpiring.length && !f.umpiring.includes(statusOf(u))) return false;
    if (f.mtype.length && !f.mtype.includes(u.membership || '__none')) return false;
    return true;
  };
  const change = (list, kind) => guard(async () => {
    for (const u of list) {
      Object.assign(u, MEMBER_CHANGE[kind](u));
      await store.saveUmpire({ ...u, updatedAt: new Date().toISOString() });
      if (store.saveMembershipLink) store.saveMembershipLink(u.email, membershipLink(store.org, u)).catch(e => console.error('membership link', e));
    }
    draw();
    if (ctx.refreshPending) ctx.refreshPending();                // the count beside My Organisation
  })();
  const draw = () => {
    keepFilters();
    const n = fn => members.filter(fn).length;
    // Choices without counts; a membership nobody has is left out (unless it is ticked).
    const mshipOpts = MSHIPS.filter(k => ui.mship.includes(k) || n(u => membershipOf(u) === k) > 0).map(k => [k, MEMBERSHIP_LABEL[k]]);
    const typeNames = [...new Set([...types.map(t => t.name), ...members.map(u => u.membership).filter(Boolean)])];
    const typeOpts = [...typeNames.map(t => [t, t]), ...(typeNames.length ? [['__none', 'No Type']] : [])];
    const umpOpts = [['active', 'Active Umpires'], ['inactive', 'Inactive Umpires']];
    ui.mship = ui.mship.filter(v => mshipOpts.some(o => o[0] === v));
    ui.mtype = ui.mtype.filter(v => typeOpts.some(o => o[0] === v));
    const q = ui.q.trim().toLowerCase();
    // Default order: people waiting for approval first, then by last name. Clicking a column heading sorts by it
    // (A to Z, then Z to A on the next click); empty values stay at the end either way, and ties go by last then first name.
    const SORTS = {
      first: { label: 'First Name', val: u => nameParts(u).firstName },
      last: { label: 'Last Name', val: u => nameParts(u).lastName },
      umpiring: { label: 'Umpiring', val: u => membershipOf(u) !== 'member' ? '' : statusOf(u) === 'active' ? 'Active Umpire' : 'Inactive Umpire' },
      membership: { label: 'Membership', val: u => MEMBERSHIP_LABEL[membershipOf(u)] || '' },
      type: { label: 'Membership Type', val: u => ['member', 'suspended'].includes(membershipOf(u)) ? (u.membership || '') : '' },
    };
    const text = (a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });
    const sortBy = ui.sort && SORTS[ui.sort.key];
    const shown = members.filter(u => inFilter(u) && (!q || `${u.name} ${u.email}`.toLowerCase().includes(q)))
      .sort(sortBy
        ? (a, b) => {
            const x = sortBy.val(a), y = sortBy.val(b);
            if (!x !== !y) return x ? -1 : 1;                           // empty values last, whichever way it is sorted
            return (text(x, y) * (ui.sort.dir === 'desc' ? -1 : 1)) || compareMembers(a, b);
          }
        : (a, b) => Number(membershipOf(b) === 'applied') - Number(membershipOf(a) === 'applied') || compareMembers(a, b));
    const sortOn = (key, dir) => { ui.sort = { key, dir: dir || (ui.sort && ui.sort.key === key && ui.sort.dir === 'asc' ? 'desc' : 'asc') }; draw(); const b = wrap.querySelector(`[data-sort="${key}"]`); if (b) b.focus(); };
    const sortHead = key => {
      const on = ui.sort && ui.sort.key === key ? ui.sort.dir : '';
      return h('th', { 'aria-sort': on === 'asc' ? 'ascending' : on === 'desc' ? 'descending' : 'none' },
        h('button', { type: 'button', class: 'sort-btn' + (on ? ' on' : ''), 'data-sort': key, title: `Sort by ${SORTS[key].label.toLowerCase()}`, onclick: () => sortOn(key) },
          SORTS[key].label, h('span', { class: 'sort-arrow', 'aria-hidden': 'true' }, on === 'asc' ? '\u25b2' : on === 'desc' ? '\u25bc' : '\u21c5')));
    };
    // One Filter pop-up: Umpiring, Membership and Membership Type, each choice with its count (ticks in a group add
    // together; groups narrow each other). Phones have no heading row, so the pop-up also holds the sort there.
    const nOn = ui.umpiring.length + ui.mship.length + ui.mtype.length;
    const toggleIn = (list, k) => { const at = list.indexOf(k); if (at >= 0) list.splice(at, 1); else list.push(k); };
    const without = k => ({ ...ui, [k]: [] });
    const matchQ = u => !q || `${u.name} ${u.email}`.toLowerCase().includes(q);
    const cnt = (k, test) => members.filter(u => matchQ(u) && inFilter(u, without(k)) && test(u)).length;
    const cntM = test => members.filter(u => matchQ(u) && inFilter(u, { ...ui, mship: ['member', 'applied', 'suspended', 'rejected', 'nonmember'] }) && test(u)).length;
    const openFilter = () => filterPopup({
      title: window.matchMedia('(max-width: 640px)').matches ? 'Sort & filter' : 'Filter',   // only a phone's pop-up has the sort choices
      groups: () => [
        { title: 'Umpiring', items: umpOpts.map(([v, l]) => ({ label: l, n: cnt('umpiring', u => statusOf(u) === v), on: ui.umpiring.includes(v), toggle: () => toggleIn(ui.umpiring, v) })) },
        { title: 'Membership', items: mshipOpts.map(([v, l]) => ({ label: l, n: cntM(u => membershipOf(u) === v), on: ui.mship.includes(v), toggle: () => toggleIn(ui.mship, v) })) },
        { title: 'Membership Type', items: typeOpts.map(([v, l]) => ({ label: l, n: cnt('mtype', u => (u.membership || '__none') === v), on: ui.mtype.includes(v), toggle: () => toggleIn(ui.mtype, v) })) },
        { title: 'Sort By', single: true, cls: 'only-phone', items: Object.entries(SORTS).map(([k, st]) => { const on = ui.sort && ui.sort.key === k ? ui.sort.dir : '';
          return { label: st.label + (on === 'asc' ? ' A\u2192Z' : on === 'desc' ? ' Z\u2192A' : ''), on: !!on, toggle: () => { ui.sort = { key: k, dir: on === 'asc' ? 'desc' : 'asc' }; } }; }) }],
      onChange: draw, onClear: () => { ui.umpiring = []; ui.mship = []; ui.mtype = []; } });

    // Umpiring: from this season's availability (Available to at least one date = Active umpire).
    const umpiringCell = u => {
      if (membershipOf(u) !== 'member') return h('span', { class: 'muted' }, '\u2014');
      const on = statusOf(u) === 'active';
      return h('span', { class: 'chip ' + (on ? 'ok' : 'muted-chip'), title: on ? 'Available to a date, or appointed to a played game, this season' : 'No date marked Available and no played game this season' }, on ? 'Active Umpire' : 'Inactive Umpire');
    };
    // Membership: where they stand.
    const membershipCell = u => {
      const m = membershipOf(u);
      return h('span', { class: 'chip ' + MEMBERSHIP_CHIP[m] }, MEMBERSHIP_LABEL[m]);
    };
    const search = h('input', { type: 'search', class: 'member-search', placeholder: 'Search name or email', value: ui.q, 'aria-label': 'Search members' });
    search.oninput = () => { ui.q = search.value; draw(); const s2 = wrap.querySelector('.member-search'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } };
    const COLS = ['first', 'last', 'umpiring', 'membership', 'type'];
    // People who have asked to join, with the details they gave (the list below keeps those off the page).
    const requests = members.filter(u => membershipOf(u) === 'applied').sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || compareMembers(a, b));
    const needApproval = joinSettings(store.org).membershipRequired;
    const asked = joinFieldsFor(store.org);
    const detail = (u, f) => (f.custom ? (u.answers || {})[f.key] : f.key === 'dob' && u.dob ? new Date(`${u.dob}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : u[f.key]);
    const asked_ = u => new Date(u.createdAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
    // Review: one pop-up for all the requests. The chosen one shows what they filled in (blank fields are left out),
    // with Approve and Reject; the others are a tap away.
    const openRequests = startPid => {
      let at = startPid || (requests[0] && requests[0].pid);
      const box = h('div', { class: 'req-pop' });
      const act = async (u, kind) => {
        await change([u], kind);
        requests.splice(requests.indexOf(u), 1);
        if (!requests.length) { pop.close(); return; }
        at = requests[0].pid; fill();
      };
      const fill = () => setChildren(box, requests.map(u => u.pid === at
        ? h('div', { class: 'req-one open', 'data-pid': u.pid },
            h('div', { class: 'req-name' }, profileLink(u), u.createdAt && h('span', { class: 'muted small' }, `asked ${asked_(u)}`)),
            h('div', { class: 'muted small' }, u.email),
            (() => { const filled = asked.filter(f => detail(u, f)); return filled.length
              ? h('dl', { class: 'request-details' }, filled.map(f => [h('dt', {}, f.label), h('dd', {}, detail(u, f))]))
              : h('p', { class: 'muted small' }, 'No other details given.'); })(),
            h('div', { class: 'req-acts' },
              h('button', { type: 'button', class: 'btn danger', onclick: () => act(u, 'reject') }, 'Reject'),
              h('button', { type: 'button', class: 'btn primary', onclick: () => act(u, 'approve') }, 'Approve')))
        : h('button', { type: 'button', class: 'req-one', 'data-pid': u.pid, onclick: () => { at = u.pid; fill(); } },
            h('span', {}, h('strong', {}, u.name), h('span', { class: 'muted small' }, ` ${u.email}${u.createdAt ? ' \u00b7 ' + asked_(u) : ''}`)), h('span', { class: 'muted', 'aria-hidden': 'true' }, '\u203a'))));
      fill();
      const pop = popup('req-popup', 'Join requests', box);
    };
    const requestsCard = () => h('section', { class: 'card join-requests' },
      h('h2', {}, 'Join Requests ', h('span', { class: 'chip warn' }, String(requests.length))),
      h('ul', { class: 'plain request-list' }, requests.map(u => h('li', { class: 'request', 'data-pid': u.pid },
        h('div', { class: 'request-main' }, h('strong', {}, u.name), h('div', { class: 'muted small' }, u.email, u.createdAt && ` \u00b7 asked ${asked_(u)}`)),
        h('div', { class: 'request-actions' },
          h('button', { type: 'button', class: 'btn small', onclick: () => openRequests(u.pid) }, 'Review'),
          h('button', { type: 'button', class: 'btn small primary', onclick: () => change([u], 'approve') }, 'Approve'))))));
    // On a phone the requests fold into one bar that opens the same pop-up.
    const requestsBar = () => h('button', { type: 'button', class: 'join-bar', onclick: () => openRequests() },
      h('strong', {}, `${requests.length} Join Request${requests.length === 1 ? '' : 's'}`),
      h('span', { class: 'join-bar-names' }, requests.map(u => nameParts(u).firstName || u.name).join(', ')), h('span', { 'aria-hidden': 'true' }, '\u203a'));
    const mailIcon = () => { const t = document.createElement('template'); t.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>'; return t.content.firstChild; };
    const emailB = isFullAdmin(ctx.S) && emailBtn('Email these', shown);       // emailing members: Full Admins only
    if (emailB) emailB.classList.add('tools-wide');
    setChildren(wrap,
      pageHead({ title: 'Members', actions: h('button', { class: 'btn primary add-member-btn', type: 'button', onclick: addMemberModal }, '+ Add a member') }),
      requests.length > 0 && requestsCard(),
      requests.length > 0 && requestsBar(),
      h('div', { class: 'page-tools' }, search, filterButton(nOn, openFilter, h('span', {}, h('span', { class: 'sf-sort' }, 'Sort & '), 'Filter')), h('span', { class: 'tools-gap' }), emailB,
        emailB && h('button', { type: 'button', class: 'btn tools-more', 'aria-label': `Email these ${shown.length}`, onclick: () => emailB.click() }, mailIcon())),
      h('section', { class: 'card member-card' },
        shown.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'board members' },        // stacks into cards on a phone
          h('thead', {}, h('tr', {}, COLS.map(sortHead), h('th', { class: 'm-go', 'aria-hidden': 'true' }))),
          // The whole row opens the profile: one link (on the first name, read out as the full name), the row lights up
          // as one on hover, and a chevron at the end says it goes somewhere.
          h('tbody', {}, shown.map(u => { const st = statusOf(u); return h('tr', { class: 'm-row ' + (st === 'applied' ? 'needs' : ['suspended', 'rejected', 'nonmember'].includes(st) ? 'inactive' : ''), 'data-pid': u.pid,
              onclick: e => { if (!e.target.closest('a, button, select, input')) { const a = e.currentTarget.querySelector('a.member-link'); if (a) a.click(); } } },
            h('td', { class: 'm-first' }, h('a', { class: 'member-link', href: `/member/${encodeURIComponent(u.pid)}`, 'aria-label': `${u.name}, open profile` }, nameParts(u).firstName || u.name)),
            h('td', { class: 'm-last' }, nameParts(u).lastName ? h('span', { class: 'm-name' }, nameParts(u).lastName) : ''),
            h('td', {}, umpiringCell(u)),
            h('td', { class: 'm-mship' }, membershipCell(u),                                    // on a phone the type sits beside it, as a second pill
              ['member', 'suspended'].includes(membershipOf(u)) && u.membership && h('span', { class: 'm-type-inline', 'aria-hidden': 'true' }, u.membership)),
            h('td', {}, ['member', 'suspended'].includes(membershipOf(u)) ? membershipTypeCell(u) : ''),
            h('td', { class: 'm-go', 'aria-hidden': 'true' }, '\u203a')); }))))
          : h('p', { class: 'muted' }, members.length ? 'No one matches.' : 'No members yet. Add them one by one, bulk upload your membership list below, or send people the link from Settings so they can apply.')),
      h('details', { class: 'card import-card', open: ui.importOpen || !members.length, ontoggle: e => { ui.importOpen = e.currentTarget.open; } },
        h('summary', {}, 'Bulk Upload Your Membership List'),
        h('p', { class: 'muted' }, 'Add many members at once. Each person in the file becomes a member and can sign in with their email; anyone already on your list is updated, not added twice.'),
        membershipImport()));
  };
  draw();
  return wrap;
}
