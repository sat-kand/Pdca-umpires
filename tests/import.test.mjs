import test from 'node:test';
import './pdca-groups.mjs';
import assert from 'node:assert/strict';
import { parseTable, datesForHeading, answersFor, calendarFor, planImport, applyImport, guessAvailColumns, answerCode, answerKey, planAvailability, roundId, roundOptions } from '../js/import-availability.js';

const season = {
  id: 's1',
  calendar: [
    { comp: 'senior', label: 'Round 1', dates: ['2026-09-20', '2026-09-27'] },
    { comp: 'senior', label: 'Round 2', dates: ['2026-10-11', '2026-10-18'] },
    { comp: 'senior', label: 'Round 9', dates: ['2026-10-25', '2026-11-01'] },
    { comp: 'senior', label: 'Round 5', dates: ['2026-11-22'] },
    { comp: 'junior', dates: ['2026-09-20'] },
  ],
};
const cal = calendarFor(season, 'senior');

test('a sheet is read as tabs when it has them, so "Day 1, Day 2" stays one cell', () => {
  assert.deepEqual(parseTable('a\tb, c\nd\te'), [['a', 'b, c'], ['d', 'e']]);
  assert.deepEqual(parseTable('a,b\nc,d'), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(parseTable('name,"Smith, J"'), [['name', 'Smith, J']], 'quoted commas still work in CSV');
  assert.deepEqual(parseTable(''), []);
});

test('a column heading is matched to the season dates', () => {
  assert.deepEqual(datesForHeading('Round 1 - 20th & 27th Sep', cal), ['2026-09-20', '2026-09-27'], 'by round name');
  assert.deepEqual(datesForHeading('11th  & 18th Oct', cal), ['2026-10-11', '2026-10-18'], 'by the dates written in it');
  assert.deepEqual(datesForHeading('Round 9 : 25th Oct & 1st Nov', cal), ['2026-10-25', '2026-11-01'], 'across two months');
  assert.deepEqual(datesForHeading('Round 5 : 22nd Nov', cal), ['2026-11-22']);
  assert.deepEqual(datesForHeading('Name', cal), [], 'nothing to match');
  assert.deepEqual(datesForHeading('7th & 14th Mar', cal), [], 'dates that are not in this season');
  assert.deepEqual(calendarFor(season, 'junior').dates, ['2026-09-20']);
});

test('a cell becomes one answer per date of its column', () => {
  const two = ['2026-09-20', '2026-09-27'];
  assert.deepEqual(answersFor('Day 1, Day 2', two).answers, { '2026-09-20': 'yes', '2026-09-27': 'yes' });
  assert.deepEqual(answersFor('Day 2', two).answers, { '2026-09-20': 'no', '2026-09-27': 'yes' });
  assert.deepEqual(answersFor('Not Available', two).answers, { '2026-09-20': 'no', '2026-09-27': 'no' });
  assert.deepEqual(answersFor('Yes', ['2026-11-22']).answers, { '2026-11-22': 'yes' });
  assert.deepEqual(answersFor('no', ['2026-11-22']).answers, { '2026-11-22': 'no' });
  assert.deepEqual(answersFor('', two), { answers: {}, known: true }, 'blank means not answered');
  assert.deepEqual(answersFor('ask me later', two), { answers: {}, known: false }, 'anything else is reported, not guessed');
});

const members = [
  { pid: 'p1', email: 'gerry@x.test', firstName: 'Gerry', lastName: 'Smith', name: 'Gerry Smith', active: true },
  { pid: 'p2', email: 'nn@x.test', name: 'Naresh Narendiran', active: true },
];
const SHEET = ['Name\tRound 1 - 20th & 27th Sep\tRound 2  - 11th  & 18th Oct\tRound 5 : 22nd Nov\tNotes',
  'Gerry Smith\tDay 1, Day 2\tDay 2\tYes\tx',
  'naresh narendiran\tNot Available\tNot Available\tNo\t',
  'Pat Stranger\tDay 1\t\tmaybe\t'].join('\n');

test('a pasted sheet is planned before anything is written', () => {
  const plan = planImport({ text: SHEET, comp: 'senior', season, members, availability: [] });
  assert.equal(plan.error, '');
  assert.deepEqual(plan.used.map(c => c.dates.length), [2, 2, 1]);
  assert.deepEqual(plan.unmatchedColumns, ['Notes'], 'a column with no dates is reported and skipped');
  assert.equal(plan.matched, 2);
  assert.deepEqual(plan.strangers.map(p => p.name), ['Pat Stranger']);

  const [gerry, naresh, pat] = plan.people;
  assert.equal(gerry.member.pid, 'p1');
  assert.deepEqual(gerry.days, {
    'senior:2026-09-20': 'yes', 'senior:2026-09-27': 'yes',
    'senior:2026-10-11': 'no', 'senior:2026-10-18': 'yes',
    'senior:2026-11-22': 'yes',
  });
  assert.equal(naresh.member.pid, 'p2', 'names match whatever the capitals');
  assert.equal(naresh.no, 5);
  assert.equal(pat.unknown, 1, '"maybe" is counted as not understood');
  assert.equal(plan.people.length, 3);

  assert.match(planImport({ text: 'Name', comp: 'senior', season, members }).error, /heading row/);
  assert.match(planImport({ text: SHEET, comp: 't20', season, members }).error, /no dates/);
});

function fakeStore() {
  const umpires = new Map(members.map(m => [m.email, { ...m }]));
  const avail = new Map();
  return {
    umpires, avail,
    saveUmpire: async u => umpires.set(u.email, u),
    getAvailability: async (sid, email) => avail.get(email) || null,
    saveAvailability: async a => avail.set(a.email, a),
  };
}

test('importing writes availability and can add the people it does not know', async () => {
  const store = fakeStore();
  store.avail.set('gerry@x.test', { seasonId: 's1', email: 'gerry@x.test', days: { 'junior:2026-09-20': 'yes', 'senior:2026-09-20': 'no' } });
  const plan = planImport({ text: SHEET, comp: 'senior', season, members, availability: [...store.avail.values()] });

  const res = await applyImport(store, plan, { comp: 'senior', season, addStrangers: false, newPid: () => 'new1' });
  assert.deepEqual(res, { saved: 2, added: 0, skipped: 1, noEmail: 0, unchanged: 0 });
  assert.equal(store.avail.get('gerry@x.test').days['junior:2026-09-20'], 'yes', 'another competition is left alone');
  assert.equal(store.avail.get('gerry@x.test').days['senior:2026-09-20'], 'yes', 'the sheet wins for its own dates');
  assert.equal(store.umpires.size, 2, 'nobody is added unless asked');

  const withEmail = planImport({
    text: 'Name\tEmail\tRound 5 : 22nd Nov\nPat Stranger\tpat@x.test\tYes\nNo Email\t\tYes',
    comp: 'senior', season, members, availability: [],
  });
  const res2 = await applyImport(store, withEmail, { comp: 'senior', season, addStrangers: true, newPid: () => 'new1' });
  assert.deepEqual(res2, { saved: 1, added: 1, skipped: 1, noEmail: 1, unchanged: 0 }, 'someone with no email address cannot be added');
  const pat = store.umpires.get('pat@x.test');
  assert.equal(pat.active, false, 'people added this way are not members');
  assert.deepEqual([pat.firstName, pat.lastName], ['Pat', 'Stranger']);
  assert.equal(store.avail.get('pat@x.test').days['senior:2026-11-22'], 'yes');
});

test('columns are guessed like a membership list: name, email, rounds, and saved choices win', () => {
  const head = ['Email Address', 'First name', 'Surname', 'Round 1 - 20th & 27th Sep', 'Comments', '22nd Nov'];
  assert.deepEqual(guessAvailColumns(head, cal), ['email', 'firstName', 'lastName', 'round:round 1', '', 'round:round 5']);
  const again = guessAvailColumns(head, cal, { comments: 'round:round 2', [answerKey('Round 1 - 20th & 27th Sep')]: '' });
  assert.equal(again[4], 'round:round 2', 'a column chosen last time comes in the same way');
  assert.equal(again[3], '', 'and one removed last time stays out');
});

test('each answer is understood, or left for the admin to choose', () => {
  assert.equal(answerCode('Day 1, Day 2'), 'yes');
  assert.equal(answerCode('Day 2'), 'day2');
  assert.equal(answerCode('Not Available'), 'no');
  assert.equal(answerCode(''), '');
  assert.equal(answerCode('maybe'), null);
});

test('the plan says who is new, updated, unchanged or not a member, with the admin\'s answers', () => {
  const rows = parseTable(SHEET);
  const choice = guessAvailColumns(rows[0], cal);
  const availability = [{ email: 'nn@x.test', days: { 'senior:2026-09-20': 'no', 'senior:2026-09-27': 'no', 'senior:2026-10-11': 'no', 'senior:2026-10-18': 'no', 'senior:2026-11-22': 'no' } }];
  const plan = planAvailability({ rows, choice, answers: { maybe: 'yes' }, comp: 'senior', season, members, availability });
  const st = Object.fromEntries(plan.people.map(p => [p.name, p.status]));
  assert.deepEqual(st, { 'Gerry Smith': 'new', 'naresh narendiran': 'existing', 'Pat Stranger': 'stranger' });
  assert.equal(plan.people[2].days['senior:2026-11-22'], 'yes', '"maybe" means what the admin chose');
  const upd = planAvailability({ rows, choice, answers: { 'not available': 'yes' }, comp: 'senior', season, members, availability });
  assert.equal(upd.people[1].status, 'updated');
  assert.equal(upd.people[1].changes, 4, 'the four "Not Available" answers change; "No" stays');
  assert.match(planAvailability({ rows, choice: choice.map(c => c.startsWith('round') ? '' : c), comp: 'senior', season, members }).error, /at least one column/);
});

test('unchanged people are not written again', async () => {
  const store = fakeStore();
  store.avail.set('nn@x.test', { email: 'nn@x.test', days: { 'senior:2026-09-20': 'no', 'senior:2026-09-27': 'no', 'senior:2026-10-11': 'no', 'senior:2026-10-18': 'no', 'senior:2026-11-22': 'no' } });
  const plan = planImport({ text: SHEET, comp: 'senior', season, members, availability: [...store.avail.values()] });
  const seen = [];
  const res = await applyImport(store, plan, { comp: 'senior', season, newPid: () => 'x', onProgress: (n, of) => seen.push(`${n}/${of}`) });
  assert.equal(res.unchanged, 1);
  assert.equal(res.saved, 1);
  assert.equal(seen.at(-1), '3/3', 'progress is reported to the end');
});

// The PDCA senior Google Form: a Timestamp first, the Name third, and a group that mixes one-day and two-day
// games, so the calendar holds one entry with every date and no round names.
test('a Google Form sheet comes in by its own dates, with the Name column as the name', () => {
  const mixed = { id: 's2', calendar: [{ comp: 'senior', dates: ['2026-09-19', '2026-09-26', '2026-10-10', '2026-10-17', '2026-11-21', '2027-01-09', '2027-01-16', '2027-02-06', '2027-02-13', '2027-02-20', '2027-02-27'] }] };
  const c = calendarFor(mixed, 'senior');
  const head = ['Timestamp', 'Email Address', 'Name', 'Contact no:', 'Umpiring type', 'Round 1 - 19th & 26th Sep', 'Round 2  - 10th  & 17th Oct',
    'Round 5 : 21st Nov', 'Round 8: 9th Jan', 'Round 9: 16th Jan', 'Round 12: 6th & 13th Feb', 'Round 13: 20th & 27th Feb', 'Round 14: 6th Mar'];
  const g = guessAvailColumns(head, c);
  assert.deepEqual(g.slice(0, 5), ['', 'email', 'name', '', ''], 'Timestamp is not the name');
  assert.deepEqual(g.slice(5), ['dates:2026-09-19,2026-09-26', 'dates:2026-10-10,2026-10-17', 'dates:2026-11-21', 'dates:2027-01-09',
    'dates:2027-01-16', 'dates:2027-02-06,2027-02-13', 'dates:2027-02-20,2027-02-27', ''], 'each round is its own dates, not every date');
  assert.deepEqual(datesForHeading('Round 13: 20th & 27th Feb', c), ['2027-02-20', '2027-02-27'], 'the 13 in "Round 13" is not 13 Feb');
  const { rounds, single } = roundOptions(c, head);
  assert.ok(!rounds.some(o => o.dates.length > 2), 'the entry holding every date is not offered');
  assert.equal(rounds[0].label, 'Round 1');
  assert.ok(single.every(o => o.dates.length === 1));

  // A sheet saved with the old wrong choices comes in right.
  const old = { timestamp: 'name', [answerKey(head[5])]: roundId(c.entries[0]) };
  const g2 = guessAvailColumns(head, c, old);
  assert.equal(g2[0], ''); assert.equal(g2[2], 'name'); assert.equal(g2[5], 'dates:2026-09-19,2026-09-26');

  const rows = [head, ['2026-08-18', 'gerry@x.test', 'Gerry Smith', '0400', 'Regular', 'Day 2', 'Not Available', 'Yes', 'No', 'Yes', 'Day 1, Day 2', 'Day 1', 'Yes']];
  const plan = planAvailability({ rows, choice: g, comp: 'senior', season: mixed, members, availability: [] });
  assert.equal(plan.error, '');
  assert.equal(plan.people[0].member.pid, 'p1');
  assert.deepEqual(plan.people[0].days, {
    'senior:2026-09-19': 'no', 'senior:2026-09-26': 'yes', 'senior:2026-10-10': 'no', 'senior:2026-10-17': 'no', 'senior:2026-11-21': 'yes',
    'senior:2027-01-09': 'no', 'senior:2027-01-16': 'yes', 'senior:2027-02-06': 'yes', 'senior:2027-02-13': 'yes',
    'senior:2027-02-20': 'yes', 'senior:2027-02-27': 'no' });
});

test('a person in the sheet more than once: only their last row is used', () => {
  const season = { id: 's3', calendar: [{ comp: 'senior', dates: ['2026-09-19', '2026-09-26', '2026-10-10'] }] };
  const c = calendarFor(season, 'senior');
  const head = ['Timestamp', 'Email Address', 'Name', 'Round 1 - 19th & 26th Sep', 'Round 2: 10th Oct'];
  const choice = guessAvailColumns(head, c);
  const rows = [head,
    ['2026-08-01', 'gerry@x.test', 'Gerry Smith', 'Day 1, Day 2', 'Yes'],              // first answer
    ['2026-08-02', 'other@x.test', 'Someone Else', 'Day 1', 'No'],
    ['2026-08-09', 'gerry@x.test', 'Gerry Smith', 'Not Available', 'No'],              // filled in again: this one counts
    ['2026-08-10', 'gerry.alt@x.test', 'gerry smith', 'Day 2', 'Yes']];                // same person by name, newest of all
  const plan = planAvailability({ rows, choice, comp: 'senior', season, members, availability: [] });
  assert.equal(plan.error, '');
  const g = plan.people.filter(p => p.member && p.member.pid === 'p1');
  assert.equal(g.length, 1, 'one entry for Gerry');
  assert.deepEqual(g[0].days, { 'senior:2026-09-19': 'no', 'senior:2026-09-26': 'yes', 'senior:2026-10-10': 'yes' }, 'the last row, not a mix of rows');
  assert.equal(plan.people.length, 2);
  assert.deepEqual(plan.repeated, ['Gerry Smith'], 'the repeat is reported by name');
  // A sheet with nobody repeated reports nothing.
  assert.deepEqual(planAvailability({ rows: rows.slice(0, 3), choice, comp: 'senior', season, members, availability: [] }).repeated, []);
});
