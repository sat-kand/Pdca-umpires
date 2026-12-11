// An umpire's statistics: games they umpired (published appointments whose last day is over, or whose match report has opened
// because the game has started), across every association they are a member of. Three tabs (Season, Matches, Career) and a filter by season, association and grade.
// Only what Square Ump recorded counts: games before an association started using it are not known.

import { h, setChildren, todayLocal, pageHead, popup } from './ui.js';
import { gradeShort, publishedAllocFor, gameCount } from './logic.js';
import { loadReportStates, reportBadge } from './views-reports.js';
import { reportOpen, nowIn, orgZone } from './reports.js';

const gameEnd = g => (g.days || []).reduce((m, d) => (d.date > m ? d.date : m), '');
// Cricket seasons run over summer: September 2026 to March 2027 is Summer 2026/27.
export function seasonOf(date) {
  const y = +date.slice(0, 4), m = +date.slice(5, 7);
  const a = m >= 7 ? y : y - 1;
  return `Summer ${a}/${String((a + 1) % 100).padStart(2, '0')}`;
}

// Every game this person umpired, as { orgId, orgName, season, grade, round, home, away, dates, twoDay, report }.
// report: true (sent), false (not sent) or null (that association does not ask for reports).
export async function loadMyGames(store, email, today) {
  const orgs = store.listMyOrgs ? await store.listMyOrgs(email) : [store.org];
  const out = [], pulls = [];
  await Promise.all((orgs.length ? orgs : [store.org]).filter(Boolean).map(async org => {
    const view = store.memberView ? store.memberView(org.id) : store;
    try {
      const u = await view.getUmpire(email);
      if (!u) return;                                              // an officer there, not a member
      const season = await view.getSeason();
      // Rounds, reports and availability are fetched together, and every round's games at once, not one round after another.
      const [allRounds, reports, avail] = await Promise.all([view.listRounds(), loadReportStates(view, org, email, u.pid).catch(() => null),
        season ? view.getAvailability(season.id, email) : null]);
      const rounds = allRounds.filter(r => r.published);
      const here = nowIn(orgZone(org));                              // that association's own clock: a game is in Matches from the moment its report opens
      const byRound = rounds.length ? await view.gamesByRound() : new Map();
      const byId = new Map();
      rounds.forEach(r => {
        for (const g of byRound.get(r.id) || []) {
          byId.set(g.id, g);
          if (g.removed || (gameEnd(g) >= today && !reportOpen(g, here.date, here.time))) continue;            // a two-day game counts once day 2 has started
          const mine = (g.days || []).filter(d => publishedAllocFor(r, g, d.date).some(x => x && x.p === u.pid));
          if (!mine.length) continue;
          const dates = mine.map(d => d.date).sort();
          out.push({ orgId: org.id, orgName: org.name || org.id, season: seasonOf(dates[0]), grade: (g.grade || '').trim() || gradeShort(g.grade) || 'Other',
            round: g.roundName || '', home: g.home && g.home.name, away: g.away && g.away.name, dates, twoDay: (g.days || []).length > 1,
            report: reports ? reports.sent.has(g.id) : null,
            reports, roundId: r.id, game: g });     // the report badge (Submit, Edit or View) is drawn from these
        }
      });
      // Pull-outs this season: games they were given and then said they couldn't do.
      for (const p of (avail && avail.declined) || []) if (p.date && p.date < today) pulls.push({ orgId: org.id, season: seasonOf(p.date), gameId: p.gameId, dates: [p.date], grade: byId.get(p.gameId) ? (byId.get(p.gameId).grade || '').trim() : '' });
    } catch (e) { console.warn('statistics', org.id, e); }
  }));
  out.sort((a, b) => b.dates[0].localeCompare(a.dates[0]));
  return { games: out, pulls, orgs: [...new Map(out.map(g => [g.orgId, g.orgName])).entries()] };
}

