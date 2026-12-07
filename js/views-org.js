// Screens about associations: choosing one, creating one, and its settings.
// Every association has its own umpires, officers, fixtures and allocations.

import { h, toast, busy, copyText, setChildren, todayLocal, ask, popup, pageHead, sectionHead } from './ui.js';
import { syncFixtures } from './rounds.js';
import { fixtureApi, fetchSeasons, fetchCompetitions } from './fixtures.js';
import { playerUmpireAllowed } from './player-umpire.js';
import { emailKey, joinSettings, JOIN_FIELDS, JOIN_LEVELS, QUESTION_TYPES, customQuestions, COMPS, DEFAULT_GROUPS, guessGroup, groupKeyOf, suggestGroupName, suggestUmpires, suggestGroups, compareGrades, gradeShort } from './logic.js';
import { applyOrg } from './org-setup.js';
import { isAppMode, ICONS } from './app-shell.js';
import { viewReportForm } from './views-reports.js';
import { reportForm, TIME_ZONES, orgZone } from './reports.js';
import { PERMS, PERM_KEYS, permLabels, isFullAdmin, can } from './perms.js';

// Used when the tool's owner sets up an association; it then edits its own list in Settings.
export const DEFAULT_TYPES = [
  { name: 'Ordinary member', fee: 0 },
  { name: 'Junior member', fee: 0 },
  { name: 'Life member', fee: 0 },
];
export const membershipTypes = org => ((org && org.membership && org.membership.types) || []).filter(t => t.name);
export const feeFor = (org, type) => { const t = membershipTypes(org).find(x => x.name === type); return t ? t.fee : null; };
// Membership renews on the same day every year, so only a day and month are stored, as 'MM-DD'.
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const daysInMonth = m => [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][(Number(m) || 1) - 1];
export function renewalOf(org) {
  const m = (org && org.membership) || {};
  if (m.renewalDay) return m.renewalDay;
  return m.renewalDate ? m.renewalDate.slice(5, 10) : '';       // an older association stored a full date
}
export function renewalText(org) {
  const v = renewalOf(org);
  const [mm, dd] = v.split('-').map(Number);
  return mm && dd ? `${dd} ${MONTHS[mm - 1]} each year` : '';
}
export const money = v => (v || v === 0 ? `$${Number(v).toFixed(2).replace(/\.00$/, '')}` : '');

// A PlayHQ page link or the bare id -> the organisation id.
export function playhqIdFrom(text) {
  const m = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(text || '');
  return m ? m[0].toLowerCase() : '';
}

