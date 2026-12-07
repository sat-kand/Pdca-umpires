// New dates for members: after the officer adds dates or a group (Save and notify), every member is told, in three
// places, until they have answered: a pop-up the next time they open the app, a notice at the top of My Appointments,
// and a count on the availability tab / menu item. What counts is worked out from their own answers, so it goes away
// as soon as they answer, and dates PlayHQ adds later count the same way.

import { h, popup } from './ui.js';
import { COMPS, upcomingDates, groupNeedsUmpires, groupOpen, isNewSince } from './logic.js';

// An association's groups as this code needs them: from its record (another association) or the one open now.
function groupsOf(org) {
  if (!org) return { list: COMPS.map(c => ({ key: c.key, label: c.label, closed: c.closed, addedAt: c.addedAt })), open: groupOpen, needs: k => groupNeedsUmpires(k) };
  const gs = (org.groups && org.groups.length) ? org.groups : [{ key: 'all', name: 'All grades' }];
  return { list: gs.map(g => ({ key: g.key, label: g.name, closed: g.closed, addedAt: g.addedAt })),
    open: k => !(gs.find(g => g.key === k) || {}).closed, needs: k => groupNeedsUmpires(k, org.gradeGroups || {}, org.gradeUmpires || {}) };
}

// Groups announced as new (season.notices[].newGroups), and any group added after this member last saved.
function newGroupKeys(season, avail, groups) {
  const keys = new Set();
  for (const n of (season && season.notices) || []) for (const k of n.newGroups || []) keys.add(k);   // until they answer it
  for (const c of groups) if (c.addedAt && avail && avail.updatedAt && avail.updatedAt < c.addedAt) keys.add(c.key);
  return keys;
}

// [{ comp, label, n, newGroup, keys }]: per group, the upcoming dates this member still has to answer:
// - a group they have answered: every date in it they have not (saving a group needs every date, so these came later);
// - a group they have never answered: all its dates, when it was announced as new or added after they last saved.
// The same list drives the pop-up, the notice, the count and the group's own status, so they always agree.
export function newDatesFor({ season, avail, today, org = null }) {
  if (!season) return [];
  const { list, open: isOpen, needs } = groupsOf(org);
  const days = (avail && avail.days) || {};
  const fresh = newGroupKeys(season, avail, list);
  const out = [];
  for (const c of upcomingDates(season.calendar, today, list, { byDate: true })) {
    if (!needs(c.comp) || !isOpen(c.comp)) continue;
    const keys = c.dates.map(d => `${c.comp}:${d}`);
    const sent = Object.keys(days).some(k => k.startsWith(c.comp + ':'));
    const open = keys.filter(k => !days[k]);
    if (!open.length) continue;
    if (sent) out.push({ comp: c.comp, label: c.label, n: open.length, newGroup: false, keys: open });
    else if (fresh.has(c.comp)) out.push({ comp: c.comp, label: c.label, n: open.length, newGroup: true, keys: open });
  }
  return out;
}

// Across every association the member belongs to: [{ orgId, orgName, comp, label, n, newGroup, keys }].
// places: [{ orgId, orgName, org, view }] (org: null for the association open now, which uses the loaded groups).
export async function newDatesAcross(places, email, today) {
  const out = [];
  for (const p of places) {
    try {
      const season = await p.view.getSeason();
      if (!season) continue;
      const avail = await p.view.getAvailability(season.id, p.email || email);   // the email on their member record, as My availability reads it
      for (const x of newDatesFor({ season, avail, today, org: p.org })) out.push({ ...x, orgId: p.orgId, orgName: p.orgName });
    } catch (e) { console.warn('new dates', p.orgId, e); }
  }
  return out;
}

export const totalOf = list => list.reduce((n, x) => n + x.n, 0);

