// Bringing a season's availability in from the spreadsheet an association already keeps
// (the Google Form responses), so umpires do not have to answer everything again.
//
// The sheet looks like this — one row per umpire, one column per round:
//
//   Name              | Round 1 - 20th & 27th Sep | Round 2 - 11th & 18th Oct | Round 5 : 22nd Nov
//   Gerry             | Day 1, Day 2              | Day 2                     | Yes
//   Naresh Narendiran | Not Available             | Not Available             | No
//
// Columns are matched to the season calendar by their round name, or by the dates written in
// the heading. Rows are matched to members by name (or by an email column, if there is one).

import { parseCsv } from './fixtures.js';
import { availKey, nameParts, fullName, firstGroup } from './logic.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const norm = s => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const EMAIL_RE = /[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+/;

// The dates of one competition in the season calendar, with the round labels they belong to.
export function calendarFor(season, comp) {
  const entries = ((season && season.calendar) || []).filter(e => (e.comp || firstGroup()) === comp);
  const dates = [...new Set(entries.flatMap(e => e.dates))].sort();
  const rounds = entries.filter(e => e.label).map(e => ({ label: e.label, dates: [...e.dates].sort() }));
  // Every entry once, in date order: what a column of answers can be matched to.
  const seen = new Set();
  const all = entries.map(e => ({ label: e.label || '', dates: [...e.dates].sort() }))
    .filter(e => { const k = e.dates.join(); if (!e.dates.length || seen.has(k)) return false; seen.add(k); return true; })
    .sort((x, y) => x.dates[0].localeCompare(y.dates[0]));
  return { dates, rounds, entries: all };
}

// 'Round 1 - 20th & 27th Sep' -> the dates of that round, or the dates written in the heading.
export function datesForHeading(heading, { dates, rounds }) {
  const h = norm(heading);
  if (!h) return [];
  const r = /round\s*(\d+)/.exec(h);
  if (r) {
    const hit = rounds.find(x => norm(x.label) === `round ${r[1]}`);
    if (hit) return hit.dates;
  }
  // Day numbers and month names, in the order they are written: '25th Oct & 1st Nov' -> 25 Oct, 1 Nov.
  const tokens = [...h.matchAll(/(\d{1,2})(?:st|nd|rd|th)?|([a-z]{3,})/g)]
    .map(m => (m[1] ? { day: Number(m[1]) } : { month: MONTHS.indexOf(m[2].slice(0, 3)) }))
    .filter(t => t.day ? t.day >= 1 && t.day <= 31 : t.month >= 0);
  const out = [];
  tokens.forEach((t, i) => {
    if (!t.day) return;
    const after = tokens.slice(i).find(x => x.month >= 0) || [...tokens].reverse().find(x => x.month >= 0);
    if (!after) return;
    const hit = dates.find(d => Number(d.slice(8, 10)) === t.day && Number(d.slice(5, 7)) === after.month + 1);
    if (hit && !out.includes(hit)) out.push(hit);
  });
  return out.sort();
}

// 'Day 1, Day 2' / 'Day 2' / 'Not Available' / 'Yes' -> an answer for each date of that column.
export function answersFor(cell, dates) {
  const v = norm(cell);
  if (!v || !dates.length) return { answers: {}, known: !v };
  if (/^(n|no|not available|unavailable|not avail\.?)$/.test(v) || v.includes('not available')) {
    return { answers: Object.fromEntries(dates.map(d => [d, 'no'])), known: true };
  }
  const days = [...v.matchAll(/day\s*(\d)/g)].map(m => Number(m[1]));
  if (days.length) {
    return { answers: Object.fromEntries(dates.map((d, i) => [d, days.includes(i + 1) ? 'yes' : 'no'])), known: true };
  }
  if (/^(y|yes|available|avail\.?|both)$/.test(v) || v.includes('available')) {
    return { answers: Object.fromEntries(dates.map(d => [d, 'yes'])), known: true };
  }
  return { answers: {}, known: false };                 // something we do not understand: left alone
}

const keyOf = u => {
  const n = nameParts(u);
  return norm(fullName(n.firstName, n.lastName) || u.name);
};

// A sheet pasted from Google Sheets or Excel is tab-separated, and its cells often contain commas
// ("Day 1, Day 2"), so tabs win when there are any. Otherwise it is read as CSV.
export function parseTable(text) {
  const t = (text || '').replace(/^\ufeff/, '');
  if (!t.includes('\t')) return parseCsv(t);
  return t.split(/\r?\n/).map(line => line.split('\t')).filter(r => r.some(c => c.trim() !== ''));
}

// ---------------------------------------------------------------------------
// The sheet's columns and answers, matched the same way as a membership list: each column is guessed from its
// heading (or from what the association chose last time) and can be changed; each different answer in the sheet
// is turned into Available, Not Available, Day 1 only, Day 2 only or left blank.

