// Usage summary for the platform owner (/usage): which actions people take, how many different accounts, and on what.
// The numbers come from migration 0015; the database refuses anyone who is not the platform owner.

import { h, pageHead } from './ui.js';

const table = (head, rows) => h('div', { class: 'tbl-wrap' }, h('table', { class: 'plain' },
  h('thead', {}, h('tr', {}, head.map(t => h('th', {}, t)))),
  h('tbody', {}, rows.length ? rows.map(r => h('tr', {}, r.map(c => h('td', {}, String(c))))) : h('tr', {}, h('td', { colspan: head.length, class: 'muted' }, 'Nothing counted yet')))));

const LABEL = { app_open: 'App opened', availability_saved: 'Availability saved', round_published: 'Round published', pulled_out: 'Umpire pulled out',
  report_sent: 'Match report sent', join_requested: 'Join requested', association_created: 'Association created' };

export async function viewUsage(ctx, days = 30) {
  const { store } = ctx;
  let d;
  try { d = await store.usageSummary(days); } catch { return h('div', {}, pageHead({ title: 'Usage' }), h('p', { class: 'muted' }, 'This page is for the platform owner.')); }
  const total = (d.devices || []).reduce((n, x) => n + x.people, 0);
  return h('div', {},
    pageHead({ title: 'Usage', sub: `Last ${days} days. Counts only: no names, emails or notes.` }),
    h('h2', {}, 'Actions'),
    table(['Action', 'Times', 'Accounts', 'Associations'], (d.actions || []).map(a => [LABEL[a.name] || a.name, a.total, a.people, a.associations])),
    h('h2', {}, 'Devices opening the app'),
    table(['Device', 'Accounts', 'Share'], (d.devices || []).map(x => [x.device || 'unknown', x.people, total ? Math.round(100 * x.people / total) + '%' : ''])),
    h('h2', {}, 'Each day'),
    table(['Day', 'Accounts', 'App opens'], (d.daily || []).slice().reverse().map(x => [x.day, x.people, x.opens])));
}
