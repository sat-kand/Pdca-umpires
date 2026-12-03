// Match reports: the questions an association asks its umpires after each game, and the rules for reading the answers.
// No network, no DOM: unit-tested in tests/reports.test.mjs.
//
// The form lives on the association (org.reportForm): { enabled, dueDays, questions: [question, ...] }.
// A question: { id, bank?, label, type, required?, perDay?, perTeam?, options?, optionFormats?, detail?, help?, hideWhen? }
//   optionFormats { [choice]: 'twoDay' | 'oneDay' }: a choice offered only for that kind of game (Outright win: two-day games)
//   perDay   two-day games ask it for each day (one-day games once)
//   perTeam  asked once for each team
//   detail   yes/no only: "Yes" also asks this (a short description)
//   hideWhen { q, values }: not asked when question q's answer is one of values (Who Won after a Draw)
// A report: { gameId, roundId, pid, email, name, date, answers: { [questionId]: value | { [part]: value } },
//             questions (the questions as they were when it was saved), game (grade, teams, dates), submittedAt, updatedAt }

import { fmtDay, gradeShort } from './logic.js';

export const REPORT_TYPES = [
  ['yesno', 'Yes or No'], ['choice', 'Choose from a List'], ['time', 'Start and End Time'], ['score', 'Score'],
  ['team', 'Pick a Team'], ['number', 'Number'], ['rating', 'Rating 1 to 5'], ['text', 'Short Answer'], ['longtext', 'Long Answer'],
];
export const typeLabel = t => (REPORT_TYPES.find(x => x[0] === t) || [, t])[1];

const NO_PLAY = 'Abandoned, no play';
const NO_WINNER = ['Draw', 'Tie', 'No result', 'Abandoned'];

// Every question an association can pick from. The first eight are on a new form (PDCA's own list); the rest are there to add.
export const QUESTION_BANK = [
  { id: 'attended', label: 'Attended the Game', type: 'yesno', perDay: true, required: true },
  { id: 'times', label: 'Start and End Time', type: 'time', perDay: true, required: true, help: 'When play actually started and finished' },
  { id: 'playStatus', label: 'Play Status', type: 'choice', perDay: true, required: true, options: ['Played', 'Shortened', NO_PLAY, 'Abandoned, part play'] },
  { id: 'scores', label: 'Scores', type: 'score', perTeam: true, required: true },
  { id: 'result', label: 'Match Result', type: 'choice', required: true, options: ['Outright win', 'First innings win', 'Win', 'Draw', 'Tie', 'No result', 'Abandoned'],
    optionFormats: { 'Outright win': 'twoDay', 'First innings win': 'twoDay', Win: 'oneDay' } },
  { id: 'winner', label: 'Who Won', type: 'team', required: true, hideWhen: { q: 'result', values: NO_WINNER } },
  { id: 'incidents', label: 'Any Incidents to Report?', type: 'yesno', required: true, detail: 'Describe what happened' },
  { id: 'comments', label: 'General Comments', type: 'longtext' },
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
    questions: Array.isArray(f.questions) ? f.questions.filter(q => q && q.id && q.label && q.type).map(withBankFormats) : DEFAULT_QUESTIONS(),
  };
}

// A bank question saved before choices could depend on the game takes the bank's (for the choices it still has).
function withBankFormats(q) {
  const b = q.bank && q.type === 'choice' && q.optionFormats === undefined && QUESTION_BANK.find(x => x.id === q.bank);
  if (!b || !b.optionFormats) return q;
  return { ...q, optionFormats: Object.fromEntries(Object.entries(b.optionFormats).filter(([o]) => (q.options || []).includes(o))) };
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
  if (q.hideWhen) out.hideWhen = q.hideWhen;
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

export function isHidden(q, answers, questions) {
  if (!q.hideWhen) return false;
  const by = (questions || []).find(x => x.id === q.hideWhen.q || x.bank === q.hideWhen.q);
  if (!by) return false;
  return (q.hideWhen.values || []).includes((answers || {})[by.id]);
}

// A day with no play (said so, or not there): only the yes/no and play-status questions are still asked for it.
function dayOff(questions, answers, dayKey) {
  const st = questions.find(x => x.bank === 'playStatus');
  const at = questions.find(x => x.bank === 'attended');
  const v = (q) => q && (answers || {})[q.id];
  const pv = x => (x && typeof x === 'object' ? x[dayKey] : x);
  return (st && pv(v(st)) === NO_PLAY) || (at && pv(v(at)) === 'no');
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
  const allOff = (game.days || []).length > 0 && (game.days || []).every((d, i) => dayOff(qs, answers, String(d.day || i + 1)));
  for (const q of qs) {
    if (isHidden(q, answers, qs)) continue;
    const parts = questionParts(q, game);
    const keepDay = p => !(q.perDay && !['attended', 'playStatus'].includes(q.bank) && dayOff(qs, answers, p.key));
    if (q.required) {
      if (allOff && ['score', 'team', 'time'].includes(q.type)) continue;          // nothing was played
      if (parts) { for (const p of parts.filter(keepDay)) if (empty(q.type, partValue(answers, q, p.key))) out.push(`${q.label} (${p.label})`); }
      else if (!(q.perDay && dayOff(qs, answers, '1') && !['attended', 'playStatus'].includes(q.bank)) && empty(q.type, (answers || {})[q.id])) out.push(q.label);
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
export function reportGamesFor(lines, pid, today, { sinceDays = 120 } = {}) {
  const from = addDays(today, -sinceDays);
  return lines.filter(l => String(l.pid) === String(pid) && lastDayOf(l.g) <= today && lastDayOf(l.g) >= from)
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