// What a column can hold, besides a round's answers.
export const AVAIL_FIELDS = [['name', 'Full Name'], ['firstName', 'First Name'], ['lastName', 'Last Name'], ['email', 'Email']];
// What an answer in the sheet can mean.
export const ANSWER_CHOICES = [['yes', 'Available'], ['no', 'Not Available'], ['day1', 'Day 1 Only'], ['day2', 'Day 2 Only'], ['', 'Leave Blank']];
export const answerKey = v => norm(v);

// A round of the calendar, as kept between seasons: its label when it has one ('round 3'), else its dates.
export const roundId = e => e.label ? 'round:' + norm(e.label) : 'dates:' + e.dates.join(',');
const FIELD_RE = [['email', /e-?mail/], ['firstName', /^(first|given)( ?name)?$|first name|given name/],
  ['lastName', /^(last|sur|family)( ?name)?$|last name|surname|family name/], ['name', /name|umpire|member/]];

// The choice for each column: a field, a round id, or '' (not brought in). A saved choice for a heading wins,
// then a field by its heading, then a round by its name or the dates written in it.
export function guessAvailColumns(head, cal, saved = {}) {
  const ids = new Set(cal.entries.map(roundId));
  const choice = head.map(() => '');
  const taken = new Set();
  head.forEach((hd, i) => {
    const k = norm(hd);
    if (!k || !(k in saved)) return;
    const v = saved[k];
    if (v === '') choice[i] = '';
    else if (AVAIL_FIELDS.some(([f]) => f === v) && !taken.has(v)) { choice[i] = v; taken.add(v); }
    else if (ids.has(v)) choice[i] = v;
    else return;
    choice[i + 'saved'] = true;
  });
  head.forEach((hd, i) => {
    if (choice[i + 'saved']) return;
    const n = norm(hd);
    const dates = datesForHeading(hd, cal);
    if (dates.length) {
      const hit = cal.entries.find(e => e.dates.join() === dates.join()) || cal.entries.find(e => dates.every(d => e.dates.includes(d)));
      if (hit) { choice[i] = roundId(hit); return; }
    }
    for (const [f, re] of FIELD_RE) if (!taken.has(f) && re.test(n)) { choice[i] = f; taken.add(f); return; }
    if (i === 0 && !taken.has('name') && !taken.has('firstName')) { choice[i] = 'name'; taken.add('name'); }
  });
  return head.map((_, i) => choice[i]);
}

// What one answer means, guessed: '' for a blank cell, null when it is not understood.
export function answerCode(cell) {
  if (!norm(cell)) return '';
  const r = answersFor(cell, ['a', 'b']);
  if (!r.known) return null;
  const [x, y] = [r.answers.a, r.answers.b];
  return x === 'yes' && y === 'yes' ? 'yes' : x === 'no' && y === 'no' ? 'no' : x === 'yes' ? 'day1' : 'day2';
}
const answersOf = (code, dates) => Object.fromEntries(dates.map((d, i) =>
  [d, code === 'yes' ? 'yes' : code === 'no' ? 'no' : code === 'day1' ? (i === 0 ? 'yes' : 'no') : (i === 1 ? 'yes' : 'no')]));

