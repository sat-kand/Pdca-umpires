// New dates for members: after the officer adds dates or a group (Save and notify), every member is told, in three
// places, until they have answered: a pop-up the next time they open the app, a notice at the top of My Appointments,
// and a count on the availability tab / menu item. What counts is worked out from their own answers, so it goes away
// as soon as they answer, and dates PlayHQ adds later count the same way.

import { h, popup } from './ui.js';
import { COMPS, upcomingDates, groupNeedsUmpires, groupOpen, isNewSince } from './logic.js';

// Groups announced as new (season.notices[].newGroups), and any group added after this member last saved.
function newGroupKeys(season, avail) {
  const keys = new Set();
  for (const n of (season && season.notices) || []) for (const k of n.newGroups || []) keys.add(k);   // until they answer it
  for (const c of COMPS) if (c.addedAt && avail && avail.updatedAt && avail.updatedAt < c.addedAt) keys.add(c.key);
  return keys;
}

// [{ comp, label, n, newGroup }]: per group, the upcoming dates this member still has to answer that are new to them:
// dates that appeared (added by the officer or PlayHQ) after they last saved, in a group they answered; or every date of a
// group announced as new that they have not answered.
export function newDatesFor({ season, avail, today }) {
  if (!season) return [];
  const days = (avail && avail.days) || {};
  const fresh = newGroupKeys(season, avail);
  const out = [];
  for (const c of upcomingDates(season.calendar, today, COMPS, { byDate: true })) {
    if (!groupNeedsUmpires(c.comp) || !groupOpen(c.comp)) continue;
    const keys = c.dates.map(d => `${c.comp}:${d}`);
    const sent = Object.keys(days).some(k => k.startsWith(c.comp + ':'));
    const open = keys.filter(k => !days[k]);
    const added = open.filter(k => isNewSince(season, avail, k));        // appeared after they last saved
    if (fresh.has(c.comp) && open.length) out.push({ comp: c.comp, label: c.label, n: open.length, newGroup: true });   // a new group, or one just opened
    else if (sent && added.length) out.push({ comp: c.comp, label: c.label, n: added.length, newGroup: false });
  }
  return out;
}

export const totalOf = list => list.reduce((n, x) => n + x.n, 0);

const lines = list => list.map(x => h('li', { class: 'row-between' },
  h('span', {}, h('strong', {}, x.label), x.newGroup && h('span', { class: 'chip new date-new' }, 'New Group')),
  h('span', { class: 'muted' }, `${x.n} date${x.n === 1 ? '' : 's'}`)));

// What changed, in a line: "Friday Night was added (7 dates) and 5 Senior dates were added."
function describe(list) {
  const parts = list.map(x => (x.newGroup ? `${x.label} was added (${x.n} date${x.n === 1 ? '' : 's'})` : `${x.n} new ${x.label} date${x.n === 1 ? '' : 's'}`));
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || '';
}

// The notice at the top of My Appointments; stays until every new date is answered.
const dismissKey = (orgId, email) => `tu-new-dates-dismissed:${orgId}:${email}`;
const sigOf = list => list.map(x => `${x.comp}:${x.n}`).join('|');
export function newDatesBanner(list, onAnswer, { orgId, email } = {}) {
  const n = totalOf(list);
  if (!n) return null;
  // Closed with the cross: gone until something new is added (the list changes).
  try { if (orgId && localStorage.getItem(dismissKey(orgId, email)) === sigOf(list)) return null; } catch { /* private mode */ }
  const el = h('section', { class: 'new-dates-note', role: 'status' },
    h('strong', {}, `${n} new date${n === 1 ? '' : 's'} to answer`),
    h('span', {}, describe(list) + '.'),
    h('a', { class: 'btn primary', href: '/my', onclick: onAnswer }, 'Answer now'),
    h('button', { type: 'button', class: 'new-dates-x', 'aria-label': 'Dismiss this notice', onclick: () => {
      try { localStorage.setItem(dismissKey(orgId, email), sigOf(list)); } catch { /* private mode */ }
      el.remove();
    } }, '×'));
  return el;
}

// The pop-up, once per announcement per member on this device.
const seenKey = (orgId, email) => `tu-new-dates-seen:${orgId}:${email}`;
export function noticeToShow(season, orgId, email) {
  const list = (season && season.notices) || [];
  const last = list[list.length - 1];
  if (!last) return null;
  try { if (localStorage.getItem(seenKey(orgId, email)) === last.id) return null; } catch { /* private mode: show it */ }
  return last;
}
export function markSeen(orgId, email, id) { try { localStorage.setItem(seenKey(orgId, email), id); } catch { /* private mode */ } }

export function newDatesPopup({ list, orgName, onAnswer, onLater }) {
  const p = popup('new-dates-pop', 'New dates to answer',
    h('p', { class: 'muted' }, `${orgName || 'Your association'} has added dates since you last gave your availability.`),
    h('ul', { class: 'plain new-dates-list' }, lines(list)),
    h('div', { class: 'new-dates-btns' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => { p.close(); onAnswer(); } }, 'Answer now'),
      h('button', { type: 'button', class: 'btn', onclick: () => { p.close(); } }, 'Later')));
  p.dlg.addEventListener('close', () => onLater && onLater());
  return p;
}
