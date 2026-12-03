// Match reports: the admin's Reports page (who has sent theirs, a week at a time, as a list or one table), the form's
// questions (picked from the question bank or written by the admin), and the umpire's own report after a game.

import { h, setChildren, toast, busy, ask, todayLocal } from './ui.js';
import { fmtDay, fmtWhen, gradeShort, compKeyOf, compLabel, COMPS, publishedAllocFor, membershipOf, compareMembers, fullName } from './logic.js';
import {
  QUESTION_BANK, REPORT_TYPES, typeLabel, reportForm, bankQuestion, cleanQuestion, questionProblem, newQuestionId, questionParts, isHidden, shownParts, askedAnswers, conditionOf,
  missingAnswers, needsAttention, answerLines, weekLabel, addDays, appointedUmpires, reportWeeks, inWeek, reportGamesFor,
  detailColumns, csvOf, lastDayOf, firstDayOf, dueDate, isOverdue, dueText, gameTitle, reportKey, DEFAULT_QUESTIONS, GAME_FORMATS, optionsFor, isTwoDay,
} from './reports.js';

const ui = { week: '', comp: '', status: 'all', mode: 'summary' };
try { Object.assign(ui, JSON.parse(sessionStorage.getItem('tu-reports-ui') || '{}')); } catch { /* fresh */ }
const keepUi = () => { try { sessionStorage.setItem('tu-reports-ui', JSON.stringify(ui)); } catch { /* private mode */ } };

// A window that closes with its cross, a tap outside it or Escape (the page behind does not scroll).
function popup(cls, label, ...body) {
  const dlg = h('dialog', { class: `modal rep-pop ${cls}`, 'aria-label': label });
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  dlg.append(h('div', { class: 'rep-pop-head' }, h('h2', {}, label), h('button', { type: 'button', class: 'todo-x', 'aria-label': 'Close', onclick: close }, '×')),
    h('div', { class: 'rep-pop-body' }, ...body));
  dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg); dlg.showModal();
  return { dlg, close };
}
const dates = g => (g.days || []).map(d => fmtDay(d.date)).join(' + ');
const venue = g => g.ground || 'Ground TBC';
const statusOf = (rep, g, form, today) => !rep ? (isOverdue(g, form, today) ? 'overdue' : 'due') : needsAttention(rep) ? 'attention' : 'sent';
const STATUS = {
  sent: ['ok', '✓ Submitted'], attention: ['warn', '⚑ Needs Attention'], due: ['muted-chip', 'Not Submitted'], overdue: ['no', 'Overdue'],
};
const chip = s => h('span', { class: `chip rep-st ${STATUS[s][0]}` }, STATUS[s][1]);

