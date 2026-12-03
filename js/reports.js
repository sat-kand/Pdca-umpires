// Match reports: the questions an association asks its umpires after each game, and the rules for reading the answers.
// No network, no DOM: unit-tested in tests/reports.test.mjs.
//
// The form lives on the association (org.reportForm): { enabled, dueDays, questions: [question, ...] }.
// A question: { id, bank?, label, type, required?, perDay?, perTeam?, options?, optionFormats?, detail?, help?, when?, noPlay? }
//   optionFormats { [choice]: 'twoDay' | 'oneDay' }: a choice offered only for that kind of game (Outright win: two-day games)
//   perDay   two-day games ask it for each day (one-day games once)
//   perTeam  asked once for each team
//   detail   yes/no only: "Yes" also asks this (a short description)
//   when     { q, values, not? }: asked only when question q's answer is (with not: is not) one of values (Who Won: not after a Draw)
//   noPlay   still asked when there was no play (Match Result, Incidents); others are not. hideWhen: the older form of when
// A report: { gameId, roundId, pid, email, name, date, answers: { [questionId]: value | { [part]: value } },
//             questions (the questions as they were when it was saved), game (grade, teams, dates), submittedAt, updatedAt }

import { fmtDay, gradeShort } from './logic.js';

export const REPORT_TYPES = [
  ['yesno', 'Yes or No'], ['choice', 'Choose from a List'], ['time', 'Start and End Time'], ['score', 'Score'],
  ['team', 'Pick a Team'], ['number', 'Number'], ['rating', 'Rating 1 to 5'], ['text', 'Short Answer'], ['longtext', 'Long Answer'],
];
export const typeLabel = t => (REPORT_TYPES.find(x => x[0] === t) || [, t])[1];

const NO_PLAY = 'Abandoned, no play';
// A play-status choice that means nothing was played that day, whatever the association calls it (No Play, Washed out, Abandoned, no play).
export const meansNoPlay = o => !/part/i.test(o || '') && /\bno[\s-]?play\b|wash(ed)?[\s-]?out|^abandoned$|^no result$/i.test(String(o || '').trim());
const NO_WINNER = ['Draw', 'Tie', 'No result', 'Abandoned'];

// Every question an association can pick from. The first eight are on a new form (PDCA's own list); the rest are there to add.
export const QUESTION_BANK = [
  { id: 'attended', label: 'Attended the Game', type: 'yesno', perDay: true, required: true },
  { id: 'times', label: 'Start and End Time', type: 'time', perDay: true, required: true, help: 'When play actually started and finished' },
  { id: 'playStatus', label: 'Play Status', type: 'choice', perDay: true, required: true, options: ['Played', 'Shortened', NO_PLAY, 'Abandoned, part play'], noPlay: true },
  { id: 'scores', label: 'Scores', type: 'score', perTeam: true, required: true },
  { id: 'result', label: 'Match Result', type: 'choice', required: true, options: ['Outright win', 'First innings win', 'Win', 'Draw', 'Tie', 'No result', 'Abandoned'],
    optionFormats: { 'Outright win': 'twoDay', 'First innings win': 'twoDay', Win: 'oneDay' }, noPlay: true },
  { id: 'winner', label: 'Who Won', type: 'team', required: true, when: { q: 'result', values: NO_WINNER, not: true } },
  { id: 'incidents', label: 'Any Incidents to Report?', type: 'yesno', required: true, detail: 'Describe what happened', noPlay: true },
  { id: 'comments', label: 'General Comments', type: 'longtext', noPlay: true },
  { id: 'pitch', label: 'Pitch Condition', type: 'rating', extra: true },
  { id: 'outfield', label: 'Outfield and Facilities', type: 'rating', extra: true },
  { id: 'spirit', label: 'Spirit of Cricket', type: 'rating', perTeam: true, extra: true },
  { id: 'captains', label: "Captain's Cooperation", type: 'rating', perTeam: true, extra: true },
  { id: 'lostTime', label: 'Late Start or Lost Time (Minutes)', type: 'number', extra: true },
  { id: 'scorers', label: 'Scorer Provided', type: 'yesno', perTeam: true, extra: true },
];
const fromBank = b => { const { extra, ...q } = b; return { ...structuredClone(q), bank: b.id }; };
export const bankQuestion = id => { const b = QUESTION_BANK.find(x => x.id === id); return b ? fromBank(b) : null; };
export const DEFAULT_QUESTIONS = () => QUESTION_BANK.filter(b => !b.extra).map(fromBank);