// Work out what a sheet would do, without changing anything. `choice` is the column choices (from
// guessAvailColumns, changed by the admin); `answers` turns each answer (by answerKey) into a code.
// Each person is new (first answers for these dates), updated (some answers change), existing (nothing changes),
// a stranger (not on the Members list) or blank (nothing to bring in).
export function planAvailability({ rows, choice, answers = {}, comp, season, members = [], availability = [] }) {
  if (!rows || rows.length < 2) return { error: 'The sheet needs a heading row and at least one umpire.', columns: [], used: [], people: [] };
  const cal = calendarFor(season, comp);
  if (!cal.dates.length) return { error: 'This competition has no dates in the season calendar yet.', columns: [], used: [], people: [] };
  const head = rows[0].map(c => String(c == null ? '' : c).trim());
  const col = f => choice.indexOf(f);
  const [nameI, firstI, lastI, emailI] = ['name', 'firstName', 'lastName', 'email'].map(col);
  const byId = new Map(cal.entries.map(e => [roundId(e), e]));
  const used = head.map((heading, i) => byId.has(choice[i]) ? { i, heading, dates: byId.get(choice[i]).dates, label: byId.get(choice[i]).label } : null).filter(Boolean);
  const columns = head.map((heading, i) => ({ i, heading, dates: byId.has(choice[i]) ? byId.get(choice[i]).dates : [] }));
  if (nameI < 0 && firstI < 0 && lastI < 0 && emailI < 0) return { error: 'Choose which column has the name or the email address.', columns, used, people: [] };
  if (!used.length) return { error: `Choose at least one column with answers for a ${comp ? 'round' : 'date'}.`, columns, used, people: [] };

  const byName = new Map(members.map(u => [keyOf(u), u]));
  const byEmail = new Map(members.map(u => [norm(u.email), u]));
  const existing = new Map(availability.map(a => [norm(a.email), a]));
  const cell = (row, i) => i < 0 ? '' : String(row[i] == null ? '' : row[i]).trim();

  const people = [];
  for (const row of rows.slice(1)) {
    const name = cell(row, nameI) || [cell(row, firstI), cell(row, lastI)].filter(Boolean).join(' ');
    let email = cell(row, emailI);
    if (!email) email = (EMAIL_RE.exec(name) || [''])[0];
    if (!name && !email) continue;
    const member = (email && byEmail.get(norm(email))) || byName.get(norm(name.replace(EMAIL_RE, ''))) || null;
    const days = {};
    let yes = 0, no = 0, unknown = 0;
    for (const c of used) {
      const v = cell(row, c.i);
      if (!norm(v)) continue;
      const k = answerKey(v);
      const code = k in answers ? answers[k] : answerCode(v);
      if (code === null) { unknown++; continue; }
      if (code === '') continue;
      for (const [d, a] of Object.entries(answersOf(code, c.dates))) { days[availKey(comp, d)] = a; if (a === 'yes') yes++; else no++; }
    }
    const had = member && existing.get(norm(member.email));
    const before = (had && had.days) || {};
    const keys = Object.keys(days);
    const changed = keys.filter(k => before[k] !== days[k]);
    const status = !keys.length ? 'blank' : !member ? 'stranger'
      : keys.every(k => !before[k]) ? 'new' : changed.length ? 'updated' : 'existing';
    people.push({ name: name.replace(EMAIL_RE, '').trim() || email, email: (email || (member && member.email) || '').toLowerCase(), member, days,
      yes, no, unknown, status, changes: changed.length, had: !!had });
  }
  const of = st => people.filter(p => p.status === st);
  return {
    error: '', columns, used, dates: cal.dates,
    unmatchedColumns: columns.filter(c => !choice[c.i] && c.heading).map(c => c.heading),
    people,
    matched: people.filter(p => p.member).length,
    strangers: people.filter(p => !p.member),
    added: of('new'), updated: of('updated'), unchanged: of('existing'), notMembers: of('stranger'), blank: of('blank'),
  };
}

// A pasted sheet, every column guessed: kept for the old paste box and the tests.
export function planImport({ text, comp, season, members = [], availability = [] }) {
  const rows = parseTable(text);
  if (rows.length < 2) return { error: 'Paste the heading row and at least one umpire.', columns: [], people: [] };
  const cal = calendarFor(season, comp);
  if (!cal.dates.length) return { error: 'This competition has no dates in the season calendar yet.', columns: [], people: [] };
  return planAvailability({ rows, choice: guessAvailColumns(rows[0].map(c => (c || '').trim()), cal), comp, season, members, availability });
}

// Write the plan. People who are not members are added as inactive ones when `addStrangers` is set,
// so their answers are kept and they show up as "Available Non-Member" when allocating. People whose answers
// would not change are left as they are.
export async function applyImport(store, plan, { comp, season, addStrangers = false, newPid, onProgress = () => {} }) {
  let saved = 0, added = 0, skipped = 0, noEmail = 0, unchanged = 0, n = 0;
  for (const p of plan.people) {
    onProgress(n++, plan.people.length);
    if (p.status === 'existing') { unchanged++; continue; }
    if (!Object.keys(p.days).length) { skipped++; continue; }
    let member = p.member;
    if (!member) {
      if (!addStrangers) { skipped++; continue; }
      if (!p.email) { noEmail++; skipped++; continue; }          // a person can only be added with an email address
      const parts = p.name.replace(EMAIL_RE, '').trim().split(/\s+/).filter(Boolean);
      member = { pid: newPid(), email: p.email.toLowerCase(), firstName: parts[0] || p.email, lastName: parts.slice(1).join(' '),
        name: p.name.replace(EMAIL_RE, '').trim() || p.email, phone: '', active: false, nonMember: true, updatedAt: new Date().toISOString() };
      await store.saveUmpire(member);
      added++;
    }
    const had = await store.getAvailability(season.id, member.email);
    const days = { ...((had && had.days) || {}), ...p.days };    // other competitions and dates are left alone
    await store.saveAvailability({ seasonId: season.id, email: member.email, name: member.name, days,
      importedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    saved++;
  }
  onProgress(plan.people.length, plan.people.length);
  return { saved, added, skipped, noEmail, unchanged };
}