// ======================= the admin's Reports page =======================
export async function viewReports(ctx) {
  const { store } = ctx;
  const form = reportForm(store.org);
  const today = todayLocal();
  const weekStart = Number.isInteger(store.org && store.org.weekStart) ? store.org.weekStart : 1;
  const head = h('div', { class: 'page-head rep-head' }, h('h1', {}, 'Match Reports'),
    h('a', { class: 'btn', href: '/admin/reports/form' }, 'Report questions'));
  if (!form.enabled) {
    const on = h('button', { class: 'btn primary', type: 'button' }, 'Turn on match reports');
    on.onclick = busy(on, async () => {
      await store.saveOrg({ reportForm: { ...(store.org.reportForm || {}), enabled: true, dueDays: form.dueDays, questions: form.questions } });
      toast('Match reports are on. Umpires are asked after their next game.', 'ok');
      ctx.go('/admin/reports');
    });
    return h('div', { class: 'reports-page' }, head, h('section', { class: 'card narrow left rep-off' },
      h('h2', {}, 'Match Reports Are Off'),
      h('p', {}, 'When they are on, every umpire on a published game is asked to fill in a short report once the game is over. You see who has sent theirs, and every answer in one table.'),
      h('p', { class: 'muted' }, `They start with ${form.questions.length} questions (attendance, times, play status, scores, result, who won, incidents and comments). Change, remove or add questions any time.`),
      h('p', { class: 'row-gap' }, on, h('a', { class: 'btn', href: '/admin/reports/form' }, 'See the questions'))));
  }

  const [rounds, byRound, umpires] = await Promise.all([store.listRounds(), store.gamesByRound(), store.listUmpires()]);
  const lines = appointedUmpires({ rounds, gamesByRound: byRound, allocOf: publishedAllocFor });
  const weeks = reportWeeks(lines, today, weekStart);
  if (!weeks.length) {
    return h('div', { class: 'reports-page' }, head, h('section', { class: 'card' }, h('h2', {}, 'No Finished Games Yet'),
      h('p', { class: 'muted' }, 'Reports show here, a week at a time, once a published round has been played.')));
  }
  if (!weeks.includes(ui.week)) ui.week = weeks[0];
  const uBy = new Map(umpires.map(u => [String(u.pid), u]));
  const root = h('div', { class: 'reports-page' });
  const cache = new Map();                              // each week's reports, read once while the page is open
  const reportsOf = async wk => {
    if (!cache.has(wk)) {
      try { cache.set(wk, { list: await store.listReports(wk, addDays(wk, 6)), missing: false }); }
      catch (e) { if (/match_reports|does not exist|schema cache/i.test(String(e.message))) cache.set(wk, { list: [], missing: true }); else throw e; }
    }
    return cache.get(wk);
  };
  ctx.reportsReload = () => { cache.clear(); return draw(); };
  async function draw() {
    const { list: reports, missing: tableMissing } = await reportsOf(ui.week);
    const repOf = new Map(reports.map(r => [reportKey(r.gameId, r.pid), r]));
    const week = lines.filter(l => inWeek(l, ui.week, weekStart)).map(l => {
      const u = uBy.get(l.pid) || null;
      const rep = repOf.get(reportKey(l.g.id, l.pid)) || null;
      const comp = compKeyOf(l.g);
      return { ...l, u, rep, comp, name: (u && (u.name || fullName(u.firstName, u.lastName))) || l.name || 'Unknown umpire', status: statusOf(rep, l.g, form, today),
        kind: l.player ? 'Player umpire' : u && membershipOf(u) === 'member' ? 'Member' : 'Non-member' };
    }).sort((a, b) => firstDayOf(a.g).localeCompare(firstDayOf(b.g)) || gradeShort(a.g.grade).localeCompare(gradeShort(b.g.grade), undefined, { numeric: true })
      || gameTitle(a.g).localeCompare(gameTitle(b.g)) || compareMembers(a.u || { name: a.name }, b.u || { name: b.name }));
    const comps = [...new Set(week.map(x => x.comp))].sort((a, b) => COMPS.findIndex(c => c.key === a) - COMPS.findIndex(c => c.key === b));
    if (ui.comp && !comps.includes(ui.comp)) ui.comp = '';
    const inComp = week.filter(x => !ui.comp || x.comp === ui.comp);
    const match = (x, s) => s === 'all' ? true : s === 'sent' ? !!x.rep : s === 'missing' ? !x.rep : x.status === 'attention';
    const count = s => inComp.filter(x => match(x, s)).length;
    const shown = inComp.filter(x => match(x, ui.status));
    const nSent = count('sent'), nAll = count('all');
    keepUi();
    const redraw = () => { keepUi(); root.classList.add('busy'); return draw().catch(e => toast(e.message || String(e), 'err')).finally(() => root.classList.remove('busy')); };

    const i = weeks.indexOf(ui.week);
    const nav = h('div', { class: 'rep-week' },
      h('button', { type: 'button', class: 'btn rep-arrow', 'aria-label': 'Earlier week', disabled: i >= weeks.length - 1, onclick: () => { ui.week = weeks[i + 1]; redraw(); } }, '\u2039'),
      h('div', { class: 'rep-week-label' }, h('span', { class: 'muted small' }, i === 0 ? 'Latest Week' : 'Week'), h('strong', {}, weekLabel(ui.week))),
      h('button', { type: 'button', class: 'btn rep-arrow', 'aria-label': 'Later week', disabled: i <= 0, onclick: () => { ui.week = weeks[i - 1]; redraw(); } }, '\u203a'));
    const toggle = h('div', { class: 'rep-toggle', role: 'group', 'aria-label': 'View' },
      [['summary', 'Summary'], ['detail', 'Detail']].map(([k, t]) => h('button', { type: 'button', class: ui.mode === k ? 'on' : '', 'aria-pressed': String(ui.mode === k),
        onclick: () => { if (ui.mode !== k) { ui.mode = k; redraw(); } } }, t)));
    const pill = (on, label, fn) => h('button', { type: 'button', class: 'rep-pill' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: fn }, label);
    const compPills = comps.length > 1 && h('div', { class: 'rep-pills' },
      pill(!ui.comp, 'All Competitions', () => { ui.comp = ''; redraw(); }),
      comps.map(c => pill(ui.comp === c, compLabel(c), () => { ui.comp = c; redraw(); })));
    const statusPills = h('div', { class: 'rep-pills' },
      [['all', 'All'], ['sent', 'Submitted'], ['missing', 'Not Submitted'], ['attention', 'Needs Attention']].map(([k, t]) => pill(ui.status === k, `${t} ${count(k)}`, () => { ui.status = k; redraw(); })));

    const missingEmails = [...new Set(inComp.filter(x => !x.rep && x.u && x.u.email).map(x => x.u.email))];
    const mailBtn = missingEmails.length > 0 && h('a', { class: 'btn', href: `mailto:?bcc=${encodeURIComponent(missingEmails.join(','))}&subject=${encodeURIComponent('Match report reminder')}&body=${encodeURIComponent('Hi,\n\nPlease fill in your match report in Third Umpire (My Appointments).\n\nThanks')}` }, `Email ${missingEmails.length} not submitted`);
    const cols = detailColumns(form, reports);
    const csvBtn = h('button', { class: 'btn', type: 'button', onclick: () => downloadCsv(shown, cols, ui.week) }, 'Download CSV');
    const progress = h('div', { class: 'rep-progress' }, h('div', { class: 'pbar', 'aria-hidden': 'true' }, h('span', { style: `width:${nAll ? Math.round(100 * nSent / nAll) : 0}%` })),
      h('span', {}, h('strong', {}, `${nSent} of ${nAll}`), ' Reports Submitted', h('span', { class: 'muted' }, ` \u00b7 ${new Set(inComp.map(x => x.g.id)).size} Games \u00b7 ${form.dueDays == null ? 'no due date' : `due ${dueText(form).toLowerCase()}`}`)));

    const body = !shown.length ? h('p', { class: 'muted rep-none' }, 'Nothing to show for this filter.')
      : ui.mode === 'detail' ? detailTable(shown, cols) : summaryList(ctx, shown, form, today);
    setChildren(root, head,
      tableMissing && h('p', { class: 'notice warn' }, 'The reports table is not set up in the database yet (migration 0011), so no reports can be sent or shown. Until then this shows who was appointed.'),
      h('div', { class: 'rep-bar' }, nav, toggle),
      h('div', { class: 'rep-filters' }, compPills, statusPills),
      h('div', { class: 'card rep-card' + (ui.mode === 'detail' ? ' wide' : '') }, h('div', { class: 'rep-card-head' }, progress, h('div', { class: 'row-gap' }, mailBtn, csvBtn)), body));
  }
  await draw();
  return root;
}