// The association's form, with every gap filled in. Not switched on until an admin turns it on.
export function reportForm(org) {
  const f = (org && org.reportForm) || {};
  return {
    enabled: !!f.enabled,
    dueDays: f.dueDays === null ? null : Number.isInteger(f.dueDays) && f.dueDays >= 0 ? f.dueDays : 2,     // null: no due date
    questions: Array.isArray(f.questions) ? f.questions.filter(q => q && q.id && q.label && q.type).map(withBankFormats).map(withBankRules) : DEFAULT_QUESTIONS(),
  };
}

// A bank question saved before choices could depend on the game takes the bank's (for the choices it still has).
function withBankFormats(q) {
  const b = q.bank && q.type === 'choice' && q.optionFormats === undefined && QUESTION_BANK.find(x => x.id === q.bank);
  if (!b || !b.optionFormats) return q;
  return { ...q, optionFormats: Object.fromEntries(Object.entries(b.optionFormats).filter(([o]) => (q.options || []).includes(o))) };
}

// Saved before questions could depend on other answers: Who Won's old rule becomes a condition, bank questions take the bank's noPlay.
function withBankRules(q) {
  const out = { ...q };
  if (out.hideWhen && !out.when) out.when = { ...out.hideWhen, not: true };
  delete out.hideWhen;
  const b = q.bank && QUESTION_BANK.find(x => x.id === q.bank);
  if (b && out.noPlay === undefined && b.noPlay) out.noPlay = true;
  return out;
}

export const newQuestionId = (taken = []) => { let id; do id = 'c' + Math.random().toString(36).slice(2, 8); while (taken.includes(id)); return id; };

// A question ready to save: trimmed, the switches that make sense for its type, choices without blanks.
export function cleanQuestion(q) {
  const out = { id: q.id, label: String(q.label || '').trim(), type: q.type };
  if (q.bank) out.bank = q.bank;
  if (q.required) out.required = true;
  if (q.perDay) out.perDay = true;
  else if (q.perTeam && q.type !== 'team') out.perTeam = true;
  if (q.help && String(q.help).trim()) out.help = String(q.help).trim();
  if (q.type === 'choice') {
    out.options = [...new Set((q.options || []).map(o => String(o).trim()).filter(Boolean))];
    const f = Object.fromEntries(Object.entries(q.optionFormats || {}).filter(([o, v]) => out.options.includes(o) && GAME_FORMATS.some(([k]) => k && k === v)));
    if (Object.keys(f).length || q.bank) out.optionFormats = f;          // kept even when empty on a bank question: the admin cleared it
  }
  if (q.type === 'yesno' && q.detail && String(q.detail).trim()) out.detail = String(q.detail).trim();
  if (q.noPlay) out.noPlay = true;
  else if (q.bank) out.noPlay = false;                                     // the admin turned it off on a bank question
  const c = conditionOf(q);
  if (c && c.q && c.q !== q.id && (c.values || []).length) out.when = { q: c.q, values: [...new Set(c.values)], ...(c.not ? { not: true } : {}) };
  return out;
}
export function questionProblem(q, others = []) {
  if (!String(q.label || '').trim()) return 'Give the question a name.';
  if (q.type === 'choice' && cleanQuestion(q).options.length < 2) return 'A list needs at least two choices.';
  if (others.some(o => o.id !== q.id && o.label.trim().toLowerCase() === String(q.label).trim().toLowerCase())) return 'There is already a question with that name.';
  return '';
}

