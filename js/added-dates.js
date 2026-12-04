// Dates the officer adds by hand: before PlayHQ has published a season's fixtures (even its first round), or for dates
// PlayHQ does not have yet (last rounds, finals). Umpires answer them like any other date. When PlayHQ publishes games
// on the same date they simply use those answers (see mergeAdded in logic.js); only an added date PlayHQ leaves empty
// while it has later games is put to the officer (see addedConflicts).

import { h, toast, setChildren, busy, popup, todayLocal } from './ui.js';
import { COMPS, groupNeedsUmpires, compLabel, fmtDay, mergeAdded, playhqEntries, availKey, firstGroup } from './logic.js';
import { SCHEMA } from './rounds.js';

const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const monthName = (y, m) => new Date(Date.UTC(y, m, 1)).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const narrow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;

// The groups dates can be added to: those that need umpires.
export const addableGroups = () => COMPS.filter(c => groupNeedsUmpires(c.key));

// No date to answer from today on: the next season can be started with the officer's own dates.
export const seasonIsOver = (season, today) => !season || !(season.calendar || []).some(e => e.dates.some(d => d >= today));

// A short id for a season the officer starts before PlayHQ has it.
const ownSeasonId = name => 'own-' + ((name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'season') + '-' + Date.now().toString(36);

// The Add dates pop-up. newSeason: the current season is over, so this starts the next one (its name is asked).
export function openAddDates({ store, season, newSeason = false, comp = null, onSaved }) {
  const today = todayLocal();
  const groups = addableGroups();
  if (!groups.length) { toast('No group needs umpires yet. Set the groups up in Settings first.', 'err'); return; }
  const base = newSeason ? [] : playhqEntries(season && season.calendar);
  const phq = k => new Set(base.filter(e => (e.comp || firstGroup()) === k).flatMap(e => e.dates));
  // A working copy of every group's added dates; nothing is saved until Save.
  const work = Object.fromEntries(groups.map(g => [g.key, new Set(newSeason ? [] : ((season && season.added && season.added[g.key]) || []))]));
  const before = JSON.stringify(Object.fromEntries(groups.map(g => [g.key, [...work[g.key]].sort()])));
  const ui = { comp: groups.some(g => g.key === comp) ? comp : groups[0].key };
  // Open on the month of the first upcoming date that matters, else this month.
  const first = [...work[ui.comp], ...phq(ui.comp)].filter(d => d >= today).sort()[0] || today;
  ui.y = Number(first.slice(0, 4)); ui.m = Number(first.slice(5, 7)) - 1;

  const nameIn = h('input', { type: 'text', value: '', placeholder: 'e.g. 2027-28', 'aria-label': 'Season', autocomplete: 'off' });
  const box = h('div', { class: 'add-dates' });
  const saveBtn = h('button', { type: 'button', class: 'btn primary' }, 'Save');
  const summary = h('span', { class: 'muted small' });

  const shownMonths = () => { const n = narrow() ? 1 : 2; return Array.from({ length: n }, (_, i) => { const t = new Date(Date.UTC(ui.y, ui.m + i, 1)); return [t.getUTCFullYear(), t.getUTCMonth()]; }); };
  const toggle = d => { const s = work[ui.comp]; if (s.has(d)) s.delete(d); else s.add(d); draw(); };
  // Every Saturday (6) or Sunday (0) in the months shown: added, or taken off again when they all are.
  const everyDay = dow => {
    const s = work[ui.comp], have = phq(ui.comp);
    const list = shownMonths().flatMap(([y, m]) => { const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => iso(y, m, i + 1)); })
      .filter(d => d >= today && !have.has(d) && new Date(d + 'T00:00:00Z').getUTCDay() === dow);
    const all = list.length && list.every(d => s.has(d));
    list.forEach(d => (all ? s.delete(d) : s.add(d)));
    draw();
  };
  const month = (y, m) => {
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;            // weeks start on Monday
    const have = phq(ui.comp), s = work[ui.comp];
    return h('div', { class: 'cal-month' },
      h('div', { class: 'cal-name' }, monthName(y, m)),
      h('div', { class: 'cal-grid cal-dow', 'aria-hidden': 'true' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => h('span', {}, x))),
      h('div', { class: 'cal-grid' },
        Array.from({ length: lead }, () => h('span', {})),
        Array.from({ length: days }, (_, i) => {
          const d = iso(y, m, i + 1), fromPhq = have.has(d), on = s.has(d), past = d < today;
          const label = `${fmtDay(d)}${fromPhq ? ', from PlayHQ' : on ? ', added' : ''}`;
          return h('button', { type: 'button', class: 'cal-day' + (fromPhq ? ' phq' : on ? ' on' : ''), 'data-date': d, 'aria-pressed': String(fromPhq || on), 'aria-label': label, title: label,
            disabled: fromPhq || past ? '' : null, onclick: () => toggle(d) }, String(i + 1));
        })));
  };
  const counts = () => {
    let add = 0, off = 0;
    const was = JSON.parse(before);
    for (const g of groups) { const a = new Set(was[g.key]); for (const d of work[g.key]) if (!a.has(d)) add++; for (const d of a) if (!work[g.key].has(d)) off++; }
    return { add, off };
  };
  function draw() {
    const { add, off } = counts();
    summary.textContent = add || off ? [add && `${add} date${add === 1 ? '' : 's'} to add`, off && `${off} to take off`].filter(Boolean).join(' · ') : 'Tap dates to add or remove them';
    saveBtn.disabled = !add && !off;
    const sm = shownMonths();
    setChildren(box,
      newSeason && h('label', { class: 'field add-season' }, h('span', {}, 'Season'), nameIn,
        h('span', { class: 'muted small' }, 'Joins the PlayHQ season once PlayHQ publishes it.')),
      groups.length > 1 && h('div', { class: 'rep-pills', role: 'group', 'aria-label': 'Group' }, groups.map(g => h('button', { type: 'button', class: 'rep-pill' + (g.key === ui.comp ? ' on' : ''), 'aria-pressed': String(g.key === ui.comp),
        onclick: () => { ui.comp = g.key; draw(); } }, g.label, work[g.key].size ? h('span', { class: 'rep-pill-n' }, String(work[g.key].size)) : null))),
      h('div', { class: 'cal-tools' },
        !newSeason && base.length > 0 && h('span', { class: 'cal-key muted small' }, h('span', { class: 'cal-swatch phq', 'aria-hidden': 'true' }), 'From PlayHQ', h('span', { class: 'cal-swatch on', 'aria-hidden': 'true' }), 'Added'),
        h('span', { class: 'cal-quick' },
          h('button', { type: 'button', class: 'btn small', onclick: () => everyDay(6) }, 'Every Saturday'),
          h('button', { type: 'button', class: 'btn small', onclick: () => everyDay(0) }, 'Every Sunday'))),
      h('div', { class: 'cal-wrap' },
        h('button', { type: 'button', class: 'btn cal-nav', 'aria-label': 'Earlier month', onclick: () => { const t = new Date(Date.UTC(ui.y, ui.m - 1, 1)); ui.y = t.getUTCFullYear(); ui.m = t.getUTCMonth(); draw(); } }, '‹'),
        sm.map(([y, m]) => month(y, m)),
        h('button', { type: 'button', class: 'btn cal-nav', 'aria-label': 'Later month', onclick: () => { const t = new Date(Date.UTC(ui.y, ui.m + 1, 1)); ui.y = t.getUTCFullYear(); ui.m = t.getUTCMonth(); draw(); } }, '›')));
  }

  const p = popup('add-dates-pop', 'Add dates', box,
    h('div', { class: 'add-dates-foot' }, summary, h('span', { class: 'savebar-btns' }, h('button', { type: 'button', class: 'btn', onclick: () => p.close() }, 'Cancel'), saveBtn)));
  saveBtn.onclick = busy(saveBtn, async () => {
    const added = {};
    for (const g of groups) if (work[g.key].size) added[g.key] = [...work[g.key]].sort();
    // Dates of groups not offered here (none needed umpires) stay as they were.
    for (const [k, v] of Object.entries((!newSeason && season && season.added) || {})) if (!(k in work)) added[k] = v;
    let next;
    if (newSeason) {
      const name = nameIn.value.trim();
      if (!name) { toast('Give the season a name first, e.g. 2027-28.', 'err'); nameIn.focus(); return; }
      next = { id: ownSeasonId(name), name, manual: true, after: season ? (season.playhqId || season.id) : null, added, kept: [],
        calendar: mergeAdded([], added), schema: SCHEMA, updatedAt: new Date().toISOString() };
    } else {
      const keepNow = (season.kept || []).filter(k => { const [c, d] = k.split(':'); return (added[c] || []).includes(d); });
      next = { ...season, added, kept: keepNow, calendar: mergeAdded(season.calendar, added) };
    }
    await store.saveSeason(next);
    const { add } = counts();
    p.close();
    toast(add ? `${add} date${add === 1 ? '' : 's'} added. Umpires see them as new.` : 'Dates saved');
    if (onSaved) await onSaved(next);
  });
  draw();
  if (newSeason) setTimeout(() => nameIn.focus(), 0);
  return p;
}