function summaryList(ctx, rows, form, today) {
  return h('ul', { class: 'plain rep-list' }, rows.map(x => h('li', {},
    h('button', { type: 'button', class: 'rep-row', onclick: () => showReport(ctx, x, form, today) },
      h('span', { class: 'rep-who' }, h('strong', {}, x.name), h('span', { class: 'muted small' }, `${gradeShort(x.g.grade)} · ${gameTitle(x.g)}`),
        h('span', { class: 'muted small' }, `${dates(x.g)} · ${venue(x.g)}${x.player ? ' · Player umpire' : ''}`)),
      h('span', { class: 'rep-state' }, chip(x.status), h('span', { class: 'muted small' }, x.rep ? fmtWhen(x.rep.updatedAt || x.rep.submittedAt) : dueDate(x.g, form) ? `Due ${fmtDay(dueDate(x.g, form))}` : 'No due date'))))));
}

function showReport(ctx, x, form, today) {
  const qs = x.rep ? (x.rep.questions && x.rep.questions.length ? x.rep.questions : form.questions) : [];
  const facts = h('dl', { class: 'rep-facts' },
    [['Game', `${gradeShort(x.g.grade)} · ${gameTitle(x.g)}`], ['Date', dates(x.g)], ['Venue', venue(x.g)], ['Umpire', `${x.name} · ${x.kind}`],
      ['Partner', x.partners.join(', ') || '—']].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
  const answers = x.rep
    ? h('dl', { class: 'rep-answers' }, qs.filter(q => !isHidden(q, x.rep.answers, qs, x.g)).map(q => {
      const ls = answerLines(q, x.rep.answers, x.g);
      return [h('dt', {}, q.label), h('dd', {}, ls.length ? ls.map(t => h('div', {}, t)) : h('span', { class: 'muted' }, '—'))];
    }))
    : h('p', { class: 'muted' }, isOverdue(x.g, form, today) ? `Not submitted. It was due ${fmtDay(dueDate(x.g, form))}.` : dueDate(x.g, form) ? `Not submitted yet. Due ${fmtDay(dueDate(x.g, form))}.` : 'Not submitted yet.');
  const pop = popup('rep-view', x.name, chip(x.status), facts, answers,
    x.rep && h('p', { class: 'muted small' }, `Sent ${fmtWhen(x.rep.submittedAt)}${x.rep.updatedAt && x.rep.updatedAt !== x.rep.submittedAt ? ` · changed ${fmtWhen(x.rep.updatedAt)}` : ''}`),
    x.rep && h('div', { class: 'modal-actions' }, (() => {
      const b = h('button', { type: 'button', class: 'btn danger' }, 'Remove report');
      b.onclick = busy(b, async () => {
        if (!await ask(`Remove ${x.name}'s report?\n\nThey can fill it in again from My Appointments.`, { ok: 'Remove', danger: true })) return;
        await ctx.store.deleteReport(x.g.id, x.pid);
        pop.close(); toast('Report removed', 'ok'); if (ctx.reportsReload) await ctx.reportsReload();
      });
      return b;
    })()));
}

const APPT_COLS = ['Umpire', 'Report', 'Competition', 'Grade', 'Game', 'Date', 'Venue', 'Player Umpire', 'Partner'];
const apptCells = x => [x.name, x.rep ? `${STATUS[x.status][1].replace(/^\W+\s/, '')} ${fmtWhen(x.rep.submittedAt)}` : STATUS[x.status][1],
  compLabel(x.comp), x.g.grade || '', gameTitle(x.g), dates(x.g), venue(x.g), x.player ? 'Yes' : 'No', x.partners.join(', ') || '—'];
function detailTable(rows, cols) {
  return h('div', { class: 'rep-scroll' }, h('table', { class: 'rep-table' },
    h('thead', {}, h('tr', {}, APPT_COLS.map((c, i) => h('th', { class: i === 0 ? 'stick' : '' }, c)), cols.map(q => h('th', { class: 'ans' }, q.label)))),
    h('tbody', {}, rows.map(x => h('tr', { class: x.rep ? '' : 'not-sent' },
      h('td', { class: 'stick' }, h('strong', {}, x.name), h('div', { class: 'muted small' }, x.kind)),
      h('td', {}, chip(x.status), x.rep && h('div', { class: 'muted small' }, fmtWhen(x.rep.submittedAt))),
      h('td', {}, compLabel(x.comp)), h('td', { class: 'nowrap' }, gradeShort(x.g.grade)), h('td', { class: 'wide' }, gameTitle(x.g)), h('td', { class: 'nowrap' }, (x.g.days || []).map(d => h('div', {}, fmtDay(d.date)))),
      h('td', {}, venue(x.g)), h('td', {}, x.player ? 'Yes' : 'No'), h('td', { class: 'nowrap' }, x.partners.join(', ') || '—'),
      cols.map(q => {
        if (!x.rep) return h('td', { class: 'ans muted' }, '—');
        const qs = x.rep.questions || cols;
        if (!qs.some(y => y.id === q.id) && !(q.id in (x.rep.answers || {}))) return h('td', { class: 'ans muted' }, '—');
        const ls = isHidden(q, x.rep.answers, qs, x.g) ? [] : answerLines(q, x.rep.answers, x.g);
        return h('td', { class: 'ans' + (q.type === 'longtext' || q.detail ? ' long' : '') + (q.type === 'yesno' && q.detail && ls[0] === 'Yes' ? ' flag' : '') }, ls.length ? ls.map(t => h('div', {}, t)) : h('span', { class: 'muted' }, '—'));
      }))))));
}
function downloadCsv(rows, cols, week) {
  const head = [...APPT_COLS, ...cols.map(q => q.label)];
  const body = rows.map(x => [...apptCells(x), ...cols.map(q => x.rep && !isHidden(q, x.rep.answers, x.rep.questions || cols, x.g) ? answerLines(q, x.rep.answers, x.g).join('; ') : '')]);
  const blob = new Blob(['﻿' + csvOf([head, ...body])], { type: 'text/csv;charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `match-reports-${week}.csv` });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ======================= the questions (admin) =======================
const qSub = q => [typeLabel(q.type) === q.label ? '' : typeLabel(q.type), q.perDay && 'Each Day', q.perTeam && 'Each Team', q.required && 'Required', q.type === 'choice' && `${(q.options || []).length} choices`, q.type === 'choice' && Object.keys(q.optionFormats || {}).length > 0 && 'Some Depend on the Game', q.type === 'yesno' && q.detail && 'Asks for Details on Yes', conditionOf(q) && 'Depends on an Answer', q.noPlay && !['attended', 'playStatus'].includes(q.bank) && 'Asked When Abandoned']
  .filter(Boolean).join(' · ');
export async function viewReportForm(ctx) {
  const { store } = ctx;
  let form = reportForm(store.org);
  const root = h('div', { class: 'reports-page rep-form-page' });
  const save = async (next, msg = 'Saved') => {
    const prev = form;
    form = next;
    draw();
    try {
      await store.saveOrg({ reportForm: { enabled: form.enabled, dueDays: form.dueDays, questions: form.questions.map(cleanQuestion) } });
      toast(msg, 'ok');
    } catch (e) { form = prev; draw(); toast(e.message || 'Could not save that. Please try again.', 'err'); }
  };
  const setQs = (qs, msg) => save({ ...form, questions: qs }, msg);
  function draw() {
    const qs = form.questions;
    const unused = QUESTION_BANK.filter(b => !qs.some(q => q.bank === b.id));
    const move = (i, d) => { const n = [...qs]; [n[i], n[i + d]] = [n[i + d], n[i]]; setQs(n, 'Order saved'); };
    const enabled = h('input', { type: 'checkbox', checked: form.enabled, onchange: e => save({ ...form, enabled: e.target.checked }, e.target.checked ? 'Match reports are on' : 'Match reports are off') });
    const due = h('select', { 'aria-label': 'Reports due', onchange: e => save({ ...form, dueDays: e.target.value === 'none' ? null : Number(e.target.value) }) },
      [0, 1, 2, 3, 5, 7, null].map(n => h('option', { value: n == null ? 'none' : String(n), selected: n === form.dueDays }, dueText({ dueDays: n }))));
    setChildren(root,
      h('div', { class: 'page-head' }, h('div', {}, h('a', { href: '/admin/reports', class: 'small' }, '‹ Match Reports'), h('h1', {}, 'Report Questions'))),
      h('section', { class: 'card rep-settings' },
        h('label', { class: 'rep-switch' }, enabled, h('span', {}, h('strong', {}, 'Ask Umpires for Match Reports'), h('span', { class: 'muted small' }, 'Every umpire on a published game, once it is over'))),
        h('label', { class: 'rep-due-set' }, h('span', {}, 'Due'), due),
        h('div', { class: 'rep-preview-btns' }, h('span', { class: 'small muted' }, 'Preview as an umpire'),
          h('a', { class: 'btn small', href: '/admin/reports/form/preview/1' }, 'One-day game'), h('a', { class: 'btn small', href: '/admin/reports/form/preview/2' }, 'Two-day game'))),
      h('section', { class: 'card' },
        h('div', { class: 'row-between' }, h('h2', {}, `Questions on the Form · ${qs.length}`),
          h('button', { class: 'btn primary', type: 'button', onclick: () => editQuestion(null) }, 'Add your own question')),
        h('p', { class: 'muted small' }, 'Grade, game, venue, date, player umpire and partner come from the appointment, so they are never asked.'),
        qs.length ? h('ol', { class: 'plain rep-qs' }, qs.map((q, i) => h('li', { class: 'rep-q' },
          h('span', { class: 'rep-q-n' }, String(i + 1)),
          h('div', { class: 'rep-q-text' }, h('strong', {}, q.label), h('span', { class: 'muted small' }, qSub(q)), q.bank ? null : h('span', { class: 'chip new' }, 'Your Own')),
          h('div', { class: 'rep-q-tools' },
            h('button', { type: 'button', class: 'btn small icon', 'aria-label': `Move ${q.label} up`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
            h('button', { type: 'button', class: 'btn small icon', 'aria-label': `Move ${q.label} down`, disabled: i === qs.length - 1, onclick: () => move(i, 1) }, '↓'),
            h('button', { type: 'button', class: 'btn small', onclick: () => editQuestion(q) }, 'Edit'),
            h('button', { type: 'button', class: 'btn small danger', onclick: async () => {
              if (!await ask(`Remove "${q.label}" from the form?${q.bank ? '\n\nIt stays in the question bank, so you can add it back.' : ''}`, { ok: 'Remove', danger: true })) return;
              setQs(qs.filter(x => x.id !== q.id), 'Question removed');
            } }, 'Remove'))))) : h('p', { class: 'muted' }, 'No questions yet. Add some from the question bank below, or write your own.')),
      h('section', { class: 'card' },
        h('h2', {}, 'Question Bank'),
        h('p', { class: 'muted small' }, 'Ready-made questions. Add one and it goes to the end of the form; you can edit it there.'),
        unused.length ? h('ul', { class: 'plain rep-qs bank' }, unused.map(b => h('li', { class: 'rep-q' },
          h('div', { class: 'rep-q-text' }, h('strong', {}, b.label), h('span', { class: 'muted small' }, qSub(b))),
          h('div', { class: 'rep-q-tools' }, h('button', { type: 'button', class: 'btn small', onclick: () => setQs([...qs, bankQuestion(b.id)], `Added "${b.label}"`) }, 'Add'))))) :
          h('p', { class: 'muted' }, 'Every question in the bank is on the form.'),
        qs.length === 0 && h('button', { class: 'btn', type: 'button', onclick: () => setQs(DEFAULT_QUESTIONS(), 'Questions added') }, 'Use the standard questions')));
  }

  function editQuestion(orig) {
    const q = orig ? structuredClone(orig) : { id: newQuestionId(form.questions.map(x => x.id)), label: '', type: 'text' };
    const fromBank = !!q.bank;
    const label = h('input', { type: 'text', value: q.label, required: true, maxlength: 80, 'aria-label': 'Question' });
    const help = h('input', { type: 'text', value: q.help || '', maxlength: 140, placeholder: 'Optional' });
    const type = h('select', { disabled: fromBank }, REPORT_TYPES.map(([k, t]) => h('option', { value: k, selected: k === q.type }, t)));
    // Choices: one row each, with the games it is offered for (Outright win: two-day games only).
    const choiceRows = h('div', { class: 'rep-choices' });
    const choiceRow = (text = '', fmt = '') => {
      const row = h('div', { class: 'rep-choice' },
        h('input', { type: 'text', value: text, maxlength: 60, 'aria-label': 'Choice', class: 'c-text' }),
        h('select', { 'aria-label': 'Offered for', class: 'c-fmt' }, GAME_FORMATS.map(([k, t]) => h('option', { value: k, selected: k === fmt }, t))),
        h('button', { type: 'button', class: 'btn small icon danger', 'aria-label': 'Remove this choice', onclick: () => row.remove() }, '\u00d7'));
      return row;
    };
    for (const o of (q.options || [])) choiceRows.append(choiceRow(o, (q.optionFormats || {})[o] || ''));
    if (!(q.options || []).length) choiceRows.append(choiceRow(), choiceRow());
    const addChoice = h('button', { type: 'button', class: 'btn small', onclick: () => { const r = choiceRow(); choiceRows.append(r); r.querySelector('input').focus(); } }, 'Add a choice');
    const readChoices = () => [...choiceRows.querySelectorAll('.rep-choice')].map(r => [r.querySelector('.c-text').value.trim(), r.querySelector('.c-fmt').value]).filter(([t]) => t);
    const detail = h('input', { type: 'text', value: q.detail || '', maxlength: 80, placeholder: 'For example: Describe what happened' });
    const req = h('input', { type: 'checkbox', checked: !!q.required });
    const perDay = h('input', { type: 'checkbox', checked: !!q.perDay });
    const perTeam = h('input', { type: 'checkbox', checked: !!q.perTeam });
    const choiceBox = h('div', { class: 'rep-choice-box' }, h('span', { class: 'rep-lab' }, 'Choices'), h('span', { class: 'muted small' }, 'Pick which games each choice is offered for: all games, two-day games only, or one-day games only.'), choiceRows, h('div', {}, addChoice));
    const detailBox = h('label', {}, 'When the answer is Yes, also ask', detail);
    const teamBox = h('label', { class: 'rep-check' }, perTeam, h('span', {}, 'Ask for Each Team'));
    // When it is asked: always, or only when an earlier question has (or has not) a given answer.
    const builtIn = ['attended', 'playStatus'].includes(q.bank);
    const at = orig ? form.questions.findIndex(x => x.id === q.id) : form.questions.length;
    const sources = form.questions.slice(0, at).filter(x => ['yesno', 'choice', 'team'].includes(x.type));
    const cond = conditionOf(q) || {};
    const condSrc = sources.find(x => x.id === cond.q || x.bank === cond.q);
    const whenQ = h('select', { 'aria-label': 'Asked when' }, h('option', { value: '' }, 'Always'), sources.map(x => h('option', { value: x.id, selected: condSrc && condSrc.id === x.id }, `Depending on: ${x.label}`)));
    const whenNot = h('select', { 'aria-label': 'Is or is not' }, h('option', { value: '' , selected: !cond.not }, 'Asked when the answer is'), h('option', { value: 'not', selected: !!cond.not }, 'Not asked when the answer is'));
    const whenVals = h('div', { class: 'rep-when-vals' });
    const valuesOf = x => x.type === 'yesno' ? [['yes', 'Yes'], ['no', 'No']] : x.type === 'team' ? [['home', 'Home team'], ['away', 'Away team']] : (x.options || []).map(o => [o, o]);
    const drawVals = (keep = []) => {
      const x = sources.find(y => y.id === whenQ.value);
      whenNot.hidden = !x;
      setChildren(whenVals, x ? valuesOf(x).map(([v, t]) => h('label', { class: 'rep-check' }, h('input', { type: 'checkbox', value: v, checked: keep.includes(v) }), h('span', {}, t))) : []);
    };
    whenQ.onchange = () => drawVals([]);
    drawVals(condSrc ? cond.values || [] : []);
    const noPlay = h('input', { type: 'checkbox', checked: !!q.noPlay });
    const whenBox = builtIn ? h('p', { class: 'muted small rep-when' }, 'Attended and Play Status decide which other questions are asked: an umpire who was not there, or a day with no play, skips that day\'s questions. A Play Status choice such as No Play, Washed out or Abandoned, no play counts as no play.')
      : h('div', { class: 'rep-when' }, h('span', { class: 'rep-lab' }, 'When It Is Asked'),
        h('span', { class: 'muted small' }, 'Not asked for a day the umpire wasn\'t there. Not asked for a day with no play unless ticked below.'),
        sources.length ? whenQ : null, whenNot, whenVals,
        h('label', { class: 'rep-check' }, noPlay, h('span', {}, 'Still Ask When Play Was Abandoned')));
    const err = h('p', { class: 'form-err', role: 'alert', hidden: true });
    const sync = () => {
      choiceBox.hidden = type.value !== 'choice'; detailBox.hidden = type.value !== 'yesno'; teamBox.hidden = type.value === 'team';
      if (perDay.checked) perTeam.checked = false;
    };
    perDay.onchange = () => { if (perDay.checked) perTeam.checked = false; };
    perTeam.onchange = () => { if (perTeam.checked) perDay.checked = false; };
    type.onchange = sync; sync();
    const btn = h('button', { class: 'btn primary', type: 'submit' }, orig ? 'Save question' : 'Add question');
    const pop = popup('rep-edit', orig ? 'Edit question' : 'Add your own question',
      h('form', { class: 'rep-edit-form', onsubmit: e => {
        e.preventDefault();
        const ch = readChoices();
        const next = { ...q, label: label.value, help: help.value, type: type.value, options: ch.map(c => c[0]), optionFormats: Object.fromEntries(ch.filter(c => c[1])), detail: detail.value,
          required: req.checked, perDay: perDay.checked, perTeam: perTeam.checked && type.value !== 'team' };
        delete next.hideWhen; delete next.when;
        if (!builtIn) {
          next.noPlay = noPlay.checked;
          const vals = [...whenVals.querySelectorAll('input:checked')].map(i => i.value);
          if (whenQ.value && !vals.length) { err.textContent = 'Tick at least one answer it depends on, or choose Always.'; err.hidden = false; return; }
          if (whenQ.value) next.when = { q: whenQ.value, values: vals, not: whenNot.value === 'not' };
        }
        const problem = questionProblem(next, form.questions);
        if (problem) { err.textContent = problem; err.hidden = false; return; }
        const clean = cleanQuestion(next);
        pop.close();
        setQs(orig ? form.questions.map(x => (x.id === q.id ? clean : x)) : [...form.questions, clean], orig ? 'Question saved' : 'Question added');
      } },
        h('label', {}, 'Question', label),
        h('label', {}, 'Help Text', help),
        h('label', {}, 'Answer Type', type, fromBank && h('span', { class: 'muted small' }, 'Fixed for a question from the bank.')),
        choiceBox, detailBox,
        h('div', { class: 'rep-checks' },
          h('label', { class: 'rep-check' }, req, h('span', {}, 'Required')),
          h('label', { class: 'rep-check' }, perDay, h('span', {}, 'Ask for Each Day', h('span', { class: 'muted small' }, ' (two-day games)'))),
          teamBox),
        whenBox,
        err,
        h('div', { class: 'modal-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => pop.close() }, 'Cancel'), btn)));
    label.focus();
  }
  draw();
  return root;
}

// ======================= the umpire's side =======================
// Every association this person umpires in, read as them: the open one, then any others they are a member of.
async function readers(ctx) {
  const { store, S } = ctx;
  const out = [];
  if (S.umpire && store.org && membershipOf(S.umpire) === 'member') out.push({ id: store.org.id, sv: store, org: store.org, pid: S.umpire.pid });
  try {
    for (const st of (store.listStandings ? await store.listStandings(S.user.email) : [])) {
      if (!st.u || membershipOf(st.u) !== 'member' || out.some(x => x.id === st.orgId) || !store.memberView) continue;
      const sv = store.memberView(st.orgId);
      const org = sv.getOrg ? await sv.getOrg() : null;
      if (org) out.push({ id: st.orgId, sv, org, pid: st.u.pid });
    }
  } catch (e) { console.warn('reports: other associations', e); }
  return out;
}
async function gamesOf(sv) {
  const rounds = (await sv.listRounds()).filter(r => r.published);
  const by = new Map();
  for (const r of rounds) by.set(r.id, await sv.listGames(r.id));
  return { rounds, by };
}

// Reports Due on My Appointments: each played game they have no report for yet, and the ones they sent this past week.
export async function reportsDueSection(ctx) {
  const { S } = ctx;
  const today = todayLocal();
  const cards = [];
  for (const x of await readers(ctx)) {
    const form = reportForm(x.org);
    if (!form.enabled || !x.sv.listMyReports) continue;
    try {
      const { rounds, by } = await gamesOf(x.sv);
      const mine = reportGamesFor(appointedUmpires({ rounds, gamesByRound: by, allocOf: publishedAllocFor }), x.pid, today);
      if (!mine.length) continue;
      const sent = new Map((await x.sv.listMyReports(S.user.email)).map(r => [r.gameId, r]));
      for (const l of mine) {
        const rep = sent.get(l.g.id);
        if (rep && lastDayOf(l.g) < addDays(today, -28)) continue;      // sent and four weeks old: off the list
        const late = !rep && isOverdue(l.g, form, today);
        cards.push(h('li', { class: 'rep-due' + (rep ? ' sent' : ''), 'data-sort': lastDayOf(l.g) },
          h('div', { class: 'row-between' }, h('span', { class: 'muted small' }, `${dates(l.g)} · ${gradeShort(l.g.grade)}${x.id !== (ctx.store.org && ctx.store.org.id) ? ' · ' + x.org.name : ''}`),
            rep ? h('span', { class: 'chip ok' }, '✓ Submitted') : h('span', { class: 'chip ' + (late ? 'no' : 'warn') }, late ? 'Overdue' : dueDate(l.g, form) ? `Due ${fmtDay(dueDate(l.g, form))}` : 'Report Due')),
          h('strong', { class: 'rep-due-title' }, gameTitle(l.g)),
          h('span', { class: 'muted small' }, venue(l.g), l.partners.length ? ` · With ${l.partners.join(', ')}` : ''),
          h('a', { class: 'btn ' + (rep ? '' : 'primary') + ' rep-due-go', href: `/report/${encodeURIComponent(x.id)}/${encodeURIComponent(l.r.id)}/${encodeURIComponent(l.g.id)}` },
            rep ? 'Edit my report' : 'Fill in report')));
      }
    } catch (e) { console.warn('reports due', x.id, e); }
  }
  if (!cards.length) return null;
  cards.sort((a, b) => (a.classList.contains('sent') - b.classList.contains('sent')) || b.dataset.sort.localeCompare(a.dataset.sort));
  return h('section', { class: 'rep-due-sec' }, h('h2', { class: 'page-h' }, 'Match Reports'), h('ul', { class: 'plain rep-due-list' }, cards));
}

// The report form for one game.
export async function viewUmpireReport(ctx, orgId, roundId, gameId) {
  const { store, S } = ctx;
  const x = (await readers(ctx)).find(r => r.id === orgId);
  const back = h('a', { href: '/appointments', class: 'small' }, '‹ My Appointments');
  const nope = msg => h('div', { class: 'narrow-page' }, back, h('section', { class: 'card' }, h('h2', {}, 'Match Report'), h('p', { class: 'muted' }, msg)));
  if (!x) return nope('You are not a member of that association.');
  const form = reportForm(x.org);
  if (!form.enabled) return nope('This association is not asking for match reports.');
  const round = (await x.sv.listRounds()).find(r => r.id === roundId && r.published);
  const g = round && (await x.sv.listGames(round.id)).find(y => y.id === gameId);
  const line = g && appointedUmpires({ rounds: [round], gamesByRound: new Map([[round.id, [g]]]), allocOf: publishedAllocFor }).find(l => String(l.pid) === String(x.pid));
  if (!line) return nope('This game is not one of yours.');
  const today = todayLocal();
  if (lastDayOf(g) > today) return nope(`You can fill in this report once the game has been played (${fmtDay(lastDayOf(g))}).`);
  const had = (await x.sv.listMyReports(S.user.email)).find(r => r.gameId === g.id) || null;
  return renderReport(ctx, { x, orgId, form, round, g, line, had, today, back });
}

// The admin's preview of the form, as an umpire sees it for a one-day or a two-day game. Nothing is saved.
export async function viewReportPreview(ctx, days) {
  const form = reportForm(ctx.store.org);
  const two = String(days) === '2';
  const d = n => addDays(todayLocal(), -n);
  const g = { id: 'preview', grade: 'Senior B1', home: { name: 'Hillcrest' }, away: { name: 'Stonegate' }, ground: 'Sample Oval', matchType: two ? 'Two Day' : 'One Day',
    days: two ? [{ day: 1, date: d(8) }, { day: 2, date: d(7) }] : [{ day: 1, date: d(7) }] };
  const back = h('a', { href: '/admin/reports/form', class: 'small' }, '‹ Report Questions');
  return renderReport(ctx, { x: { id: ctx.store.org.id, org: ctx.store.org, pid: 'preview' }, orgId: 'preview', form, round: { id: 'preview' }, g, line: { partners: ['Sam Rivers'], player: false }, had: null, today: todayLocal(), back, preview: two ? 'two' : 'one' });
}

function renderReport(ctx, { x, orgId, form, round, g, line, had, today, back, preview }) {
  const { store, S } = ctx;
  const gameId = g.id;
  const qs = form.questions;                          // a sent report can always be edited, against today's questions
  const DRAFT = `tu-report-draft:${orgId}:${gameId}:${x.pid}`;
  let answers = structuredClone((had && had.answers) || {});
  if (!preview) try { const d = JSON.parse(localStorage.getItem(DRAFT) || 'null'); if (d) answers = { ...answers, ...d }; } catch { /* none */ }
  const keep = () => { if (preview) return; try { localStorage.setItem(DRAFT, JSON.stringify(answers)); } catch { /* full or private */ } };

  const head = h('section', { class: 'card rep-game' },
    h('div', { class: 'muted small' }, `${dates(g)} · ${gradeShort(g.grade)}${x.id !== (store.org && store.org.id) ? ' · ' + x.org.name : ''}`),
    h('h1', {}, gameTitle(g)),
    h('div', { class: 'muted small' }, venue(g), line.partners.length ? ` · With ${line.partners.join(', ')}` : '', line.player ? ' · Player umpire game' : ''),
    preview && h('div', { class: 'small rep-game-due' }, h('span', { class: 'chip new' }, 'Preview'), h('span', { class: 'muted' }, ' This is how umpires see the form for a ' + (preview === 'two' ? 'two-day' : 'one-day') + ' game. Nothing is saved.')),
    !preview && h('div', { class: 'small rep-game-due' }, had ? h('span', { class: 'chip ok' }, `✓ Sent ${fmtWhen(had.updatedAt || had.submittedAt)}`) : null,
      had ? h('span', { class: 'muted' }, ' You can edit it and save again at any time.')
        : isOverdue(g, form, today) ? h('span', { class: 'chip no' }, `Overdue: it was due ${fmtDay(dueDate(g, form))}. Please send it now.`)
        : dueDate(g, form) ? h('span', { class: 'muted' }, ` Due ${fmtDay(dueDate(g, form))}.`) : null));

  const list = h('div', { class: 'rep-questions' });
  const err = h('div', { class: 'notice err rep-missing', role: 'alert', hidden: true });
  const set = (q, part, v, redraw = false) => {
    if (part) answers[q.id] = { ...(answers[q.id] && typeof answers[q.id] === 'object' ? answers[q.id] : {}), [part]: v };
    else answers[q.id] = v;
    keep();
    if (redraw) drawQs();
    if (!err.hidden) showMissing(false);
  };
  const get = (q, part) => { const v = answers[q.id]; return part ? (v && typeof v === 'object' ? v[part] : undefined) : v; };
  // Each kind of answer, for one part (a day or a team) or the whole question.
  const control = (q, part, name) => {
    const v = get(q, part);
    const choose = (opts, cls = '') => h('div', { class: 'rep-opts ' + cls, role: 'group', 'aria-label': name },
      opts.map(([val, text]) => h('button', { type: 'button', class: 'rep-opt' + (v === val ? ' on' : ''), 'aria-pressed': String(v === val),
        onclick: () => set(q, part, v === val && !q.required ? undefined : val, true) }, text)));
    switch (q.type) {
      case 'yesno': return choose([['yes', 'Yes'], ['no', 'No']], 'two');
      case 'choice': return choose(optionsFor(q, g).map(o => [o, o]));
      case 'team': return choose([['home', (g.home && g.home.name) || 'Home'], ['away', (g.away && g.away.name) || 'Away']], 'two');
      case 'rating': return h('div', {}, choose([1, 2, 3, 4, 5].map(n => [String(n), String(n)]), 'five'), h('div', { class: 'rep-scale muted small' }, h('span', {}, 'Poor'), h('span', {}, 'Excellent')));
      case 'time': {
        const t = { ...(v || {}) };
        const inp = k => h('input', { type: 'time', value: t[k] || '', 'aria-label': `${name}: ${k === 'start' ? 'start' : 'end'} time`, oninput: e => { t[k] = e.target.value; set(q, part, { ...t }); } });
        return h('div', { class: 'rep-two' }, h('label', {}, h('span', { class: 'small muted' }, 'Start Time'), inp('start')), h('label', {}, h('span', { class: 'small muted' }, 'End Time'), inp('end')));
      }
      case 'score': {
        const s = { ...(v || {}) };
        const two = isTwoDay(g);
        const innings = (key, title) => {
          const o = key ? { ...(s[key] || {}) } : s;
          const upd = () => { if (key) s[key] = { ...o }; set(q, part, { ...s }); };
          const inp = (k, t) => h('label', {}, h('span', { class: 'small muted' }, t), h('input', { type: 'text', inputmode: k === 'overs' ? 'decimal' : 'numeric', value: o[k] ?? '',
            'aria-label': `${name}${title ? ', ' + title : ''}: ${t}`, oninput: e => { o[k] = e.target.value.trim(); upd(); } }));
          const dec = h('input', { type: 'checkbox', checked: !!o.declared, onchange: e => { o.declared = e.target.checked; upd(); } });
          return h('div', { class: 'rep-innings' }, title && h('div', { class: 'rep-part-label' }, title),
            h('div', { class: 'rep-three' }, inp('runs', 'Runs'), inp('wickets', 'Wickets'), inp('overs', 'Overs')),
            h('label', { class: 'rep-check small' }, dec, h('span', {}, 'Declared')));
        };
        return two ? h('div', {}, innings(null, '1st Innings'), innings('second', '2nd Innings (if batted)')) : innings(null, '');
      }
      case 'number': return h('input', { type: 'number', inputmode: 'numeric', min: 0, value: v ?? '', class: 'rep-num', 'aria-label': name, oninput: e => set(q, part, e.target.value) });
      case 'longtext': return h('textarea', { rows: 3, 'aria-label': name, oninput: e => set(q, part, e.target.value) }, v || '');
      default: return h('input', { type: 'text', value: v || '', 'aria-label': name, oninput: e => set(q, part, e.target.value) });
    }
  };
  function drawQs() {
    let n = 0;
    setChildren(list, qs.map(q => [q, shownParts(q, g, answers, qs)]).filter(([, parts]) => parts !== false).map(([q, parts]) => {
      n++;
      const yes = q.type === 'yesno' && q.detail && (parts ? parts.some(p => get(q, p.key) === 'yes') : get(q) === 'yes');
      return h('fieldset', { class: 'card rep-qbox', 'data-q': q.id },
        h('legend', {}, `${n}. ${q.label}`, q.required && h('span', { class: 'req', 'aria-label': 'required' }, ' *')),
        q.help && h('p', { class: 'muted small' }, q.help),
        parts ? parts.map(p => h('div', { class: 'rep-part' }, h('div', { class: 'rep-part-label' }, p.label, p.sub && h('span', { class: 'muted' }, ` · ${p.sub}`)), control(q, p.key, `${q.label}, ${p.label}`)))
          : control(q, null, q.label),
        yes && h('label', { class: 'rep-detail' }, h('span', {}, q.detail, h('span', { class: 'req' }, ' *')),
          h('textarea', { rows: 3, oninput: e => { answers[q.id + '__detail'] = e.target.value; keep(); } }, answers[q.id + '__detail'] || '')));
    }));
  }
  // What is still to answer: shown when they try to send, then kept up to date (and gone) as they answer.
  function showMissing(scroll) {
    const miss = missingAnswers({ ...form, questions: qs }, g, answers);
    err.hidden = !miss.length;
    if (miss.length) setChildren(err, h('strong', {}, 'Still to answer: '), miss.slice(0, 6).join(', '), miss.length > 6 ? ` and ${miss.length - 6} more` : '');
    if (miss.length && scroll) err.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return miss.length;
  }
  list.addEventListener('input', () => { if (!err.hidden) showMissing(false); });
  drawQs();
  const clear = h('button', { class: 'btn wide', type: 'button' }, 'Clear all');
  clear.onclick = async () => {
    if (!await ask('This removes every answer on this form. Your sent report is not changed until you save.', { ok: 'Clear all', danger: true, title: 'Clear all answers?' })) return;
    answers = {}; keep(); try { localStorage.removeItem(DRAFT); } catch { /* fine */ }
    err.hidden = true; drawQs(); window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const send = h('button', { class: 'btn primary wide', type: 'button' }, preview ? 'Submit report (preview only)' : had ? 'Save changes' : 'Submit report');
  if (preview) { send.onclick = () => { showMissing(true); toast('Preview only. Nothing was sent.'); }; }
  else send.onclick = busy(send, async () => {
    if (showMissing(true)) return;
    const clean = Object.fromEntries(Object.entries(askedAnswers(qs, g, answers)).filter(([, v]) => v !== undefined && v !== ''));
    await x.sv.saveReport({
      gameId: g.id, roundId: round.id, pid: x.pid, email: S.user.email, name: (S.umpire && S.umpire.name) || '',
      date: lastDayOf(g), answers: clean, questions: qs.map(cleanQuestion),
      game: { grade: g.grade, home: g.home && g.home.name, away: g.away && g.away.name, ground: g.ground || '', days: (g.days || []).map(d => d.date) },
      submittedAt: had ? had.submittedAt : new Date().toISOString(),
    });
    try { localStorage.removeItem(DRAFT); } catch { /* fine */ }
    toast(had ? 'Report updated' : 'Report sent. Thank you!', 'ok');
    ctx.go('/appointments');
  });
  return h('div', { class: 'narrow-page rep-fill' }, back, head, list, err,
    h('div', { class: 'savebar rep-send' }, send, clear, h('p', { class: 'muted small' }, preview ? 'Preview: nothing is saved or sent.' : 'Your answers are kept on this device until you send them.')));
}

