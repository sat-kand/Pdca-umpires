import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  QUESTION_BANK, DEFAULT_QUESTIONS, optionsFor, isTwoDay, dueText, reportForm, cleanQuestion, questionProblem, questionParts, missingAnswers, needsAttention,
  answerLines, weekOf, weekLabel, appointedUmpires, reportWeeks, inWeek, reportGamesFor, detailColumns, csvOf, isOverdue, dueDate, reportOpen, nowIn, orgZone, isHidden, shownParts, askedAnswers, meansNoPlay,
} from '../js/reports.js';

const two = { id: 'g1', grade: 'A Grade', home: { name: 'Riverbend' }, away: { name: 'Oakfield' },
  days: [{ day: 1, date: '2026-12-05' }, { day: 2, date: '2026-12-12' }] };
const one = { id: 'g2', grade: 'B Grade', home: { name: 'Hillcrest' }, away: { name: 'Stonegate' }, days: [{ day: 1, date: '2026-12-05' }] };
const form = reportForm({ reportForm: { enabled: true } });
const Q = id => form.questions.find(q => q.bank === id);

test('a new form has PDCA\'s eight questions, is off until turned on, and is due two days after the game', () => {
  const f = reportForm({});
  assert.equal(f.enabled, false);
  assert.equal(f.dueDays, 2);
  assert.deepEqual(f.questions.map(q => q.bank), ['attended', 'times', 'playStatus', 'scores', 'result', 'winner', 'incidents', 'comments']);
  assert.ok(QUESTION_BANK.length > f.questions.length, 'the bank has more to add');
  assert.notEqual(DEFAULT_QUESTIONS()[0], DEFAULT_QUESTIONS()[0], 'each call gives its own copy');
});

test('per-day questions ask each day of a two-day game and once for a one-day game; per-team ones ask each team', () => {
  assert.deepEqual(questionParts(Q('times'), two).map(p => p.label), ['Day 1', 'Day 2']);
  assert.equal(questionParts(Q('times'), one), null);
  assert.deepEqual(questionParts(Q('scores'), one).map(p => p.label), ['Hillcrest', 'Stonegate']);
  assert.equal(questionParts(Q('result'), two), null);
});

const full = {
  attended: { 1: 'yes', 2: 'yes' }, times: { 1: { start: '13:00', end: '18:30' }, 2: { start: '13:00', end: '17:45' } },
  playStatus: { 1: 'Played', 2: 'Played' }, scores: { home: { runs: '312', wickets: '8', declared: true }, away: { runs: '198', wickets: '10' } },
  result: 'First innings win', winner: 'home', incidents: 'no',
};
test('missing answers: required ones, by day and team, and the description after a Yes', () => {
  assert.deepEqual(missingAnswers(form, two, full), []);
  assert.deepEqual(missingAnswers(form, two, { ...full, times: { 1: { start: '13:00', end: '18:30' } } }), ['Start and End Time (Day 2)']);
  assert.deepEqual(missingAnswers(form, two, { ...full, incidents: 'yes' }), ['Describe what happened']);
  assert.deepEqual(missingAnswers(form, two, { ...full, incidents: 'yes', incidents__detail: 'Dissent' }), []);
  assert.ok(missingAnswers(form, one, {}).includes('Attended the Game'));
});

test('a day with no play does not ask its times; a draw does not ask who won', () => {
  const rained = { ...full, playStatus: { 1: 'Played', 2: 'Abandoned, no play' }, times: { 1: { start: '13:00', end: '18:30' } } };
  assert.deepEqual(missingAnswers(form, two, rained), []);
  const draw = { ...full, result: 'Draw', winner: undefined };
  assert.deepEqual(missingAnswers(form, two, draw), []);
  assert.equal(isHidden(Q('winner'), draw, form.questions), true);
  const washout = { attended: 'yes', playStatus: 'Abandoned, no play', result: 'Abandoned', incidents: 'no' };
  assert.deepEqual(missingAnswers(form, one, washout), [], 'nothing played: no times, scores or winner');
});