// ----- the kind of game: some choices only make sense for one (Outright win is a two-day result) -----
export const GAME_FORMATS = [['', 'All games'], ['twoDay', 'Two-day games'], ['oneDay', 'One-day games']];
export const isTwoDay = g => ((g && g.days) || []).length > 1 || /two/i.test((g && g.matchType) || '');
export const optionsFor = (q, game) => (q.options || []).filter(o => { const f = (q.optionFormats || {})[o]; return !f || (f === 'twoDay') === isTwoDay(game); });

// ----- a game's parts: the days and teams a question is asked for -----
const teams = g => ({ home: (g.home && g.home.name) || 'Home', away: (g.away && g.away.name) || 'Away' });
export function questionParts(q, game) {
  const days = (game && game.days) || [];
  if (q.perDay && days.length > 1) return days.map((d, i) => ({ key: String(d.day || i + 1), label: `Day ${d.day || i + 1}`, sub: fmtDay(d.date), date: d.date }));
  if (q.perTeam && q.type !== 'team') { const t = teams(game || {}); return [{ key: 'home', label: t.home }, { key: 'away', label: t.away }]; }
  return null;
}
const partValue = (answers, q, part) => { const v = (answers || {})[q.id]; return part ? (v && typeof v === 'object' && !Array.isArray(v) && !isScore(v) && !isTime(v) ? v[part] : undefined) : v; };
const isScore = v => v && typeof v === 'object' && ('runs' in v || 'wickets' in v || 'overs' in v);
const isTime = v => v && typeof v === 'object' && ('start' in v || 'end' in v);