// The id format for a new association, for whoever sets one up.
// 'Parramatta District Cricket Association' -> 'parramatta-district-cricket-association-x7k2'
export function orgIdFrom(name, rand = Math.random) {
  const slug = (name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'association';
  return `${slug}-${Math.floor(rand() * 36 ** 4).toString(36).padStart(4, '0')}`;
}

export const joinLink = id => `${location.origin}/join/${id}`;


// Officers only: name, PlayHQ organisation, who the officers are, and the link umpires join with.
export async function viewOrgSettings(ctx, section) {
  const { store, S } = ctx;
  const wrap = h('div');
  const draw = async () => setChildren(wrap, await build());
  // Save buttons are greyed out until something changes, and read "Saved" after saving.
  const saved = new Set();
  let bgSync = null;                                           // the background PlayHQ update, if one is running
  const saveButton = (form, btn, key) => {
    const label = btn.textContent;
    btn.disabled = true;
    if (saved.has(key)) btn.textContent = 'Saved';
    const changed = () => { btn.disabled = false; btn.textContent = label; };
    form.addEventListener('input', changed);
    form.addEventListener('change', changed);
    form.addEventListener('click', e => { if (e.target.closest('button[type=button]')) changed(); });   // Add / Remove
    return form;
  };

  // Membership: when it falls due, and the types an association offers, each with its own fee.
  // Not shown for now: membership types and fees come back with payments.
  // eslint-disable-next-line no-unused-vars
  function membershipCard() {
    const org = store.org;
    const m = org.membership || {};
    const rows = [...(m.types || [])];
    if (!rows.length) rows.push({ name: '', fee: '' });
    const list = h('div', { class: 'type-rows' });
    const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Save membership');

    const drawRows = () => setChildren(list, rows.map((t, i) => h('div', { class: 'type-row' },
      (() => { const n = h('input', { value: t.name, placeholder: 'e.g. Ordinary member', 'aria-label': 'Membership Type' }); n.oninput = () => { rows[i].name = n.value; }; return n; })(),
      (() => { const f = h('input', { type: 'number', min: '0', step: '0.01', value: t.fee === '' || t.fee == null ? '' : t.fee, placeholder: 'Fee', 'aria-label': 'Membership Fee' }); f.oninput = () => { rows[i].fee = f.value; }; return f; })(),
      h('button', { class: 'link', type: 'button', onclick: () => { rows.splice(i, 1); if (!rows.length) rows.push({ name: '', fee: '' }); drawRows(); } }, 'Remove'))));
    drawRows();

    return saveButton(h('form', { class: 'card', onsubmit: busy(saveBtn, async e => {
      e.preventDefault();
      const types = rows.filter(t => (t.name || '').trim()).map(t => ({ name: t.name.trim(), fee: t.fee === '' || t.fee == null ? 0 : Number(t.fee) }));
      if (types.some(t => Number.isNaN(t.fee))) { toast('A fee is not a number', 'err'); return; }
      // Renewal (and membership lapsing) is not built yet, so only the types are kept here.
      await store.saveOrg({ membership: { ...(org.membership || {}), types }, updatedAt: new Date().toISOString() });
      saved.add('membership');
      await ctx.refreshUser();
      toast('Membership saved', 'ok');
      await draw();
    }) },
    h('h2', {}, 'Membership'),
    h('p', { class: 'muted small' }, 'Membership types and their fees. Members are given one of these on the Members page.'),
    list,
    h('p', {}, h('button', { class: 'btn small', type: 'button', onclick: () => { rows.push({ name: '', fee: '' }); drawRows(); } }, 'Add type')),
    saveBtn), saveBtn, 'membership');
  }

  // New umpires: whether the association is listed for people who sign up, whether they must be approved
  // before giving availability, and which personal details they are asked for when they join.
  function joiningCard() {
    const org = store.org;
    const set = joinSettings(org);
    const listed = h('input', { type: 'checkbox', checked: set.open });
    const notRequired = h('input', { type: 'checkbox', checked: !set.membershipRequired });
    const levels = JOIN_FIELDS.map(f => [f, h('select', { 'aria-label': `${f.label} when joining`, 'data-field': f.key },
      JOIN_LEVELS.map(([v, label]) => h('option', { value: v, selected: set.fields[f.key] === v }, label)))]);
    // The association's own questions, beside the standard details.
    const qs = set.custom.map(q => ({ ...q, options: [...q.options] }));
    const qBox = h('div', { class: 'question-list' });
    const drawQs = () => setChildren(qBox, qs.map((q, i) => h('div', { class: 'question-row' },
      h('input', { value: q.label, placeholder: 'Question, e.g. Shirt size', 'aria-label': `Question ${i + 1}`, oninput: e => { q.label = e.target.value; } }),
      h('div', { class: 'question-opts' },
        h('select', { 'aria-label': `Answer type for question ${i + 1}`, onchange: e => { q.type = e.target.value; drawQs(); } },
          QUESTION_TYPES.map(([v, label]) => h('option', { value: v, selected: q.type === v }, label))),
        q.type === 'choice' && h('input', { class: 'question-choices', value: q.options.join(', '), placeholder: 'Choices, separated by commas: S, M, L', 'aria-label': `Choices for question ${i + 1}`,
          oninput: e => { q.options = e.target.value.split(',').map(x => x.trim()).filter(Boolean); } }),
        h('select', { 'aria-label': `Question ${i + 1} when joining`, onchange: e => { q.level = e.target.value; } },
          JOIN_LEVELS.filter(([v]) => v !== 'off').map(([v, label]) => h('option', { value: v, selected: q.level === v }, label))),
        h('button', { class: 'link', type: 'button', onclick: () => { qs.splice(i, 1); drawQs(); } }, 'Remove')))));
    drawQs();
    const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Save');
    return saveButton(h('form', { class: 'card joining-card', onsubmit: busy(saveBtn, async e => {
      e.preventDefault();
      if (qs.some(q => q.label.trim() && q.type === 'choice' && !q.options.length)) { toast('Add the choices for each "Choose from a list" question', 'err'); return; }
      await store.saveOrg({ joining: { open: listed.checked, membershipRequired: !notRequired.checked,
        fields: Object.fromEntries(levels.map(([f, sel]) => [f.key, sel.value])), custom: customQuestions(qs) }, updatedAt: new Date().toISOString() });
      saved.add('joining');
      await ctx.refreshUser();
      toast('Saved', 'ok');
      await draw();
    }) },
    h('h2', {}, 'New Umpires'),
    h('label', { class: 'inline' }, listed, ' Open for new members'),
    h('p', { class: 'muted small' }, 'Untick to stop new requests. People already in are not affected.'),
    h('label', { class: 'inline' }, notRequired, ' Membership is not required to umpire'),
    h('p', { class: 'muted small' }, 'When ticked, umpires give their availability as soon as they join, and you can allocate them before you approve them. When not ticked, they wait for your approval first.'),
    h('h3', {}, 'Details to Ask for'),
    h('p', { class: 'muted small' }, 'Name and email are always asked for.'),
    levels.map(([f, sel]) => h('div', { class: 'join-field-row' }, h('span', {}, f.label), sel)),
    h('h3', {}, 'Your Own Questions'),
    h('p', { class: 'muted small' }, 'Anything else your association wants to know, such as shirt size or years of experience.'),
    qBox,
    h('p', {}, h('button', { class: 'btn small', type: 'button', onclick: () => { qs.push({ key: 'q' + Date.now().toString(36), label: '', type: 'text', options: [], level: 'optional' }); drawQs(); qBox.querySelector('.question-row:last-child input')?.focus(); } }, 'Add a question')),
    saveBtn), saveBtn, 'joining');
  }

  // Player umpires: whether members may choose their own games, in which groups, and the line they see about it.
  function playerUmpireCard() {
    const org = store.org;
    if (!playerUmpireAllowed(org)) return null;           // switched on per association by the platform owner
    const p = org.playerUmpire || {};
    const on = h('input', { type: 'checkbox', checked: !!p.enabled });
    const text = h('textarea', { rows: 2, placeholder: 'e.g. Pick any round, grade or fixture you want to umpire.' }, p.description || '');
    const chosen = Array.isArray(p.groups) ? p.groups : [];             // none until the officer ticks some
    const groupBoxes = COMPS.map(c => [c.key, h('input', { type: 'checkbox', checked: chosen.includes(c.key) })]);
    const title = h('input', { value: p.title || '', placeholder: 'Player Umpire', 'aria-label': 'Name for Player Umpiring' });
    const groupErr = h('p', { class: 'notice warn', hidden: true, role: 'alert' }, 'Choose at least one group, or switch player umpires off.');
    groupBoxes.forEach(([, bx]) => bx.addEventListener('change', () => { if (groupBoxes.some(([, x]) => x.checked)) groupErr.hidden = true; }));
    // Off clears and locks the groups; on lets them be ticked (at least one is needed to save).
    const syncBoxes = () => groupBoxes.forEach(([, bx]) => { if (!on.checked) bx.checked = false; bx.disabled = !on.checked; });
    on.addEventListener('change', () => { syncBoxes(); if (!on.checked) groupErr.hidden = true; });
    syncBoxes();
    const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Save');
    return saveButton(h('form', { class: 'card', onsubmit: busy(saveBtn, async e => {
      e.preventDefault();
      const groups = groupBoxes.filter(([, b]) => b.checked).map(([k]) => k);
      if (on.checked && !groups.length) {                 // switched on with nowhere to choose games: nothing for members to see
        groupErr.hidden = false; toast('Choose at least one group for player umpires', 'err');
        return;
      }
      groupErr.hidden = true;
      saved.add('playerUmpire');
      // Switched on, or given a group it did not have: new to members who already answered.
      const added = on.checked && groups.length && (!p.enabled || !(p.groups || []).length || groups.some(k => !(p.groups || []).includes(k)));
      await store.saveOrg({ playerUmpire: { ...p, enabled: on.checked, groups, title: title.value.trim(), description: text.value.trim(),
        ...(added ? { addedAt: new Date().toISOString() } : {}) }, updatedAt: new Date().toISOString() });
      await ctx.refreshUser();
      toast('Saved', 'ok');
      await draw();
    }) },
    h('h2', {}, 'Player Umpires'),
    h('label', { class: 'inline' }, on, ' Let members choose their own games to umpire'),
    h('p', { class: 'muted small' }, 'In these groups:'),
    h('div', { class: 'row-gap' }, groupBoxes.map(([k, b]) => h('label', { class: 'inline' }, b, ' ', COMPS.find(c => c.key === k).label))),
    groupErr,
    h('p', { class: 'muted small' }, 'When this is off, members only give their availability. Games already chosen stay where they are.'),
    h('label', {}, 'What it is called (leave empty for "Player umpire")', title),
    h('label', {}, 'Note for umpires (leave empty to show nothing)', text),
    saveBtn), saveBtn, 'playerUmpire');
  }

  // Groups and grades: which grades are allocated together (Allocate tiles, availability, reports), and
  // how many umpires each grade needs. Suggested from the fixtures; the officer adjusts once.
  async function groupsCard() {
    const org = store.org;
    let lists = [];
    try { lists = store.listFixtureLists ? await store.listFixtureLists() : []; } catch (e) { console.error(e); }
    // The grades and competitions from the last fixture sync, as PlayHQ lists them. Before the first sync, from the games held.
    const seen = new Map(Object.entries(org.gradeComps || {}));
    if (!seen.size) {
      for (const l of lists) for (const g of l.games || []) if (!g.removed && !seen.has(g.grade)) seen.set(g.grade, g.comp || '');
      for (const gr of Object.keys(org.gradeGroups || {})) if (!seen.has(gr)) seen.set(gr, '');
    }
    let grades = [...seen.keys()];
    const ui = {
      groups: ((org.groups && org.groups.length) ? org.groups : DEFAULT_GROUPS).map(g => ({ ...g })),
      gradeGroups: { ...(org.gradeGroups || {}) },
      gradeUmpires: { ...(org.gradeUmpires || {}) },
    };
    const groupOf = gr => ui.gradeGroups[gr] && ui.groups.some(g => g.key === ui.gradeGroups[gr]) ? ui.gradeGroups[gr]
      : (ui.groups.find(g => g.key === groupKeyOf(suggestGroupName(seen.get(gr) || '', org.name || ''))) || ui.groups[0]).key;
    const umpOf = gr => (gr in ui.gradeUmpires ? ui.gradeUmpires[gr] : suggestUmpires(gr, seen.get(gr), { juniors: !!org.juniorsUmpired }));
    // Groups with no grades (left from another association's fixtures, say) are not kept.
    if (grades.length) ui.groups = ui.groups.filter(g => g.own || grades.some(gr => groupOf(gr) === g.key));   // a group the officer made stays, grades or not
    if (!ui.groups.length) ui.groups = DEFAULT_GROUPS.map(g => ({ ...g }));
    // Grades in their group's order, then by competition, then oldest / highest grade first.
    const gi = k => ui.groups.findIndex(g => g.key === k);
    grades = grades.sort((a, b) => gi(groupOf(a)) - gi(groupOf(b)) || (seen.get(a) || '').localeCompare(seen.get(b) || '') || compareGrades(a, b));
    const box = h('div');
    // Groups named from the competitions themselves, each grade in its competition's group.
    // Groups named after the PlayHQ competitions, each grade in its competition's group. Which grades need
    // umpires is left exactly as it is.
    const useSuggestions = async () => {
      if (!await ask('Put every grade back in the group of its PlayHQ competition? Grades you moved go back, and groups left empty are removed. Which grades need umpires stays as it is. Nothing changes until you tap Save.', { ok: 'Use PlayHQ groups' })) return;
      const sug = suggestGroups([...new Set(seen.values())].filter(Boolean), org.name || '',
        ui.groups);
      if (!sug.groups.length) return;
      const before = new Map(ui.groups.map(g => [g.key, g]));
      const now = new Date().toISOString();
      ui.groups = sug.groups.map(g => ({ ...g, ...(before.has(g.key) ? { ...(before.get(g.key).addedAt ? { addedAt: before.get(g.key).addedAt } : {}), ...(before.get(g.key).closed ? { closed: true } : {}), ...(before.get(g.key).own ? { own: true } : {}) } : { addedAt: now }) }));
      for (const g of before.values()) if (g.own && !ui.groups.some(x => x.key === g.key)) ui.groups.push(g);
      ui.gradeGroups = Object.fromEntries(grades.map(gr => [gr, sug.compGroup[seen.get(gr)] || ui.groups[0].key]));
      ui.groups = ui.groups.filter(g => g.own || Object.values(ui.gradeGroups).includes(g.key));
      grades.sort((a, b) => gi(groupOf(a)) - gi(groupOf(b)) || (seen.get(a) || '').localeCompare(seen.get(b) || '') || compareGrades(a, b));
      draw2();
      box.closest('form')?.dispatchEvent(new Event('input', { bubbles: true }));
    };
    // The grades of a group, as a pill: how many, and how many need umpires. Tapping it opens the list.
    const dirty = () => box.closest('form')?.dispatchEvent(new Event('input', { bubbles: true }));
    const gradesPill = g => {
      const mine = grades.filter(gr => groupOf(gr) === g.key);
      return h('button', { class: 'grade-pill' + (mine.length ? '' : ' empty'), type: 'button', disabled: !grades.length, 'aria-label': `Grades in ${g.name || 'this group'}`, onclick: () => gradesModal(g) },
        h('strong', {}, mine.length ? `${mine.length} grade${mine.length === 1 ? '' : 's'}` : grades.length ? '+ Add grades' : '0 grades'),
        grades.length > 0 && h('span', { class: 'pill-chev', 'aria-hidden': 'true' }, ' ›'));
    };
    // Which grades are in a group: move one out, or bring one in from another group. Grouping only: which grades
    // need umpires is chosen with the grade picker on Allocate.
    const gradesModal = g => {
      const mine = grades.filter(gr => groupOf(gr) === g.key);
      const move = Object.fromEntries(mine.map(gr => [gr, g.key]));
      const dlg = h('dialog', { class: 'modal grades-modal', 'aria-label': `Grades in ${g.name}` });
      const names = gr => h('span', { class: 'grade-names' }, h('span', {}, gr), seen.get(gr) && h('span', { class: 'muted small' }, seen.get(gr)));
      const rows = mine.map(gr => h('div', { class: 'grade-row grade-setting' },
        h('span', { class: 'grade-tick' }, h('span', { class: 'chip grade' }, gradeShort(gr)), names(gr)),
        ui.groups.length > 1 && h('select', { class: 'in-sm grade-move', 'aria-label': `Group for ${gr}`, onchange: e => { move[gr] = e.target.value; } },
          ui.groups.map(x => h('option', { value: x.key, selected: x.key === g.key }, x.key === g.key ? `In ${x.name || 'this group'}` : `Move to ${x.name || '(no name)'}`)))));
      const bring = new Set();
      const others = ui.groups.filter(x => x.key !== g.key).map(x => ({ x, list: grades.filter(gr => groupOf(gr) === x.key) })).filter(o => o.list.length);
      const bringCount = h('span', { class: 'muted small' });
      const showBring = () => { bringCount.textContent = bring.size ? `${bring.size} to bring in` : ''; };
      const otherBlock = others.length > 0 && h('details', { class: 'bring-grades', open: !mine.length },
        h('summary', {}, mine.length ? 'Bring grades in from another group' : 'Choose grades to bring into this group', ' ', bringCount),
        others.map(o => h('div', { class: 'bring-group' },
          h('h4', {}, `From ${o.x.name || '(no name)'}`),
          o.list.map(gr => h('label', { class: 'grade-tick grade-row' },
            h('input', { type: 'checkbox', 'aria-label': `Bring ${gr} into ${g.name || 'this group'}`, onchange: e => { e.target.checked ? bring.add(gr) : bring.delete(gr); showBring(); } }),
            h('span', { class: 'chip grade' }, gradeShort(gr)), names(gr))))));
      if (otherBlock) otherBlock.addEventListener('toggle', () => { if (otherBlock.open) requestAnimationFrame(() => otherBlock.scrollIntoView({ block: 'start', behavior: 'smooth' })); });
      const close = () => { dlg.close(); dlg.remove(); };
      const done = h('button', { class: 'btn primary', type: 'button', onclick: () => {
        for (const gr of mine) if (move[gr] !== g.key) ui.gradeGroups[gr] = move[gr];
        for (const gr of bring) ui.gradeGroups[gr] = g.key;
        grades.sort((a, b) => gi(groupOf(a)) - gi(groupOf(b)) || (seen.get(a) || '').localeCompare(seen.get(b) || '') || compareGrades(a, b));
        close(); draw2(); dirty();
      } }, 'Done');
      dlg.append(...[
        h('h2', {}, g.name || 'Grades'),
        h('p', { class: 'muted' }, mine.length ? 'The grades in this group. Members give one availability for all of them.'
          : 'No grades in this group yet. Tick the grades to move here from your other groups.'),
        mine.length > 0 && h('div', { class: 'grade-list' }, rows),
        otherBlock,
        h('div', { class: 'modal-actions' }, h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancel'), done)].filter(Boolean));
      dlg.addEventListener('cancel', () => dlg.remove());
      document.body.append(dlg);
      dlg.showModal();
    };
    const draw2 = () => {
      const used = k => grades.some(gr => groupOf(gr) === k);
      setChildren(box,
        h('h3', {}, 'Groups'),
        h('ul', { class: 'plain group-list' }, ui.groups.map((g, i) => h('li', { class: 'group-row' },
          h('input', { value: g.name, 'aria-label': `Group ${i + 1} name`, oninput: e => {
            g.name = e.target.value;                        // rename it in the grade drop-downs as you type
            box.querySelectorAll(`option[value="${g.key}"]`).forEach(o => { o.textContent = g.name || '(no name)'; });
          } }),
          gradesPill(g),
          h('label', { class: 'inline open-toggle', title: 'When off, members do not see this group on My availability' },
            h('input', { type: 'checkbox', 'aria-label': `${g.name || 'Group'} open for availability`, checked: !g.closed, onchange: e => { if (e.target.checked) delete g.closed; else g.closed = true; } }), ' Open for availability'),
          ui.groups.length > 1 && !used(g.key) && h('button', { class: 'link', type: 'button', onclick: () => { ui.groups.splice(i, 1); draw2(); } }, 'Remove')))),
        h('button', { class: 'btn small', type: 'button', onclick: () => { ui.groups.push({ key: 'g' + Date.now().toString(36), name: 'New group', own: true, addedAt: new Date().toISOString() }); draw2(); } }, 'Add group'),
        !grades.length && h('p', { class: 'muted' }, 'Grades appear here once fixtures have been loaded on Allocate.'),
        h('p', { class: 'row-gap' },
          h('button', { class: 'link', type: 'button', onclick: useSuggestions }, 'Regroup by PlayHQ competition')));
    };
    draw2();
    const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Save');
    const liveLine = h('p', { class: 'muted small playhq-check', role: 'status', 'aria-live': 'polite', hidden: true });
    const card = saveButton(h('form', { class: 'card groups-card', onsubmit: busy(saveBtn, async e => {
      e.preventDefault();
      const groups = ui.groups.map(g => ({ key: g.key, name: (g.name || '').trim() || 'Group', ...(g.addedAt ? { addedAt: g.addedAt } : {}), ...(g.closed ? { closed: true } : {}), ...(g.own ? { own: true } : {}) }));
      const gradeGroups = Object.fromEntries(grades.map(gr => [gr, groupOf(gr)]));
      const gradeUmpires = { ...Object.fromEntries(grades.map(gr => [gr, umpOf(gr)])), ...((store.org && store.org.gradeUmpires) || {}) };   // set on Allocate; only fill in grades with none yet
      // Groups members can now answer for: new and open, or closed before and open now. Members are told.
      const wasOpen = new Map(((store.org && store.org.groups) || []).map(g => [g.key, !g.closed]));
      const opened = groups.filter(g => !g.closed && wasOpen.get(g.key) !== true).map(g => g.key);
      await store.saveOrg({ groups, gradeGroups, gradeUmpires, updatedAt: new Date().toISOString() });
      saved.add('groups');
      applyOrg(store.org);
      // Rebuild the weeks and members' availability dates now, with games in their new groups.
      let season = await store.getSeason();
      if (season && opened.length) {
        season = { ...season, notices: [...(season.notices || []), { id: 'n' + Date.now().toString(36), at: new Date().toISOString(), groups: opened, newGroups: opened }].slice(-20) };
        await store.saveSeason(season);
      }
      if (bgSync) await bgSync.catch(() => {});                 // let the background update finish first
      if (store.playhq && store.mode !== 'demo') {                // the demo's made-up fixtures are rebuilt when Allocate opens
        // A status line that stays until the update finishes, so it never looks done while it is still working.
        const label = h('span', {}, 'Updating the availability dates from PlayHQ…');
        const status = h('p', { class: 'notice sync-status', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'spin-dot', 'aria-hidden': 'true' }), label);
        saveBtn.textContent = 'Updating…';
        saveBtn.after(status);
        try {
          await syncFixtures(store, { today: todayLocal(), onProgress: (n, of) => { label.textContent = `Updating the availability dates from PlayHQ… ${n} of ${of} grades`; } });
          toast('Availability dates and Allocate are up to date.', 'ok');
        } catch (err) {
          console.error(err);
          if (season) await store.saveSeason({ ...season, updatedAt: '1970-01-01T00:00:00.000Z' });
          toast('Saved, but the dates could not be updated now. They will be next time Allocate opens.', 'warn');
        } finally { status.remove(); }
      } else {
        if (season) await store.saveSeason({ ...season, updatedAt: '1970-01-01T00:00:00.000Z' });
        toast('Saved. Allocate will regroup the fixtures next time it opens.', 'ok');
      }
      await draw();
    }) },
    h('h2', {}, 'Availability Sheet'),
    h('p', { class: 'muted' }, 'Group the grades. Umpires fill a separate availability sheet per group.'),
    liveLine,
    box,
    h('p', { class: 'muted small' }, 'Moving a grade to another group moves its upcoming games there. Members\' availability is kept per group, so check it after moving grades.'),
    saveBtn), saveBtn, 'groups');
    checkPlayhq(seen, liveLine, saveBtn, card);
    return card;
  }

  // The page shows the saved grades at once, then checks PlayHQ in the background: its grade list is two quick
  // requests. Only when the grades or competitions have changed, or the fixtures are more than a few minutes old,
  // are all the fixtures read again; the list is then redrawn (or, if something has been changed here, a line says so).
  async function checkPlayhq(seen, line, saveBtn, card) {
    if (!store.playhq || store.mode === 'demo' || !store.org.playhqOrgId) return;
    const say = (t, spin) => { line.hidden = !t; setChildren(line, spin && h('span', { class: 'spin-dot', 'aria-hidden': 'true' }), t || ''); };
    say('Checking PlayHQ for the latest grades…', true);
    try {
      const api = fixtureApi(store), pc = store.org.playhqOrgId;
      const seasons = await fetchSeasons(api, pc);
      const cur = seasons.find(x => x.current) || seasons[0];
      if (!cur) throw new Error('No season found');
      const comps = await fetchCompetitions(api, pc, cur.id);
      const sig = JSON.stringify(comps.flatMap(c => c.grades.map(g => [g.name, c.name])).sort());
      const sigKey = `tu-grades-${store.org.id}`;
      let lastSig = null; try { lastSig = sessionStorage.getItem(sigKey); } catch (e) { /* private mode */ }
      const fresh = new Map(JSON.parse(sig));
      const same = sig === lastSig || ([...fresh].every(([g, c]) => seen.get(g) === c) && [...seen.keys()].every(g => fresh.has(g)));
      const season = await store.getSeason();
      const old = !season || Date.now() - Date.parse(season.updatedAt || 0) > 10 * 60 * 1000;
      if (same && !old) { say(''); return; }
      say('Getting the latest fixtures from PlayHQ…', true);
      await (bgSync = syncFixtures(store, { today: todayLocal(), onProgress: (n, of) => say(`Getting the latest fixtures from PlayHQ… ${n} of ${of} grades`, true) }).finally(() => { bgSync = null; }));
      try { sessionStorage.setItem(sigKey, sig); } catch (e) { /* private mode */ }
      if (!card.isConnected) return;
      if (same) { say(''); return; }
      if (saveBtn.disabled) { await draw(); toast('Grades updated from PlayHQ', 'ok'); }
      else say('PlayHQ has new or changed grades. Save or reload this page to see them.');
    } catch (e) {
      console.error(e);
      if (card.isConnected) say(`Could not reach PlayHQ just now (${e.message || e}). Showing the grades from the last update.`);
    }
  }

  // Settings is split into sections. Desktop: the list on the left, one section on the right. Phone: the list
  // first; tapping a section opens it, with a way back. Each list item says what is set now.
  const SECTIONS = [
    { key: 'association', title: 'Association', icon: '🏏', app: 'association', tint: 'green' },
    { key: 'groups', title: 'Availability Sheet', icon: '🗂', app: 'sheet', tint: 'blue' },
    { key: 'new-umpires', title: 'New Umpires', icon: '✉️', app: 'mail', tint: 'amber' },
    { key: 'player-umpires', title: 'Player Umpires', icon: '🙋', app: 'player', tint: 'purple' },
    { key: 'match-reports', title: 'Match Reports', icon: '📝', app: 'sheet', tint: 'green' },
    { key: 'admins', title: 'Admins', icon: '🔑', app: 'association', tint: 'grey' },
  ];

  let officers = [];                                            // the admins, as last read (build)
  // Add an admin (o null) or change one: Full Admin, or the ticked permissions.
  function adminPopup(o) {
    const isNew = !o;
    const email = isNew ? h('input', { type: 'email', required: true, placeholder: 'admin@example.com', autocomplete: 'off' }) : null;
    const has = new Set(o && o.perms ? o.perms : PERM_KEYS);
    const fullBox = h('input', { type: 'checkbox', checked: isNew ? false : !(o && o.perms) });
    if (isNew) has.clear();
    const boxes = Object.fromEntries(PERMS.map(p => [p.key, h('input', { type: 'checkbox', checked: has.has(p.key) })]));
    const sync = changed => {
      if (changed === 'full') for (const b of Object.values(boxes)) b.checked = fullBox.checked;
      if (changed === 'publish' && boxes.publish.checked) boxes.allocate.checked = true;           // publishing is part of allocating
      if (changed === 'allocate' && !boxes.allocate.checked) boxes.publish.checked = false;
      if (changed !== 'full') fullBox.checked = false;
    };
    fullBox.onchange = () => sync('full');
    for (const [k, b] of Object.entries(boxes)) b.onchange = () => sync(k);
    const tick = (box, label, hint, cls = '') => h('label', { class: 'perm-tick ' + cls }, box, h('span', {}, h('strong', {}, label), hint ? h('small', { class: 'muted' }, hint) : null));
    const save = h('button', { class: 'btn primary', type: 'button' }, isNew ? 'Add admin' : 'Save');
    const remove = !isNew && h('button', { class: 'btn danger', type: 'button' }, 'Remove admin');
    const p = popup('admin-pop', isNew ? 'Add admin' : 'Change admin',
      isNew ? h('label', {}, 'Email Address', email) : h('p', { class: 'muted' }, o.email),
      tick(fullBox, 'Full Admin', 'Everything, including settings and admins', 'perm-full'),
      PERMS.map(x => tick(boxes[x.key], x.label, x.hint)),
      h('p', { class: 'admin-pop-btns' }, save, remove));
    save.onclick = busy(save, async () => {
      const perms = fullBox.checked ? null : PERM_KEYS.filter(k => boxes[k].checked);
      if (perms && !perms.length) { toast('Tick at least one thing they can do', 'err'); return; }
      if (perms && store.permsReady === false) { toast('Permissions need the database update first. They can only be a Full Admin for now.', 'err'); return; }
      try {
        if (isNew) {
          const e = emailKey(email.value);
          if (!e) { toast('Type their email address', 'err'); return; }
          if (officers.some(x => x.email === e)) { toast(`${e} is already an admin`, 'err'); return; }
          await store.addAdmin(e, perms);
          toast(`${e} is now an admin. They sign in at ${location.host} with that email.`, 'ok');
        } else {
          await store.setAdminPerms(o.email, perms);
          toast('Saved', 'ok');
        }
      } catch (err) { toast(err.message || String(err), 'err'); return; }
      p.close(); await draw();
    });
    if (remove) remove.onclick = busy(remove, async () => {
      if (!o.perms && officers.filter(x => !x.perms).length < 2) { toast('An association needs at least one Full Admin', 'err'); return; }
      if (!await ask(`Remove ${o.email} as an admin?`, { ok: 'Remove', danger: true })) return;
      try { await store.removeAdmin(o.email); } catch (err) { toast(err.message || String(err), 'err'); return; }
      p.close(); await draw();
    });
  }

  async function build() {
    const org = store.org;
    // Admins and what each may do (perms null = Full Admin). Only a Full Admin sees Settings, except Match Reports.
    officers = (store.listOfficers ? await store.listOfficers() : (await store.listAdmins()).map(email => ({ email, perms: null })))
      .sort((a, b) => (b.email === S.user.email) - (a.email === S.user.email) || a.email.localeCompare(b.email));
    const admins = officers.map(o => o.email);
    const link = joinLink(org.id);
    const live = !!store.playhq;                                 // only the live store reads PlayHQ; demo mode has made-up fixtures
    const full = isFullAdmin(S);
    const list = SECTIONS.filter(x => (x.key !== 'player-umpires' || playerUmpireAllowed(org)) && (full || (x.key === 'match-reports' && can(S, 'reports'))));
    const cur = list.find(x => x.key === section) || list[0];
    const types = membershipTypes(org), join = joinSettings(org), pu = org.playerUmpire || {};
    const nGroups = Array.isArray(org.groups) ? org.groups.length : 0;
    const summary = {
      association: org.name || '',
      admins: `${admins.length} admin${admins.length === 1 ? '' : 's'}`,
      groups: nGroups ? `${nGroups} group${nGroups === 1 ? '' : 's'}` : 'Group the grades',
      membership: types.length ? `${types.length} type${types.length === 1 ? '' : 's'}` : 'No types yet',
      'new-umpires': !join.open ? 'Closed to new members' : join.membershipRequired ? 'Open · you approve' : 'Open · no approval',
      'player-umpires': pu.enabled ? 'On' : 'Off',
      'match-reports': (rf => rf.enabled ? `On · ${rf.questions.length} questions` : 'Off')(reportForm(org)),
    };

    const body = {
      association: () => [body._assoc()],
      admins: () => [body._admins()],
      groups: () => groupsCard(),
      _assoc: () => {
        const name = h('input', { required: true, value: org.name || '' });
        const zone = orgZone(org);
        const zones = TIME_ZONES.some(([k]) => k === zone) ? TIME_ZONES : [...TIME_ZONES, [zone, zone]];
        const tz = h('select', { 'aria-label': 'Time zone' }, zones.map(([k, t]) => h('option', { value: k, selected: k === zone }, t)));
        const save = h('button', { class: 'btn primary', type: 'submit' }, 'Save');
        return saveButton(h('form', { class: 'card assoc-card', onsubmit: busy(save, async e => {
          e.preventDefault();
          await store.saveOrg({ name: name.value.trim(), timezone: tz.value, updatedAt: new Date().toISOString() });
          saved.add('assoc');
          await ctx.refreshUser(); ctx.redrawHeader();
          toast('Saved', 'ok');
          await draw();
        }) },
        h('h2', {}, 'Association'),
        h('label', {}, 'Name', name),
        h('label', {}, 'Time Zone', tz, h('span', { class: 'muted small' }, 'Where your grounds are. It decides when a game starts and when a match report is due.')),
        live && !org.playhqOrgId && h('p', { class: 'muted small' }, 'Your PlayHQ link has not been set up yet. Contact Third Umpire to connect your fixtures.'),
        save), save, 'assoc');
      },
      _admins: () => {
        const tags = perms => h('span', { class: 'perm-tags' }, permLabels(perms).map(l => h('span', { class: 'chip ' + (perms ? 'ok' : 'new') }, l)));
        const rowOf = o => {
          const me = o.email === S.user.email;
          const inner = [h('span', { class: 'admin-email' }, o.email, me ? h('span', { class: 'muted small' }, ' · you') : null), tags(o.perms)];
          return h('li', {}, me ? h('div', { class: 'admin-row' }, inner)
            : h('button', { type: 'button', class: 'admin-row', 'aria-label': `Change ${o.email}`, onclick: () => adminPopup(o) }, inner, h('span', { class: 'chev-r', 'aria-hidden': 'true' }, '›')));
        };
        return h('div', { class: 'card admins-card' }, h('h2', {}, 'Admins'),
          h('p', { class: 'muted small' }, 'Tap an admin to choose what they can do. Settings and admins are for Full Admins only.'),
          store.permsReady === false ? h('p', { class: 'notice warn' }, 'Admin permissions need a database update (migration 0013). Until then every admin is a Full Admin.') : null,
          h('ul', { class: 'plain admins-list' }, officers.map(rowOf)),
          h('button', { class: 'btn', type: 'button', onclick: () => adminPopup(null) }, '+ Add admin'));
      },
      'new-umpires': () => [
        h('div', { class: 'card' }, h('h2', {}, 'Link for Umpires'),
          h('p', { class: 'muted' }, 'Send this link to your umpires.'),
          h('p', {}, h('code', { class: 'join-link' }, link)),
          h('button', { class: 'btn', type: 'button', onclick: async () => { const ok = await copyText(link); toast(ok ? 'Link copied' : 'Could not copy', ok ? 'ok' : 'err'); } }, 'Copy link')),
        joiningCard()],
      'player-umpires': () => playerUmpireCard(),
      'match-reports': () => viewReportForm(ctx, { embedded: true }),
    };

    if (!isAppMode()) {
      // The website: tabs, as on Availabilities and a round's board. Each section has its own address.
      const tabsNav = h('nav', { class: 'tabs settings-nav noprint', 'aria-label': 'Settings sections' },
        list.map(x => h('a', { href: `/settings/${x.key}`, class: 'tab settings-link' + (x === cur ? ' active' : ''), 'aria-current': x === cur ? 'page' : null, title: summary[x.key] || null }, x.title)));
      return h('div', { class: 'settings-page settings-tabs has-section' },
        pageHead({ title: 'Settings' }),
        tabsNav,
        h('div', { class: 'settings-content', 'data-section': cur.key }, await body[cur.key]()));
    }
    const nav = h('nav', { class: 'settings-nav', 'aria-label': 'Settings sections' },
      h('ul', { class: 'plain' }, list.map(x => h('li', {},
        h('a', { href: `/settings/${x.key}`, class: 'settings-link' + (x === cur ? ' active' : ''), 'aria-current': x === cur ? 'page' : null },
          // In the installed app: a drawn icon on a coloured tile, as in a phone's own Settings.
          h('span', { class: `list-icon ${x.tint}`, 'aria-hidden': 'true' }, ICONS[x.app]()),
          h('span', { class: 'settings-text' }, h('strong', {}, x.title), h('span', { class: 'muted small' }, summary[x.key])),
          h('span', { class: 'settings-chev', 'aria-hidden': 'true' }, '›'))))));
    const content = h('div', { class: 'settings-content', 'data-section': cur.key },
      h('h1', { class: 'section-title' }, cur.title),                 // the big title of a section, in the installed app
      await body[cur.key]());
    return h('div', { class: 'settings-page' + (section ? ' has-section' : '') },
      pageHead({ title: 'Settings' }),
      h('div', { class: 'settings-layout' }, nav, content));
  }
  await draw();
  return wrap;
}