test('answers read as text, a line per day or team', () => {
  assert.deepEqual(answerLines(Q('times'), full, two), ['Day 1 1:00pm–6:30pm', 'Day 2 1:00pm–5:45pm']);
  assert.deepEqual(answerLines(Q('scores'), full, two), ['Riverbend 312/8 dec', 'Oakfield 198']);
  const inns2 = { ...full, scores: { home: { runs: '312', wickets: '8', declared: true, second: { runs: '120', wickets: '3' } }, away: { runs: '198', wickets: '10', second: { runs: '', wickets: '' } } } };
  assert.deepEqual(answerLines(Q('scores'), inns2, two), ['Riverbend 312/8 dec & 120/3', 'Oakfield 198'], 'a second innings is added when there is one');
  assert.deepEqual(answerLines(Q('winner'), full, two), ['Riverbend']);
  assert.deepEqual(answerLines(Q('incidents'), { incidents: 'yes', incidents__detail: 'Dissent' }, two), ['Yes', 'Dissent']);
  assert.equal(needsAttention({ questions: form.questions, answers: { incidents: 'yes' } }), true);
  assert.equal(needsAttention({ questions: form.questions, answers: { incidents: 'no' } }), false);
});

test('questions are cleaned and checked before saving', () => {
  assert.deepEqual(cleanQuestion({ id: 'c1', label: ' Ground ', type: 'choice', options: ['A', ' ', 'B', 'A'], perTeam: true, perDay: true }),
    { id: 'c1', label: 'Ground', type: 'choice', perDay: true, options: ['A', 'B'] });
  assert.equal(questionProblem({ id: 'c1', label: '', type: 'text' }), 'Give the question a name.');
  assert.equal(questionProblem({ id: 'c1', label: 'X', type: 'choice', options: ['A'] }), 'A list needs at least two choices.');
  assert.equal(questionProblem({ id: 'c9', label: 'scores', type: 'text' }, form.questions), 'There is already a question with that name.');
});

test('weeks run Monday to Sunday, and a two-day game belongs to the week it finishes', () => {
  assert.equal(weekOf('2026-12-05'), '2026-11-30');
  assert.equal(weekOf('2026-11-30'), '2026-11-30');
  assert.equal(weekOf('2026-12-06'), '2026-11-30');
  assert.equal(weekLabel('2026-11-30'), 'Mon 30 Nov – Sun 6 Dec');
  const rounds = [{ id: 'r1', published: true }, { id: 'r2', published: false }];
  const a = (p, n, pu) => ({ p, n, ...(pu ? { pu: true } : {}) });
  const games = new Map([['r1', [
    { ...two, alloc: { '2026-12-05': [a('u1', 'Kiran'), a('u2', 'Liam')], '2026-12-12': [a('u1', 'Kiran'), a('u2', 'Liam')] } },
    { ...one, alloc: { '2026-12-05': [a('u3', 'Mo', true)] } },
    { ...one, id: 'g3', removed: true, alloc: { '2026-12-05': [a('u4', 'X')] } },
  ]], ['r2', [{ ...one, id: 'g9', alloc: { '2026-12-05': [a('u5', 'Y')] } }]]]);
  const lines = appointedUmpires({ rounds, gamesByRound: games, allocOf: (r, g, d) => g.alloc[d] });
  assert.deepEqual(lines.map(l => [l.g.id, l.pid, l.dates.length, l.partners.join(), l.player]),
    [['g1', 'u1', 2, 'Liam', false], ['g1', 'u2', 2, 'Kiran', false], ['g2', 'u3', 1, '', true]]);
  assert.deepEqual(reportWeeks(lines, '2026-12-08'), ['2026-11-30'], 'the two-day game is not finished yet');
  assert.deepEqual(reportWeeks(lines, '2026-12-13'), ['2026-12-07', '2026-11-30']);
  assert.equal(inWeek(lines[0], '2026-12-07'), true);
  assert.deepEqual(reportGamesFor(lines, 'u1', '2026-12-08').length, 0);
  assert.deepEqual(reportGamesFor(lines, 'u3', '2026-12-08').map(l => l.g.id), ['g2']);
  assert.equal(dueDate(two, form), '2026-12-14');
  assert.equal(isOverdue(two, form, '2026-12-14'), false);
  assert.equal(isOverdue(two, form, '2026-12-15'), true);
});