// ----- which questions are asked, given the answers so far -----
// Built in, from Attended and Play Status:
//   not there for a day: nothing else is asked for that day; not there at all (a one-day game, or every day): nothing else at all
//   no play on a day (Abandoned, no play): that day's questions are not asked, except those marked noPlay
//   no play on every day (a day they missed may have had play, so it doesn't count): only the questions marked noPlay (Match Result, Incidents, Comments)
// Set by the admin on any question: `when` { q, values, not? }: asked only when question q's answer is (not) one of values.
const ATTENDED = 'attended', PLAY = 'playStatus';
const dayKeys = game => ((game && game.days) || []).length ? game.days.map((d, i) => String(d.day || i + 1)) : ['1'];
const pick = (v, key) => (v && typeof v === 'object' && !isScore(v) && !isTime(v) ? v[key] : v);
const answerOf = (questions, answers, bank) => { const q = (questions || []).find(x => x.bank === bank); return q ? (answers || {})[q.id] : undefined; };
export const conditionOf = q => q.when || (q.hideWhen ? { ...q.hideWhen, not: true } : null);
// The answers a condition looks at: every part's (a day, a team) for a question asked in parts.
const answersIn = v => (v && typeof v === 'object' && !isScore(v) && !isTime(v) ? Object.values(v) : [v]).filter(x => x != null && x !== '');
function dayState(game, answers, questions) {
  const at = answerOf(questions, answers, ATTENDED), st = answerOf(questions, answers, PLAY);
  const keys = dayKeys(game);
  const away = new Set(keys.filter(k => pick(at, k) === 'no'));
  const noPlay = new Set(keys.filter(k => !away.has(k) && meansNoPlay(pick(st, k))));
  return { keys, away, noPlay, allAway: away.size === keys.length, noPlayAtAll: keys.every(k => noPlay.has(k)) };      // a day they missed may still have had play (and a result)
}
// The parts of q still asked (an array), the whole question (null), or not asked at all (false).
export function shownParts(q, game, answers, questions, _seen = new Set()) {
  if (q.bank === ATTENDED) return questionParts(q, game);
  const d = dayState(game, answers, questions);
  if (d.allAway) return false;
  if (d.noPlayAtAll && !q.noPlay && q.bank !== PLAY) return false;
  const c = conditionOf(q);
  if (c && !_seen.has(q.id)) {
    const by = (questions || []).find(x => x.id === c.q || x.bank === c.q);
    if (by && by.id !== q.id) {
      const byShown = shownParts(by, game, answers, questions, new Set([..._seen, q.id])) !== false;
      const hit = byShown && answersIn((answers || {})[by.id]).some(v => (c.values || []).includes(v));
      if (c.not ? hit : !hit) return false;
    }
  }
  const parts = questionParts(q, game);
  if (!(q.perDay && parts)) return parts;
  const left = parts.filter(p => !d.away.has(p.key) && (q.noPlay || q.bank === PLAY || !d.noPlay.has(p.key)));
  return left.length ? left : false;
}
export const isHidden = (q, answers, questions, game) => shownParts(q, game || {}, answers, questions) === false;
// Only the answers to what is still asked (a changed answer can leave others that no longer apply).
export function askedAnswers(questions, game, answers) {
  const out = {};
  for (const q of questions) {
    const parts = shownParts(q, game, answers, questions);
    if (parts === false) continue;
    const v = (answers || {})[q.id];
    if (parts && v && typeof v === 'object' && !isScore(v) && !isTime(v)) { const o = Object.fromEntries(parts.filter(p => v[p.key] !== undefined).map(p => [p.key, v[p.key]])); if (Object.keys(o).length) out[q.id] = o; }
    else if (v !== undefined) out[q.id] = v;
    if (q.type === 'yesno' && q.detail && answersIn(out[q.id]).includes('yes') && answers[q.id + '__detail']) out[q.id + '__detail'] = answers[q.id + '__detail'];
  }
  return out;
}
const empty = (type, v) => {
  if (v == null || v === '') return true;
  if (type === 'time') return !(v && v.start && v.end);
  if (type === 'score') return !(v && v.runs !== '' && v.runs != null);
  return false;
};

// What is still needed before a report can be sent: one line per missing answer.
export function missingAnswers(form, game, answers) {
  const qs = form.questions, out = [];
  for (const q of qs) {
    const parts = shownParts(q, game, answers, qs);
    if (parts === false) continue;
    if (q.required) {
      if (parts) { for (const p of parts) if (empty(q.type, partValue(answers, q, p.key))) out.push(`${q.label} (${p.label})`); }
      else if (empty(q.type, (answers || {})[q.id])) out.push(q.label);
    }
    if (q.type === 'yesno' && q.detail) {
      const yes = parts ? parts.some(p => partValue(answers, q, p.key) === 'yes') : (answers || {})[q.id] === 'yes';
      if (yes && !String((answers || {})[q.id + '__detail'] || '').trim()) out.push(q.detail);
    }
  }
  return out;
}
export const needsAttention = (report) => {
  if (!report) return false;
  const qs = report.questions || [];
  return qs.some(q => q.type === 'yesno' && q.detail && (v => v === 'yes' || (v && typeof v === 'object' && Object.values(v).includes('yes')))((report.answers || {})[q.id]));
};

