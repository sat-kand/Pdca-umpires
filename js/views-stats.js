// An umpire's statistics: games they umpired (published appointments whose last day is over), across every
// association they are a member of. Three tabs (Season, Matches, Career) and a filter by season, association and grade.
// Only what Third Umpire recorded counts: games before an association started using it are not known.

import { h, setChildren, todayLocal, pageHead, popup } from './ui.js';
import { gradeShort, publishedAllocFor, gameCount } from './logic.js';
import { loadReportStates } from './views-reports.js';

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
      const rounds = (await view.listRounds()).filter(r => r.published);
      const reports = await loadReportStates(view, org, email, u.pid).catch(() => null);
      const byId = new Map();
      for (const r of rounds) {
        for (const g of await view.listGames(r.id)) {
          byId.set(g.id, g);
          if (g.removed || gameEnd(g) >= today) continue;            // a two-day game counts once day 2 is over
          const mine = (g.days || []).filter(d => publishedAllocFor(r, g, d.date).some(x => x && x.p === u.pid));
          if (!mine.length) continue;
          const dates = mine.map(d => d.date).sort();
          out.push({ orgId: org.id, orgName: org.name || org.id, season: seasonOf(dates[0]), grade: (g.grade || '').trim() || gradeShort(g.grade) || 'Other',
            round: g.roundName || '', home: g.home && g.home.name, away: g.away && g.away.name, dates, twoDay: (g.days || []).length > 1,
            report: reports ? reports.sent.has(g.id) : null });
        }
      }
      // Pull-outs this season: games they were given and then said they couldn't do.
      const season = await view.getSeason();
      const avail = season ? await view.getAvailability(season.id, email) : null;
      for (const p of (avail && avail.declined) || []) if (p.date && p.date < today) pulls.push({ orgId: org.id, season: seasonOf(p.date), gameId: p.gameId, dates: [p.date], grade: byId.get(p.gameId) ? (byId.get(p.gameId).grade || '').trim() : '' });
    } catch (e) { console.warn('statistics', org.id, e); }
  }));
  out.sort((a, b) => b.dates[0].localeCompare(a.dates[0]));
  return { games: out, pulls, orgs: [...new Map(out.map(g => [g.orgId, g.orgName])).entries()] };
}