test('the detail table keeps columns for questions only older reports have, and CSV quotes what it must', () => {
  const old = { questions: [{ id: 'pitch', label: 'Pitch Condition', type: 'rating' }] };
  assert.equal(detailColumns(form, [old]).at(-1).label, 'Pitch Condition');
  assert.equal(csvOf([['a', 'b,c'], ['say "hi"', 'two\nlines']]), 'a,"b,c"\r\n"say ""hi""","two\nlines"');
});

test('a choice can depend on the kind of game: Outright and First innings wins only for two-day games, Win only for one-day', () => {
  const q = Q('result');
  assert.equal(isTwoDay(two), true); assert.equal(isTwoDay(one), false); assert.equal(isTwoDay({ ...one, matchType: 'Two Day' }), true);
  assert.deepEqual(optionsFor(q, two), ['Outright win', 'First innings win', 'Draw', 'Tie', 'No result', 'Abandoned']);
  assert.deepEqual(optionsFor(q, one), ['Win', 'Draw', 'Tie', 'No result', 'Abandoned']);
  // A form saved before this (no optionFormats) takes the bank's; one the admin cleared keeps none.
  const old = { ...q }; delete old.optionFormats;
  const f = reportForm({ reportForm: { questions: [old, { ...q, id: 'r2', optionFormats: {} }] } });
  assert.equal(f.questions[0].optionFormats['Outright win'], 'twoDay');
  assert.deepEqual(f.questions[1].optionFormats, {});
  assert.deepEqual(cleanQuestion({ id: 'c', label: 'X', type: 'choice', options: ['A', 'B'], optionFormats: { A: 'twoDay', Z: 'oneDay', B: 'nonsense' } }).optionFormats, { A: 'twoDay' });
});

test('no due date: a report is never overdue', () => {
  const f = reportForm({ reportForm: { dueDays: null } });
  assert.equal(f.dueDays, null);
  assert.equal(dueDate(two, f), '');
  assert.equal(isOverdue(two, f, '2027-06-01'), false);
  assert.equal(dueText(f), 'No due date');
  assert.equal(dueText({ dueDays: 2 }), '2 days after the game');
});

test('questions follow the answers: not there, no play, and the admin\'s own conditions', () => {
  const qs = form.questions;
  const asked = (g, a) => qs.filter(q => shownParts(q, g, a, qs) !== false).map(q => q.bank);
  // One-day game, not there: nothing else is asked.
  assert.deepEqual(asked(one, { attended: 'no' }), ['attended']);
  assert.deepEqual(missingAnswers(form, one, { attended: 'no' }), [], 'and nothing else is needed');
  // There, but abandoned with no play: only Match Result, Incidents and Comments (and the play status itself).
  assert.deepEqual(asked(one, { attended: 'yes', playStatus: 'Abandoned, no play' }), ['attended', 'playStatus', 'result', 'incidents', 'comments']);
  // Two-day game, not there on day 2: day 2's times and play status are not asked; the rest is.
  const a2 = { attended: { 1: 'yes', 2: 'no' } };
  assert.deepEqual(shownParts(Q('times'), two, a2, qs).map(p => p.label), ['Day 1']);
  assert.deepEqual(shownParts(Q('playStatus'), two, a2, qs).map(p => p.label), ['Day 1']);
  assert.ok(shownParts(Q('scores'), two, a2, qs));
  assert.deepEqual(asked(two, { attended: { 1: 'no', 2: 'no' } }), ['attended'], 'not there either day');
  // Missed day 1, day 2 washed out: day 1 may have had a result, so scores and the result are still asked.
  const a4 = { attended: { 1: 'no', 2: 'yes' }, playStatus: { 2: 'No Play' }, result: 'Win' };
  assert.deepEqual(asked(two, a4), ['attended', 'playStatus', 'scores', 'result', 'winner', 'incidents', 'comments']);
  assert.equal(shownParts(Q('times'), two, a4, qs), false, 'no times: day 1 they missed, day 2 no play');
  assert.deepEqual(asked(two, { attended: { 1: 'yes', 2: 'yes' }, playStatus: { 1: 'No Play', 2: 'No Play' } }), ['attended', 'playStatus', 'result', 'incidents', 'comments'], 'no play either day');
  // Day 2 washed out: day 2's times are not asked, its play status is.
  const a3 = { attended: { 1: 'yes', 2: 'yes' }, playStatus: { 1: 'Played', 2: 'Abandoned, no play' } };
  assert.deepEqual(shownParts(Q('times'), two, a3, qs).map(p => p.label), ['Day 1']);
  assert.deepEqual(shownParts(Q('playStatus'), two, a3, qs).map(p => p.label), ['Day 1', 'Day 2']);
  // The admin's own: asked only when Incidents is Yes; one ticked to be asked even when abandoned.
  const own = cleanQuestion({ id: 'c1', label: 'Reported to the League', type: 'yesno', when: { q: Q('incidents').id, values: ['yes'] } });
  const f2 = { ...form, questions: [...qs, own] };
  assert.equal(shownParts(own, one, { attended: 'yes', incidents: 'no' }, f2.questions), false);
  assert.equal(shownParts(own, one, { attended: 'yes', incidents: 'yes' }, f2.questions), null);
  assert.equal(shownParts(own, one, { attended: 'yes', playStatus: 'Abandoned, no play', incidents: 'yes' }, f2.questions), false, 'not asked after no play unless ticked');
  assert.equal(shownParts({ ...own, noPlay: true }, one, { attended: 'yes', playStatus: 'Abandoned, no play', incidents: 'yes' }, [...qs, { ...own, noPlay: true }]), null);
  // Answers to what is no longer asked are not sent.
  assert.deepEqual(askedAnswers(qs, one, { attended: 'no', times: { start: '13:00', end: '18:00' }, comments: 'x' }), { attended: 'no' });
});