// Added dates PlayHQ has no games on (it has the group's games after them): keep each one, or take it off.
export function openAddedConflicts({ store, season, conflicts, onSaved }) {
  const pick = Object.fromEntries(conflicts.map(c => [availKey(c.comp, c.date), 'keep']));
  const list = h('div', { class: 'conflict-list' });
  const draw = () => setChildren(list, conflicts.map(c => {
    const k = availKey(c.comp, c.date);
    const opt = (v, label) => h('button', { type: 'button', class: 'rep-pill' + (pick[k] === v ? ' on' : ''), 'aria-pressed': String(pick[k] === v), onclick: () => { pick[k] = v; draw(); } }, label);
    return h('div', { class: 'conflict-row' },
      h('div', {}, h('strong', {}, fmtDay(c.date)), ' ', h('span', { class: 'muted' }, compLabel(c.comp))),
      h('div', { class: 'rep-pills' }, opt('keep', 'Keep the date'), opt('remove', 'Remove it')));
  }));
  const saveBtn = h('button', { type: 'button', class: 'btn primary' }, 'Save');
  const p = popup('added-conflicts-pop', 'Dates with no PlayHQ games',
    h('p', { class: 'muted small' }, 'You added these dates, but PlayHQ has no games on them, though it has games after them. Umpires’ answers for them stay either way.'),
    list,
    h('div', { class: 'add-dates-foot' }, h('span', {}), h('span', { class: 'savebar-btns' }, h('button', { type: 'button', class: 'btn', onclick: () => p.close() }, 'Later'), saveBtn)));
  saveBtn.onclick = busy(saveBtn, async () => {
    const added = Object.fromEntries(Object.entries(season.added || {}).map(([c, ds]) => [c, ds.filter(d => pick[availKey(c, d)] !== 'remove')]).filter(([, ds]) => ds.length));
    const kept = [...new Set([...(season.kept || []), ...Object.keys(pick).filter(k => pick[k] === 'keep')])];
    const next = { ...season, added, kept, calendar: mergeAdded(season.calendar, added) };
    await store.saveSeason(next);
    p.close();
    toast('Dates saved');
    if (onSaved) await onSaved(next);
  });
  draw();
  return p;
}