const fmtDate = d => new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
const count = (list, key) => [...list.reduce((m, x) => m.set(key(x), (m.get(key(x)) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));

export async function viewStats(ctx) {
  const { store, S } = ctx;
  const today = todayLocal();
  const { games, pulls, orgs } = await loadMyGames(store, S.user.email, today);
  const seasons = [...new Set([seasonOf(today), ...games.map(g => g.season)])].sort().reverse();
  const st = { tab: 'season', season: seasons[0], org: '', grade: '' };
  const root = h('div', { class: 'stats-page' });

  const pick = (list, season) => list.filter(g => (!season || g.season === season) && (!st.org || g.orgId === st.org) && (!st.grade || g.grade === st.grade));
  const row = (label, value) => h('li', { class: 'stat-row' }, h('span', {}, label), h('strong', {}, value));
  const bars = (title, pairs) => {
    const top = Math.max(1, ...pairs.map(p => p[1]));
    return pairs.length ? h('section', { class: 'card stat-bars' }, h('h2', {}, title),
      pairs.map(([k, n]) => h('div', { class: 'stat-bar' }, h('span', { class: 'stat-bar-k' }, k),
        h('span', { class: 'stat-bar-track' }, h('span', { class: 'stat-bar-fill', style: `width:${Math.round((n / top) * 100)}%` })), h('span', { class: 'stat-bar-n' }, n)))) : null;
  };
  const reportsLine = list => { const asked = list.filter(g => g.report !== null); return asked.length ? `${asked.filter(g => g.report).length} of ${asked.length}` : '—'; };
  const empty = text => h('section', { class: 'card' }, h('p', { class: 'muted' }, text));

  const filterCount = () => (st.org ? 1 : 0) + (st.grade ? 1 : 0);
  const openFilter = () => {
    const draft = { ...st };
    const chips = (label, opts, key) => {
      const wrap = h('div', { class: 'filter-chips' });
      const paint = () => setChildren(wrap, opts.map(([v, text]) => h('button', { type: 'button', class: 'filter-chip' + (draft[key] === v ? ' on' : ''), 'aria-pressed': String(draft[key] === v),
        onclick: () => { draft[key] = v; paint(); } }, text)));
      paint();
      return h('div', { class: 'filter-group' }, h('h3', {}, label), wrap);
    };
    const grades = count(games, g => g.grade).map(([k]) => k).sort();
    const p = popup('stats-filter', 'Filter statistics',
      st.tab !== 'career' && chips('Season', seasons.map(s => [s, s.replace('Summer ', '')]), 'season'),
      orgs.length > 1 && chips('Association', [['', 'All'], ...orgs.map(([id, name]) => [id, name])], 'org'),
      chips('Grade', [['', 'All'], ...grades.map(g => [g, g])], 'grade'),
      h('div', { class: 'filter-foot' },
        h('button', { type: 'button', class: 'btn', onclick: () => { Object.assign(st, { org: '', grade: '', season: seasons[0] }); p.close(); draw(); } }, 'Clear'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => { Object.assign(st, draft); p.close(); draw(); } }, 'Show results')));
  };

  const draw = () => {
    const career = st.tab === 'career';
    const list = pick(games, career ? '' : st.season);
    const myPulls = pick(pulls, career ? '' : st.season);
    const nGames = list.length;
    const tab = (key, label) => h('button', { type: 'button', role: 'tab', class: 'stats-tab' + (st.tab === key ? ' on' : ''), 'aria-selected': String(st.tab === key), onclick: () => { st.tab = key; draw(); } }, label);
    const sub = [career ? `${new Set(list.map(g => g.season)).size || 0} Season${new Set(list.map(g => g.season)).size === 1 ? '' : 's'}` : null,
      `${nGames} Game${nGames === 1 ? '' : 's'}`, st.org ? (orgs.find(o => o[0] === st.org) || [])[1] : null, st.grade || null].filter(Boolean).join(' · ');
    const n = filterCount();
    const bar = h('div', { class: 'stats-bar' },
      h('div', {}, h('strong', {}, career ? 'Career' : st.season), h('span', { class: 'muted small' }, sub)),
      h('button', { type: 'button', class: 'btn small stats-filter-btn', onclick: openFilter }, n ? `Filter · ${n}` : 'Filter'));

    let body;
    if (!games.length) body = empty('No games umpired yet. Games you are appointed to show here once they are played.');
    else if (st.tab === 'matches') {
      body = list.length ? h('ul', { class: 'card plain stats-matches' }, list.map(g => h('li', {},
        h('div', { class: 'row-between' }, h('strong', {}, [g.grade, g.round].filter(Boolean).join(' · ') + (g.twoDay ? ' · Two-Day' : '')),
          g.report === null ? null : h('span', { class: 'chip ' + (g.report ? 'ok' : 'warn') }, g.report ? 'Report Sent' : 'No Report')),
        h('div', {}, `${g.home || ''} v ${g.away || ''}`),
        h('div', { class: 'muted small' }, g.dates.map(fmtDate).join(' & ') + (orgs.length > 1 ? ` · ${g.orgName}` : ''))))) : empty('No games match this filter.');
    } else if (!career) {
      body = [h('ul', { class: 'card plain stat-list' },
        row('Games Umpired', nGames), row('Two-Day Games', list.filter(g => g.twoDay).length),
        row('Grades Umpired', new Set(list.map(g => g.grade)).size), row('Match Reports Sent', reportsLine(list)),
        row('Pull-Outs', gameCount(myPulls))),
        bars('Games by Grade', count(list, g => g.grade))];
    } else {
      const top = count(list, g => g.grade)[0];
      const first = list.length ? list[list.length - 1].dates[0] : null;
      body = [h('ul', { class: 'card plain stat-list' },
        row('Games Umpired', nGames), row('Two-Day Games', list.filter(g => g.twoDay).length),
        row('Grades Umpired', new Set(list.map(g => g.grade)).size), row('Most Umpired Grade', top ? `${top[0]} (${top[1]})` : '—'),
        orgs.length > 1 && !st.org && row('Associations', new Set(list.map(g => g.orgId)).size),
        row('Match Reports Sent', reportsLine(list)), row('First Game', first ? new Date(first + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')),
        bars('Games by Season', count(list, g => g.season).sort((a, b) => b[0].localeCompare(a[0]))),
        h('p', { class: 'muted small' }, 'Counts games from when your association started using Third Umpire.')];
    }
    setChildren(root, pageHead({ title: 'Statistics' }),
      h('div', { class: 'stats-tabs', role: 'tablist' }, tab('season', 'Season'), tab('matches', 'Matches'), tab('career', 'Career')),
      games.length ? bar : null, body);
  };
  draw();
  return root;
}