// ----- answers as text (the detail table, CSV, a report shown in a pop-up) -----
const hm = t => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || '');
  if (!m) return t || '';
  const h = +m[1], ap = h >= 12 ? 'pm' : 'am', h12 = ((h + 11) % 12) + 1;
  return `${h12}:${m[2]}${ap}`;
};
// One innings: 312/8 dec (90 ov). A team's second innings (two-day games) is kept in `second`.
const inningsText = v => (!v || v.runs === '' || v.runs == null ? '' : `${v.runs}${v.wickets !== '' && v.wickets != null && +v.wickets < 10 ? '/' + v.wickets : ''}${v.declared ? ' dec' : ''}${v.overs ? ` (${v.overs} ov)` : ''}`);
export function valueText(q, v, game) {
  if (v == null || v === '') return '';
  switch (q.type) {
    case 'yesno': return v === 'yes' ? 'Yes' : v === 'no' ? 'No' : String(v);
    case 'time': return v.start || v.end ? `${hm(v.start)}–${hm(v.end)}` : '';
    case 'score': return [inningsText(v), inningsText(v.second)].filter(Boolean).join(' & ');
    case 'team': { const t = teams(game || {}); return v === 'home' ? t.home : v === 'away' ? t.away : String(v); }
    default: return String(v);
  }
}
// One question's answer as lines (a part per line: "Day 1 1:00pm–6:30pm").
export function answerLines(q, answers, game) {
  const parts = questionParts(q, game);
  const lines = parts
    ? parts.map(p => { const t = valueText(q, partValue(answers, q, p.key), game); return t ? `${p.label} ${t}` : ''; }).filter(Boolean)
    : [valueText(q, (answers || {})[q.id], game)].filter(Boolean);
  const d = q.type === 'yesno' && q.detail ? String((answers || {})[q.id + '__detail'] || '').trim() : '';
  if (d) lines.push(d);
  return lines;
}