test('a form saved before conditions keeps working: Who Won\'s old rule and the bank\'s abandoned questions', () => {
  const old = reportForm({ reportForm: { questions: [
    { id: 'result', bank: 'result', label: 'Match Result', type: 'choice', options: ['Win', 'Draw'] },
    { id: 'winner', bank: 'winner', label: 'Who Won', type: 'team', hideWhen: { q: 'result', values: ['Draw'] } }] } });
  assert.equal(old.questions[0].noPlay, true);
  assert.deepEqual(old.questions[1].when, { q: 'result', values: ['Draw'], not: true });
  assert.equal(cleanQuestion({ ...old.questions[0], noPlay: false }).noPlay, false, 'an admin can untick it on a bank question');
});

test('no play is recognised whatever the association calls it', () => {
  for (const o of ['No Play', 'no-play', 'Abandoned, no play', 'Washed out', 'Abandoned']) assert.equal(meansNoPlay(o), true, o);
  for (const o of ['Played', 'Shortened', 'Abandoned, part play', 'Play delayed']) assert.equal(meansNoPlay(o), false, o);
  const qs = form.questions;
  assert.equal(shownParts(Q('times'), one, { attended: 'yes', playStatus: 'No Play' }, qs), false);
});

test('a report opens when the game starts: the last day\'s start time, or midnight with none', () => {
  const t = { ...two, days: [{ day: 1, date: '2026-12-05', time: '10:00' }, { day: 2, date: '2026-12-12', time: '09:30' }] };
  assert.equal(reportOpen(t, '2026-12-12', '09:29'), false);
  assert.equal(reportOpen(t, '2026-12-12', '09:30'), true);
  assert.equal(reportOpen(t, '2026-12-11', '23:59'), false, 'day 1 having been played is not enough for a two-day game');
  assert.equal(reportOpen(t, '2026-12-13', '00:00'), true);
  assert.equal(reportOpen(one, '2026-12-05', '00:00'), true, 'no start time: from midnight');
  const lines = [{ pid: 'p1', g: t }];
  assert.equal(reportGamesFor(lines, 'p1', '2026-12-12', { now: '08:00' }).length, 0);
  assert.equal(reportGamesFor(lines, 'p1', '2026-12-12', { now: '09:30' }).length, 1);
});

test('a day starts in the association\'s own time zone', () => {
  const a = nowIn('Pacific/Kiritimati'), b = nowIn('Pacific/Pago_Pago');           // 25 hours apart: always different dates
  assert.match(a.date, /^\d{4}-\d\d-\d\d$/); assert.match(a.time, /^\d\d:\d\d$/);
  assert.notEqual(a.date, b.date);
  assert.deepEqual(nowIn('Not/AZone').date.length, 10, 'an unknown zone falls back to the device');
  assert.equal(orgZone({ timezone: 'Australia/Perth' }), 'Australia/Perth');
});