const fmtDate = d => new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
const count = (list, key) => [...list.reduce((m, x) => m.set(key(x), (m.get(key(x)) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));

const lastView = new Map();       // email -> the tab and filters they left it on, so Back from a report returns to the Matches tab
const lastLoad = new Map();       // email -> the last result, drawn at once while a fresh one loads

// Fetch the statistics numbers ahead (after the home screen is up), so opening the tab draws at once.
export async function warmStats(store, email) {
  if (lastLoad.has(email)) return;
  lastLoad.set(email, await loadMyGames(store, email, todayLocal()));
}

export async function viewStats(ctx) {
  const { store, S } = ctx;
  const today = todayLocal();
  const email = S.user.email;
  const cached = lastLoad.get(email);
  let { games, pulls, orgs } = cached || await loadMyGames(store, email, today);
  if (!cached) lastLoad.set(email, { games, pulls, orgs });
  let seasons = [...new Set([seasonOf(today), ...games.map(g => g.season)])].sort().reverse();
  // season: the one the Season and Matches tabs show. careerSeason: '' means every season.
  const st = { tab: 'season', season: seasons[0], careerSeason: '', org: '', ...lastView.get(email) };
  if (!seasons.includes(st.season)) st.season = seasons[0];
  const remember = () => lastView.set(email, { ...st });
  const root = h('div', { class: 'stats-page' });

  const pick = (list, season) => list.filter(g => (!season || g.season === season) && (!st.org || g.orgId === st.org));
  const row = (label, value) => h('li', { class: 'stat-row' }, h('span', {}, label), h('strong', {}, value));
  const bars = (title, pairs) => {
    const top = Math.max(1, ...pairs.map(p => p[1]));
    return pairs.length ? h('section', { class: 'card stat-bars' }, h('h2', {}, title),
      pairs.map(([k, n]) => h('div', { class: 'stat-bar' }, h('span', { class: 'stat-bar-k' }, k),
        h('span', { class: 'stat-bar-track' }, h('span', { class: 'stat-bar-fill', style: `width:${Math.round((n / top) * 100)}%` })), h('span', { class: 'stat-bar-n' }, n)))) : null;
  };
  const reportsLine = list => { const asked = list.filter(g => g.report !== null); return asked.length ? `${asked.filter(g => g.report).length} of ${asked.length}` : '\u2014'; };
  // Fulfilment rate: the share of the games they were given that they kept (played, not pulled out of).
  const fulfilment = (played, pulled) => (played + pulled ? `${Math.round((played / (played + pulled)) * 100)}%` : '\u2014');
  const empty = text => h('section', { class: 'card' }, h('p', { class: 'muted' }, text));

  const filterCount = () => (st.org ? 1 : 0) + (st.tab === 'career' && st.careerSeason ? 1 : 0);
  const openFilter = () => {
    const career = st.tab === 'career', key = career ? 'careerSeason' : 'season';
    const draft = { ...st };
    const chips = (label, opts, k) => {
      const wrap = h('div', { class: 'filter-chips' });
      const paint = () => setChildren(wrap, opts.map(([v, text]) => h('button', { type: 'button', class: 'filter-chip' + (draft[k] === v ? ' on' : ''), 'aria-pressed': String(draft[k] === v),
        onclick: () => { draft[k] = v; paint(); } }, text)));
      paint();
      return h('div', { class: 'filter-group' }, h('h3', {}, label), wrap);
    };
    const p = popup('stats-filter', 'Filter statistics',
      chips('Season', [...(career ? [['', 'All']] : []), ...seasons.map(s => [s, s.replace('Summer ', '')])], key),
      orgs.length > 1 && chips('Association', [['', 'All'], ...orgs.map(([id, name]) => [id, name])], 'org'),
      h('div', { class: 'filter-foot' },
        h('button', { type: 'button', class: 'btn', onclick: () => { Object.assign(st, { org: '', careerSeason: '', season: seasons[0] }); p.close(); draw(); } }, 'Clear'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => { Object.assign(st, draft); p.close(); draw(); } }, 'Show results')));
  };

  const draw = () => {
    remember();
    const career = st.tab === 'career';
    const season = career ? st.careerSeason : st.season;
    const list = pick(games, season);
    const myPulls = pick(pulls, season);
    const tab = (key, label) => h('button', { type: 'button', role: 'tab', class: 'stats-tab' + (st.tab === key ? ' on' : ''), 'aria-selected': String(st.tab === key), onclick: () => { st.tab = key; draw(); } }, label);
    const orgName = st.org ? (orgs.find(o => o[0] === st.org) || [])[1] : (orgs.length > 1 ? 'All Associations' : '');
    const nSeasons = new Set(list.map(g => g.season)).size;
    const sub = [career && !season ? `${nSeasons} Season${nSeasons === 1 ? '' : 's'}` : null, orgName].filter(Boolean).join(' \u00b7 ');
    const n = filterCount();
    const bar = h('div', { class: 'stats-bar' },
      h('div', {}, h('strong', {}, career ? (season || 'Career') : st.season), sub ? h('span', { class: 'muted small' }, sub) : null),
      h('button', { type: 'button', class: 'btn small stats-filter-btn', onclick: openFilter }, n ? `Filter \u00b7 ${n}` : 'Filter'));

    let body;
    if (!games.length) body = empty('No games umpired yet. Games you are appointed to show here once they are played.');
    else if (st.tab === 'matches') {
      // Each game, with where its match report stands and a way to submit, edit or read it.
      body = list.length ? h('ul', { class: 'card plain stats-matches' }, list.map(g => {
        const badge = g.reports ? reportBadge(g.reports, g.roundId, g.game) : null;
        return h('li', {},
          h('strong', {}, [g.grade, g.round].filter(Boolean).join(' \u00b7 ') + (g.twoDay ? ' \u00b7 Two-Day' : '')),
          h('div', {}, `${g.home || ''} v ${g.away || ''}`),
          h('div', { class: 'muted small' }, g.dates.map(fmtDate).join(' & ') + (orgs.length > 1 ? ` \u00b7 ${g.orgName}` : '')),
          badge);
      })) : empty('No games match this filter.');
    } else if (!career) {
      body = [h('ul', { class: 'card plain stat-list' },
        row('Games Umpired', list.length), row('Grades Umpired', new Set(list.map(g => g.grade)).size),
        row('Fulfilment Rate', fulfilment(list.length, gameCount(myPulls))),
        row('Match Reports Sent', reportsLine(list)), row('Pull-Outs', gameCount(myPulls))),
        bars('Games by Grade', count(list, g => g.grade))];
    } else {
      const first = list.length ? list[list.length - 1].dates[0] : null;
      body = [h('ul', { class: 'card plain stat-list' },
        row('Games Umpired', list.length),
        orgs.length > 1 && !st.org && row('Associations', new Set(list.map(g => g.orgId)).size),
        row('First Game', first ? new Date(first + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '\u2014')),
        bars('Games by Grade', count(list, g => g.grade)),
        !season && bars('Games by Season', count(list, g => g.season).sort((a, b) => b[0].localeCompare(a[0]))),
        h('p', { class: 'muted small' }, 'Counts games from when your association started using Square Ump.')];
    }
    setChildren(root, pageHead({ title: 'Statistics' }),
      h('div', { class: 'stats-tabs', role: 'tablist' }, tab('season', 'Season'), tab('matches', 'Matches'), tab('career', 'Career')),
      games.length ? bar : null, body);
  };
  draw();
  if (cached) loadMyGames(store, email, today).then(fresh => {       // the page was drawn from the last visit: bring it up to date
    lastLoad.set(email, fresh); ({ games, pulls, orgs } = fresh);
    seasons = [...new Set([seasonOf(today), ...games.map(g => g.season)])].sort().reverse();
    if (!seasons.includes(st.season)) st.season = seasons[0];
    if (root.isConnected) draw();
  }).catch(() => {});
  return root;
}