// One line per group, under its association's name when they belong to more than one.
function lines(list, onPick) {
  const orgs = [...new Set(list.map(x => x.orgId))];
  return orgs.map(id => {
    const mine = list.filter(x => x.orgId === id);
    return h('li', { class: 'new-dates-org' },
      h('div', { class: 'new-dates-orgname' }, mine[0].orgName || 'Your association'),
      h('ul', { class: 'plain' }, mine.map(x => h('li', {},
        h('a', { class: 'row-between new-dates-row', href: '/my', onclick: e => { e.preventDefault(); onPick([x]); } },
          h('span', {}, h('strong', {}, x.label), x.newGroup ? h('span', { class: 'chip new date-new' }, 'New Group') : null),
          h('span', { class: 'chip new' }, `${x.n} date${x.n === 1 ? '' : 's'} to answer`))))));
  });
}

// The notice at the top of My Appointments; stays until every new date is answered (or it is closed).
const dismissKey = email => `tu-new-dates-dismissed:${email}`;
export const sigOf = list => list.map(x => `${x.orgId}:${x.comp}:${x.n}`).join('|');
export function newDatesBanner(list, onAnswer, { email } = {}) {
  const n = totalOf(list);
  if (!n) return null;
  // Closed with the cross: gone until something new is added (the list changes).
  try { if (localStorage.getItem(dismissKey(email)) === sigOf(list)) return null; } catch { /* private mode */ }
  const el = h('section', { class: 'new-dates-note', role: 'status' },
    h('strong', {}, `${n} date${n === 1 ? '' : 's'} need your answer`),
    h('ul', { class: 'plain new-dates-list' }, lines(list, onAnswer)),
    h('button', { type: 'button', class: 'btn primary', onclick: () => onAnswer(list) }, 'Answer now'),
    h('button', { type: 'button', class: 'new-dates-x', 'aria-label': 'Dismiss this notice', onclick: () => {
      try { localStorage.setItem(dismissKey(email), sigOf(list)); } catch { /* private mode */ }
      el.remove();
    } }, '×'));
  return el;
}

// The pop-up: once for each change to what needs answering, per member on this device.
const seenKey = email => `tu-new-dates-seen:${email}`;
export const popupDue = (list, email) => { try { return !!list.length && localStorage.getItem(seenKey(email)) !== sigOf(list); } catch { return !!list.length; } };
export function markSeen(list, email) { try { localStorage.setItem(seenKey(email), sigOf(list)); } catch { /* private mode */ } }

export function newDatesPopup({ list, onAnswer, onLater }) {
  const many = new Set(list.map(x => x.orgId)).size > 1;
  const p = popup('new-dates-pop', 'New dates to answer',
    h('p', { class: 'muted' }, many ? 'Your associations have added dates. Tap a group to answer it.' : `${list[0].orgName || 'Your association'} has added dates. Tap a group to answer it.`),
    h('ul', { class: 'plain new-dates-list' }, lines(list, pick => { p.close(); onAnswer(pick); })),
    h('div', { class: 'new-dates-btns' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => { p.close(); onAnswer(list); } }, 'Answer now'),
      h('button', { type: 'button', class: 'btn', onclick: () => { p.close(); } }, 'Later')));
  p.dlg.addEventListener('close', () => onLater && onLater());
  return p;
}

// Dates the member has looked at (opened their group): the alerts (count, notice, pop-up) leave them out, so the badge
// goes as soon as they have seen them. The group itself still says "N New Dates" until they answer. Kept on this device.
const viewedKey = email => `tu-new-dates-viewed:${(email || '').toLowerCase()}`;
const viewedSet = email => { try { return new Set(JSON.parse(localStorage.getItem(viewedKey(email)) || '[]')); } catch { return new Set(); } };
export function markViewed(email, orgId, keys) {
  if (!keys || !keys.length) return false;
  const s = viewedSet(email), before = s.size;
  keys.forEach(k => s.add(`${orgId}|${k}`));
  if (s.size === before) return false;
  try { localStorage.setItem(viewedKey(email), JSON.stringify([...s].slice(-500))); } catch { /* private mode */ }
  return true;
}
export function unviewed(list, email) {
  const s = viewedSet(email);
  return list.map(x => { const keys = (x.keys || []).filter(k => !s.has(`${x.orgId}|${k}`)); return { ...x, keys, n: keys.length }; }).filter(x => x.n > 0);
}