// ----- weeks -----
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (date, n) => { const d = parse(date); d.setDate(d.getDate() + n); return iso(d); };
export function weekOf(date, weekStart = 1) {
  const d = parse(date);
  const back = (d.getDay() - weekStart + 7) % 7;
  d.setDate(d.getDate() - back);
  return iso(d);
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function weekLabel(start) {
  const a = parse(start), b = parse(addDays(start, 6));
  return `${DOW[a.getDay()]} ${a.getDate()} ${MON[a.getMonth()]} – ${DOW[b.getDay()]} ${b.getDate()} ${MON[b.getMonth()]}`;
}
export const lastDayOf = g => ((g.days || []).map(d => d.date).sort().pop()) || '';
export const firstDayOf = g => ((g.days || []).map(d => d.date).sort()[0]) || '';
// When a report is due: the end of the game's last day plus the association's days (2 by default).
// '' when the association has set no due date: then a report is never overdue.
export const dueDate = (game, form) => (form.dueDays == null ? '' : addDays(lastDayOf(game), form.dueDays));
export const isOverdue = (game, form, today) => !!lastDayOf(game) && !!dueDate(game, form) && today > dueDate(game, form);
// ----- the association's time zone: when a day starts and ends is theirs (Perth is not Sydney), not the device's -----
export const TIME_ZONES = [
  ['Australia/Sydney', 'Sydney, Melbourne, Canberra, Hobart'], ['Australia/Brisbane', 'Brisbane'], ['Australia/Adelaide', 'Adelaide'],
  ['Australia/Darwin', 'Darwin'], ['Australia/Perth', 'Perth'], ['Pacific/Auckland', 'Auckland'],
];
export const deviceZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
export const orgZone = org => (org && org.timezone) || deviceZone();                 // not set yet: the device's
// Today's date and the time now ('HH:MM') in that zone.
export function nowIn(zone) {
  const at = z => {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: z || undefined, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const p = Object.fromEntries(f.formatToParts(new Date()).map(x => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  try { return at(zone); } catch { return at(''); }
}

// ----- the lock: a report can be sent or changed until its due date has passed, then an admin can open it again for 24 hours -----
export const SENT_TILE_DAYS = 4;                       // a sent report's card stays on My Appointments this long after the game
export const REOPEN_HOURS = 24;
export const reopenUntil = (reopens, gameId, pid, nowMs = Date.now()) => {
  const r = (reopens || []).find(x => String(x.gameId) === String(gameId) && String(x.pid) === String(pid));
  const t = r && Date.parse(r.until);
  return t && t > nowMs ? r.until : '';
};
// Past its due date (the date itself still counts), with no due date never.
export const isClosed = (game, form, today, reopenedUntil = '') => !reopenedUntil && isOverdue(game, form, today);
export const dueText = form => (form.dueDays == null ? 'No due date' : form.dueDays === 0 ? 'On the day of the game' : `${form.dueDays} day${form.dueDays > 1 ? 's' : ''} after the game`);

// ----- who was appointed, from the published rounds -----
// alloc: the published umpires of a game on a date ([{ p, n, pu }])
// Returns one line per umpire per game: the game, the days they were on, their partner(s) and whether they chose it as a player umpire.
export function appointedUmpires({ rounds, gamesByRound, allocOf }) {
  const out = [];
  for (const r of rounds) {
    if (!r.published) continue;
    for (const g of gamesByRound.get(r.id) || []) {
      if (g.removed) continue;
      const by = new Map();
      for (const d of g.days || []) {
        const list = (allocOf(r, g, d.date) || []).filter(a => a && a.p);
        for (const a of list) {
          const x = by.get(a.p) || { pid: String(a.p), name: a.n || '', player: false, dates: [], partners: new Set() };
          if (a.pu) x.player = true;
          if (!x.name && a.n) x.name = a.n;
          x.dates.push(d.date);
          for (const b of list) if (b.p !== a.p) x.partners.add(b.n || b.p);
          by.set(a.p, x);
        }
      }
      for (const x of by.values()) out.push({ r, g, ...x, partners: [...x.partners] });
    }
  }
  return out;
}

// The weeks that have finished games with umpires, newest first, as their start dates.
export function reportWeeks(lines, today, weekStart = 1) {
  return [...new Set(lines.filter(l => lastDayOf(l.g) && lastDayOf(l.g) <= today).map(l => weekOf(lastDayOf(l.g), weekStart)))].sort().reverse();
}
export const inWeek = (l, start, weekStart = 1) => weekOf(lastDayOf(l.g), weekStart) === start;

// An umpire's games that want a report: published, theirs, and played (by today), newest first.
// A report opens when the game's last day starts (the first day's start for a one-day game): its start time, or midnight with none.
// now: 'HH:MM' on `today`; left out, any time on the day counts.
export function startOfLastDay(g) {
  const d = lastDayOf(g);
  const day = (g.days || []).filter(x => x.date === d).sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')))[0];
  return { date: d, time: (day && /^\d{1,2}:\d{2}/.test(day.time || '') ? day.time.padStart(5, '0').slice(0, 5) : '') };
}
export function reportOpen(g, today, now) {
  const s = startOfLastDay(g);
  return !!s.date && (s.date < today || (s.date === today && (!now || !s.time || s.time <= now)));
}
export function reportGamesFor(lines, pid, today, { sinceDays = 120, now } = {}) {
  const from = addDays(today, -sinceDays);
  return lines.filter(l => String(l.pid) === String(pid) && reportOpen(l.g, today, now) && lastDayOf(l.g) >= from)
    .sort((a, b) => lastDayOf(b.g).localeCompare(lastDayOf(a.g)));
}

export const reportKey = (gameId, pid) => `${gameId}__${pid}`;
export const gameTitle = g => `${(g.home && g.home.name) || ''} v ${(g.away && g.away.name) || ''}`;
export const gameLine = g => `${gradeShort(g.grade) || g.grade || ''} · ${gameTitle(g)}`;

// ----- a whole week as a table (the Detail view and its CSV) -----
// The columns: what comes from the appointment, then every question on the form, then questions only old reports have.
export function detailColumns(form, reports) {
  const qs = [...form.questions];
  for (const r of reports) for (const q of r.questions || []) if (!qs.some(x => x.id === q.id)) qs.push(q);
  return qs;
}
export function csvOf(rows) {
  const cell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return rows.map(r => r.map(cell).join(',')).join('\r\n');
}
