// A member's full profile, for the appointments officer.
//
// Everything here is from this association only (details, availability, appointments, pull-outs),
// except one card: memberships with other associations. That card shows only the membership itself
// (association, type, active or not, since when), never another association's availability or games.

import { h, NAME_RULE, providerInput, toast, setChildren, busy, todayLocal, ask , pageHead, sectionHead } from './ui.js';
import { fmtDay, gradeShort, compLabel, compKeyOf, allocFor, publishedAllocFor, nameParts, COMPS, availKey, firstGroup, byGame, gameCount, memberStatus, STATUS_LABEL, STATUS_CHIP, membershipOf, MEMBERSHIP_LABEL, MEMBERSHIP_CHIP, MEMBER_CHANGE, isActiveUmpire, joinSettings } from './logic.js';
import { feeFor, money, membershipTypes } from './views-org.js';
import { myAssociationsList } from './views-join.js';
import { loadReportStates, reportBadge } from './views-reports.js';
import { phoneFrom } from './import-members.js';
import { can } from './perms.js';

// What other associations may see of this membership. Written whenever an officer saves or opens a member.
export function membershipLink(org, u) {
  return {
    orgId: org.id, orgName: org.name || org.id, membership: u.membership || '', active: !!u.active,
    updatedAt: new Date().toISOString(),
  };
}

const pct = x => `${Math.round(x * 100)}%`;
// A date with its year, for things that can be years ago: "1 Oct 2014".
const fmtLong = d => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const ORDER = { map: f => COMPS.map(c => c.key).map(f) };   // the association's groups, in its order
const ymd = iso => (iso || '').slice(0, 10);

// The same page serves a member looking at their own profile (`self`): read-only, only what was
// published to them, with a link to edit their own details.
export async function viewMember(ctx, pid, { self = false } = {}) {
  const { store } = ctx;
  const today = todayLocal();
  // An admin without Members (Allocate or Availabilities only) sees the profile, contact details included, but changes nothing.
  const manage = self || can(ctx.S, 'members');
  const editAvail = !self && (manage || can(ctx.S, 'availability'));
  const u = self ? ctx.S.umpire : store.getUmpireByPid ? await store.getUmpireByPid(pid) : (await store.listUmpires()).find(x => x.pid === pid);
  if (!u) return h('p', { class: 'notice warn' }, 'Member not found. ', h('a', { href: '/members' }, 'Back to Members'));

  // Everything at once: one round trip's wait, not one after another.
  const season = await store.getSeason();
  const [avail, rounds, withdrawals, gamesBy, othersRaw] = await Promise.all([
    season ? store.getAvailability(season.id, u.email) : null,
    store.listRounds(),
    !self && store.listWithdrawals ? store.listWithdrawals() : [],
    !self && store.gamesByRound ? store.gamesByRound() : null,
    store.listMemberships ? store.listMemberships(u.email).catch(e => { console.error('memberships', e); return []; }) : [],
  ]);

  // ---- appointments in this association: every round, every game day they are in
  const appts = [];
  const gameById = new Map();
  const shown = rounds.filter(r => !self || r.published);    // members only ever see published rounds
  const lists = gamesBy ? shown.map(r => gamesBy.get(r.id) || []) : await Promise.all(shown.map(r => store.listGames(r.id)));
  for (const [i, r] of shown.entries()) {
    const games = lists[i];
    for (const g of games) gameById.set(g.id, g);
    for (const g of games) {
      if (g.removed) continue;
      for (const d of g.days) {
        const onBoard = !self && allocFor(g, d.date).find(a => a && a.p === u.pid);
        const given = r.published && publishedAllocFor(r, g, d.date).find(a => a && a.p === u.pid);
        if (!onBoard && !given) continue;
        appts.push({ r, g, d, published: !!given, pu: !!((given || onBoard) || {}).pu });
      }
    }
  }
  appts.sort((a, b) => a.d.date.localeCompare(b.d.date));
  // A game goes to Past Appointments once its last day is over: a two-day game stays upcoming until day 2 is played.
  const upcoming = appts.filter(a => gameEnd(a.g) >= today);
  const past = appts.filter(a => gameEnd(a.g) < today && a.published);
  const gamesUmpired = new Set(past.map(a => a.g.id)).size;            // a two-day game counts once

  // ---- pull-outs and how reliably they keep published games
  const mine = withdrawals.filter(w => w.pid === u.pid || w.email === u.email);
  const label = g => (g ? `${gradeShort(g.grade)}: ${g.home.name} v ${g.away.name}` : '');
  const pulls = (self
    // A member sees the games they said they couldn't do, from their own record.
    ? ((avail && avail.declined) || []).map(x => ({ gameId: x.gameId, date: x.date, at: x.at, label: label(gameById.get(x.gameId)) }))
    : mine.flatMap(w => (w.games || []).map(ref => ({ ...ref, at: w.createdAt, restored: !!ref.restored }))))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  // By game: a two-day game, kept or pulled out of, counts once.
  const dropped = gameCount(pulls.filter(p => !p.restored));
  const kept = gameCount(appts.filter(a => a.published));
  const rate = kept + dropped ? kept / (kept + dropped) : null;

  // ---- membership: keep this association's line for others up to date, then read them all
  let others = [];
  try {
    if (!self && store.saveMembershipLink) store.saveMembershipLink(u.email, membershipLink(store.org, u)).catch(e => console.error(e));
    others = (othersRaw || []).filter(m => m.orgId !== store.org.id);
  } catch (e) { console.error('memberships', e); }

  // ---- availability this season: every upcoming playing date by competition, from the season calendar
  let rec = avail || (season ? { seasonId: season.id || 'manual', email: u.email, name: u.name, days: {} } : null);
  const byComp = new Map();
  for (const e of (season && season.calendar) || []) {
    const comp = e.comp || firstGroup();
    for (const date of e.dates || []) {
      if (date < today) continue;
      if (!byComp.has(comp)) byComp.set(comp, new Set());
      byComp.get(comp).add(date);
    }
  }
  for (const [k, set] of byComp) byComp.set(k, [...set].sort());
  const picks = ((avail && avail.picks) || []).filter(p => (p.dates || []).some(d => d >= today));

  // ---- layout
  const n = nameParts(u);
  const fee = feeFor(store.org, u.membership);
  const row = (label, value) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, label), h('span', {}, value || '—'));

  // Clicking a date steps it on, exactly like the officer's Availability sheet, and is marked as theirs.
  const NEXT = { none: 'yes', yes: 'no', no: 'none' };
  const LABEL = { yes: 'Available', no: 'Not Available', none: 'No Answer' };
  function availLine(c) {
    const dates = byComp.get(c.key);
    const line = h('div', { class: 'avail-line' });
    const draw = () => {
      const v = d => (rec.days || {})[availKey(c.key, d)] || 'none';
      const yes = dates.filter(d => v(d) === 'yes').length, no = dates.filter(d => v(d) === 'no').length;
      setChildren(line,
        h('div', {}, h('strong', {}, c.label), h('span', { class: 'muted' }, ` · ${yes} available · ${no} not available · ${dates.length - yes - no} no answer`)),
        h('div', { class: 'date-chips' }, dates.map(d => {
          const st = v(d);
          const b = h('button', { type: 'button', class: 'chip date-btn ' + ({ yes: 'ok', no: 'no', none: 'muted-chip' })[st], 'data-date': d,
            title: `${fmtDay(d)}: ${LABEL[st]}${(rec.edited || {})[availKey(c.key, d)] ? ' (set by the association)' : ''}. Click to change.` },
            `${fmtDay(d)} ${({ yes: '✓', no: '✗', none: '–' })[st]}`);
          if (!editAvail) { b.disabled = true; b.classList.add('readonly'); return b; }     // shown; changed on My availability, or by an admin who may
          b.onclick = async () => {
            b.disabled = true;
            const key = availKey(c.key, d), to = NEXT[st];
            const days = { ...(rec.days || {}) }, edited = { ...(rec.edited || {}), [key]: true };
            if (to === 'none') delete days[key]; else days[key] = to;
            const next = { ...rec, days, edited, updatedAt: new Date().toISOString() };
            try { await store.saveAvailability(next); rec = next; draw(); }
            catch (e) { console.error(e); toast(e.message || String(e), 'err'); b.disabled = false; }
          };
          return b;
        })));
    };
    draw();
    return line;
  }

  // Membership type, from the list set in Settings; the fee follows the type.
  const types = membershipTypes(store.org);
  const typeBox = h('span', { class: 'status-box' });
  const drawType = () => {
    const f = feeFor(store.org, u.membership);
    const sel = h('select', { class: 'in-sm', 'aria-label': 'Membership Type' }, h('option', { value: '' }, '\u2014'),
      types.map(t => h('option', { value: t.name, selected: u.membership === t.name }, t.name)));
    sel.onchange = busy(sel, async () => {
      u.membership = sel.value;
      await store.saveUmpire({ ...u, updatedAt: new Date().toISOString() });
      if (store.saveMembershipLink) store.saveMembershipLink(u.email, membershipLink(store.org, u)).catch(e => console.error(e));
      drawType(); toast('Saved', 'ok');
    });
    setChildren(typeBox, !manage ? h('span', {}, u.membership || '\u2014') : types.length ? sel : h('span', { class: 'muted' }, 'No membership types yet'), f ? h('span', { class: 'muted' }, money(f)) : null);
  };
  drawType();

  // Membership status: approve or turn down someone who has just registered; otherwise active or inactive.
  const statusBox = h('div', { class: 'status-box' });
  const saveStatus = async (patch, msg) => {
    Object.assign(u, patch);
    await store.saveUmpire({ ...u, updatedAt: new Date().toISOString() });
    if (store.saveMembershipLink) store.saveMembershipLink(u.email, membershipLink(store.org, u)).catch(e => console.error(e));
    drawStatus();
    toast(msg, 'ok');
  };
  function drawStatus() {
    const btn = (label, cls, fn) => { if (!manage) return null; const b = h('button', { type: 'button', class: `btn small ${cls}` }, label); b.onclick = busy(b, fn); return b; };
    const m = membershipOf(u);
    const set = (kind, msg) => saveStatus(MEMBER_CHANGE[kind](u), msg);
    setChildren(statusBox,
      // Membership: waiting for approval, member, suspended or rejected.
      h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'Membership'), h('div', { class: 'status-line' },
        h('span', { class: 'chip ' + MEMBERSHIP_CHIP[m] }, MEMBERSHIP_LABEL[m]),
                m === 'applied' && [btn('Approve', 'primary', () => set('approve', 'Approved as a member')), ' ',
          btn('Reject', 'danger', () => set('reject', 'Application rejected'))],
        m === 'member' && btn('Suspend', 'danger', () => set('suspend', 'Membership suspended')),
        m === 'suspended' && btn('Lift suspension', 'primary', () => set('unsuspend', 'Suspension lifted')),
        (m === 'rejected' || m === 'nonmember') && btn('Approve as member', 'primary', () => set('approve', 'Approved')))),
      // Umpiring: from this season's availability, not set by hand.
      m === 'member' && h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'Umpiring'), h('div', {},
        h('span', { class: 'chip ' + (isActiveUmpire(u, avail) ? 'ok' : 'muted-chip') }, isActiveUmpire(u, avail) ? 'Active Umpire' : 'Inactive Umpire'),
        h('div', { class: 'muted small umpiring-why' }, isActiveUmpire(u, avail) ? 'Available to at least one date this season' : 'No date marked Available this season'))));
  }
  drawStatus();

  // One row per game, with all its days ("Sat, 28 Nov & Sat, 5 Dec").
  const apptRow = a => h('li', { class: 'row-between' },
    h('span', {}, h('strong', {}, (a.dates || [a.d.date]).map(fmtDay).join(' & ')), ' ', h('span', { class: 'chip' }, compLabel(compKeyOf(a.g))), ' ',
      h('span', { class: 'chip grade' }, gradeShort(a.g.grade)), ` ${a.g.home.name} v ${a.g.away.name}`,
      a.g.days.length > 1 && (a.dates || []).length === 1 ? h('span', { class: 'muted' }, ` · Day ${a.d.day}`) : null),
    h('span', {}, a.pu && h('span', { class: 'chip pu' }, 'Player Umpire'), ' ',
      a.d.date >= today && !a.published && h('span', { class: 'chip muted-chip' }, 'Not Published Yet'),
      !self && h('a', { class: 'muted small', href: `/round/${a.r.id}` }, ' Open')));

  const stat = (big, label) => h('div', { class: 'stat' }, h('strong', {}, big), h('span', { class: 'muted' }, label));

  return h('div', { class: 'member-profile' },
    self ? pageHead({ title: u.name || `${n.firstName} ${n.lastName}`, actions: h('a', { class: 'btn primary', href: '/profile/edit' }, 'Edit my details') })
      : pageHead({ back: manage ? { href: '/members', label: 'Members' } : can(ctx.S, 'availability') ? { href: '/availability', label: 'Availabilities' } : { href: '/allocate', label: 'Allocate' }, title: u.name || `${n.firstName} ${n.lastName}` }),

    h('div', { class: 'stats' },
      stat(String(gamesUmpired), gamesUmpired === 1 ? 'Game Umpired Here' : 'Games Umpired Here'),
      stat(String(gameCount(upcoming)), 'Upcoming Appointments'),
      stat(String(dropped), dropped === 1 ? 'Pull-Out' : 'Pull-Outs'),
      stat(rate === null ? '—' : pct(rate), 'Fulfilment Rate')),

    h('section', { class: 'card' }, h('h2', {}, 'Membership'),
      row('First Name', n.firstName), row('Last Name', n.lastName), row('Email', u.email), row('Mobile', phoneFrom(u.phone)),
      row('Date of Birth', fmtLong(u.dob)), row('Address', u.address),
      row('Accreditation No.', u.accreditation), row('Accreditation Provider', u.accreditationProvider),
      joinSettings(store.org).custom.map(q => row(q.label, (u.answers || {})[q.key])),
      self
        ? [row('Membership Type', u.membership ? `${u.membership}${feeFor(store.org, u.membership) ? ` · ${money(feeFor(store.org, u.membership))}` : ''}` : ''),
           h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'Status'), h('span', {}, h('span', { class: 'chip ' + STATUS_CHIP[memberStatus(u, avail)] }, STATUS_LABEL[memberStatus(u, avail)]))),
           h('p', { class: 'muted small' }, 'The association sets your membership and membership type; you are an Active umpire once you say Available to a date. Your date of birth, address and mobile are only visible to them.')]
        : [h('div', { class: 'kv' }, h('span', { class: 'muted' }, 'Membership Type'), typeBox),
           statusBox,
           h('p', { class: 'muted small' }, manage ? 'Members keep their own details up to date. You set their status and membership type.' : 'Members keep their own details up to date.')]),

    h('section', { class: 'card' }, h('h2', {}, 'Availability'),
      !season ? h('p', { class: 'muted' }, 'No season set up yet.')
        : !byComp.size && !picks.length ? h('p', { class: 'muted' }, 'No playing dates left this season.')
        : h('div', {},
          self ? h('p', { class: 'muted small' }, 'To change it, go to ', h('a', { href: '/' }, 'My Availability'), '.')
            : editAvail ? h('p', { class: 'muted small' }, 'Click a date to change it: Available → Not available → no answer. Changes you make are marked as set by the officer.') : null,
          ORDER.map(k => COMPS.find(c => c.key === k)).filter(c => c && byComp.has(c.key)).map(c => availLine(c)),
          picks.length > 0 && h('div', { class: 'avail-line' },
            h('div', {}, h('strong', {}, (store.org.playerUmpire && store.org.playerUmpire.title) || 'Player Umpire'), h('span', { class: 'muted' }, ` · ${picks.length} game${picks.length === 1 ? '' : 's'} chosen`)),
            h('ul', { class: 'plain muted small' }, picks.map(p => h('li', {}, `${p.dates.map(fmtDay).join(' & ')} · ${gradeShort(p.grade)} · ${p.label}`)))))),

    h('section', { class: 'card' }, h('h2', {}, `Upcoming Appointments (${gameCount(upcoming)})`),
      upcoming.length ? h('ul', { class: 'plain appt-list' }, byGame(upcoming).map(apptRow)) : h('p', { class: 'muted' }, 'None.')),

    h('section', { class: 'card' }, h('h2', {}, `Past Appointments (${gamesUmpired})`),
      past.length ? h('ul', { class: 'plain appt-list' }, byGame([...past].reverse()).map(apptRow)) : h('p', { class: 'muted' }, 'None yet.')),

    h('section', { class: 'card' }, h('h2', {}, `Pull-outs (${gameCount(pulls)})`),
      h('p', { class: 'muted small' }, self ? 'Published games you said you could not do. Fulfilment rate is the share of your published games you kept.' : 'Published games they later said they could not do. Fulfilment rate is the share of their published games they kept.'),
      pulls.length ? h('ul', { class: 'plain appt-list' }, byGame(pulls).map(p => h('li', { class: 'row-between' },
        h('span', {}, h('strong', {}, p.dates.map(fmtDay).join(' & ')), ` ${p.label || ''}`),
        h('span', { class: 'muted small' }, p.restored ? 'Taken Back' : p.at ? `Pulled out ${fmtLong(ymd(p.at))}` : 'Pulled Out'))))
        : h('p', { class: 'muted' }, 'None.')),

    h('section', { class: 'card' }, h('h2', {}, 'Other Associations'),
      h('p', { class: 'muted small' }, self ? 'Your memberships with other associations using Third Umpire. Only the membership is shared between them.' : 'Membership only. Their availability and appointments elsewhere are not shared.'),
      others.length ? h('ul', { class: 'plain appt-list' }, others.map(m => h('li', { class: 'row-between' },
        h('span', {}, h('strong', {}, m.orgName || m.orgId), m.membership ? h('span', { class: 'muted' }, ` · ${m.membership}`) : null,
          null),
        h('span', { class: 'chip ' + (m.active ? 'ok' : 'muted-chip') }, m.active ? 'Active' : 'Past'))))
        : h('p', { class: 'muted' }, 'No other memberships on record.')),

    !self && manage && deleteCard());

  // Taking someone off this association's list. Their own record and other memberships stay. Someone who is on a
  // game here (past or upcoming) stays, so the games keep their umpire: suspend them instead.
  function deleteCard() {
    const onGames = gameCount(appts);
    const name = u.name || u.email;
    const btn = h('button', { class: 'btn danger', type: 'button', disabled: onGames > 0 }, 'Delete member');
    btn.onclick = busy(btn, async () => {
      if (!await ask(`Delete ${name} from ${store.org.name || 'this association'}? They come off your Members list and can no longer give availability here. This cannot be undone, but you can add them again later.`, { ok: 'Delete member', danger: true })) return;
      try { await store.deleteUmpire(u.email); }
      catch (e) { console.error(e); toast(`Could not delete ${name} (${e.message || e})`, 'err'); return; }
      toast(`${name} deleted from ${store.org.name || 'the association'}`, 'ok');
      if (ctx.refreshPending) ctx.refreshPending();
      ctx.go('/members');
    });
    return h('section', { class: 'card delete-member' }, h('h2', {}, 'Delete Member'),
      h('p', { class: 'muted small' }, onGames
        ? `${name} is on ${onGames} game${onGames === 1 ? '' : 's'} here, so they stay on the list to keep those games' umpire. To stop them umpiring, suspend their membership above.`
        : `Takes ${name} off ${store.org.name || 'this association'}'s list. Their own details and memberships with other associations are not affected.`),
      h('p', {}, btn));
  }
}

// ---------------------------------------------------------------------------------------------
// A member's own profile. Personal details are theirs and the same everywhere; everything about a
// membership (type, status, games, pull-outs, fulfilment) belongs to one association,
// so it is shown per association. Availability and upcoming games are on their home page instead.
export async function viewMyProfile(ctx) {
  const { store, S } = ctx;
  const me = S.umpire;
  const today = todayLocal();
  const n = nameParts(me);
  const row = (label, value) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, label), h('span', {}, value || '—'));

  // Every association they are a member of (not just the one open now).
  const orgs = store.listMyOrgs ? await store.listMyOrgs(S.user.email) : [store.org];
  const list = orgs.length ? orgs : [store.org];
  const sections = await Promise.all(list.map(async org => {
    const view = store.memberView ? store.memberView(org.id) : store;
    try {
      const u = await view.getUmpire(S.user.email);
      if (!u) return null;                                             // an officer there, not a member
      return await membershipSection(org, view, u, today);
    } catch (e) { console.error('membership', org.id, e); return null; }
  }));

  const assocList = await myAssociationsList(ctx).catch(e => { console.warn('associations', e); return null; });
  return h('div', { class: 'member-profile' },
    pageHead({ title: me.name || `${n.firstName} ${n.lastName}`, actions: h('a', { class: 'btn primary', href: '/profile/edit' }, 'Edit my details') }),
    h('section', { class: 'card' }, h('h2', {}, 'My Details'),
      row('First Name', n.firstName), row('Last Name', n.lastName), row('Email', me.email), row('Mobile', phoneFrom(me.phone)),
      row('Date of Birth', fmtLong(me.dob)), row('Address', me.address),
      row('Accreditation No.', me.accreditation), row('Accreditation Provider', me.accreditationProvider),
      h('p', { class: 'muted small' }, 'Your date of birth, address and mobile are only visible to your associations.')),
    sectionHead('My Associations'),
    assocList && h('section', { class: 'card' }, assocList),
    sections.filter(Boolean),
    !sections.some(Boolean) && h('p', { class: 'muted' }, 'No memberships yet.'));
}

// The profile of someone who is not a member of any association yet (a new sign-up, or an officer with no
// membership): every detail an association can ask for, as it stands, with a way to add or change any of it.
export async function viewPersonProfile(ctx) {
  const { store, S } = ctx;
  const email = S.user.email;
  const mine = { current: (store.getProfile ? await store.getProfile(email) : null) || {} };
  const FIELDS = [['phone', 'Mobile', 'tel'], ['dob', 'Date of Birth', 'date'], ['address', 'Address', 'text'],
    ['accreditation', 'Umpire Accreditation Number', 'text'], ['accreditationProvider', 'Accreditation Provider', 'text']];
  const root = h('div', { class: 'member-profile' });
  const assocList = await myAssociationsList(ctx).catch(e => { console.warn('associations', e); return null; });
  let editing = false;
  const draw = () => {
    const p = mine.current, n = nameParts(p);
    const row = (label, value) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, label), h('span', {}, value || '—'));
    if (!editing) {
      setChildren(root,
        pageHead({ title: p.name || `${n.firstName} ${n.lastName}`.trim() || 'My Details',
          actions: h('button', { class: 'btn primary', type: 'button', onclick: () => { editing = true; draw(); } }, 'Edit my details') }),
        h('section', { class: 'card' }, h('h2', {}, 'My Details'),
          row('First Name', n.firstName), row('Last Name', n.lastName), row('Email', email), row('Mobile', phoneFrom(p.phone)),
          row('Date of Birth', fmtLong(p.dob)), row('Address', p.address),
          row('Accreditation No.', p.accreditation), row('Accreditation Provider', p.accreditationProvider),
          h('p', { class: 'muted small' }, 'Your date of birth, address and mobile are only visible to the associations you join.')),
        sectionHead('My Associations'),
        h('section', { class: 'card' },
          assocList || [h('p', { class: 'muted' }, 'You are not in an association yet.'),
            h('a', { class: 'btn primary', href: '/associations' }, 'Join an Association')]));
      return;
    }
    const first = h('input', { required: true, ...NAME_RULE, value: n.firstName, autocomplete: 'given-name' });
    const last = h('input', { required: true, ...NAME_RULE, value: n.lastName, autocomplete: 'family-name' });
    const inputs = FIELDS.map(([k, label, type]) => [k, label, (k === 'accreditationProvider' ? providerInput(p[k] || '') : h('input', { type, value: p[k] || '', placeholder: 'Optional' }))]);
    const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Save');
    setChildren(root, pageHead({ title: 'Edit My Details' }), h('form', { class: 'card narrow', onsubmit: busy(btn, async e => {
      e.preventDefault();
      const next = { email, firstName: first.value.trim(), lastName: last.value.trim(), name: `${first.value.trim()} ${last.value.trim()}`.trim() };
      for (const [k, , el] of inputs) next[k] = el.value.trim();
      await store.saveProfile(next);
      mine.current = { ...mine.current, ...next };
      editing = false; toast('Details saved'); draw();
    }) },
    h('div', { class: 'two-up' }, h('label', {}, 'First Name', first), h('label', {}, 'Last Name', last)),
    inputs.map(([, label, el]) => h('label', {}, label, el)),
    h('p', {}, btn, ' ', h('button', { class: 'btn', type: 'button', onclick: () => { editing = false; draw(); } }, 'Cancel'))));
  };
  draw();
  return root;
}

async function membershipSection(org, view, u, today) {
  const season = await view.getSeason();
  const [avail, rounds] = await Promise.all([season ? view.getAvailability(season.id, u.email) : null, view.listRounds()]);
  // Published games they were given there.
  const appts = [];
  const gameById = new Map();
  for (const r of rounds.filter(r => r.published)) {
    for (const g of await view.listGames(r.id)) {
      gameById.set(g.id, g);
      if (g.removed) continue;
      for (const d of g.days) {
        const a = publishedAllocFor(r, g, d.date).find(x => x && x.p === u.pid);
        if (a) appts.push({ r, g, d, pu: !!a.pu });
      }
    }
  }
  appts.sort((a, b) => b.d.date.localeCompare(a.d.date));
  const past = appts.filter(a => gameEnd(a.g) < today);          // a two-day game only once day 2 is over
  const gamesUmpired = new Set(past.map(a => a.g.id)).size;
  const reports = await loadReportStates(view, org, u.email, u.pid);       // where each game's match report stands (null when reports are off)
  const pulls = ((avail && avail.declined) || []).map(x => ({ ...x, g: gameById.get(x.gameId) })).sort((a, b) => b.date.localeCompare(a.date));
  const rate = gameCount(appts) + gameCount(pulls) ? gameCount(appts) / (gameCount(appts) + gameCount(pulls)) : null;
  const status = [STATUS_LABEL[memberStatus(u, avail)], STATUS_CHIP[memberStatus(u, avail)]];


  const stat = (big, label) => h('div', { class: 'stat' }, h('strong', {}, big), h('span', { class: 'muted' }, label));
  const kv = (label, ...v) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, label), h('span', {}, ...v));
  const gameText = a => `${gradeShort(a.g.grade)}: ${a.g.home.name} v ${a.g.away.name}${a.g.days.length > 1 ? ` · Day ${a.d.day}` : ''}`;

  return h('section', { class: 'card assoc-card' },
    h('div', { class: 'row-between' }, h('h2', {}, org.name || org.id), h('span', { class: 'chip ' + status[1] }, status[0])),
    kv('Membership Type', u.membership || '\u2014'),
    h('div', { class: 'stats' },
      stat(String(gamesUmpired), gamesUmpired === 1 ? 'Game Umpired' : 'Games Umpired'),
      stat(String(gameCount(pulls)), gameCount(pulls) === 1 ? 'Pull-Out' : 'Pull-Outs'),
      stat(rate === null ? '—' : pct(rate), 'Fulfilment Rate')),
    h('details', {},
      h('summary', {}, `Past Appointments (${gamesUmpired})`),
      past.length ? h('ul', { class: 'plain appt-list' }, byGame(past).map(a => {
        const badge = reportBadge(reports, a.r.id, a.g);
        return h('li', { class: 'appt-past' },
          h('div', { class: 'row-between' }, h('span', {}, h('strong', {}, a.dates.map(fmtDay).join(' & ')), ' ', gameText(a)), a.pu && h('span', { class: 'chip pu' }, 'Player Umpire')),
          badge);
      }))
        : h('p', { class: 'muted' }, 'None yet.')),
    pulls.length > 0 && h('details', {},
      h('summary', {}, `Games I said I couldn't do (${gameCount(pulls)})`),
      h('ul', { class: 'plain appt-list' }, byGame(pulls).map(p => h('li', {}, h('strong', {}, p.dates.map(fmtDay).join(' & ')), ' ', p.g ? `${gradeShort(p.g.grade)}: ${p.g.home.name} v ${p.g.away.name}` : '')))));
}

// The last day of a game (day 2 of a two-day game).
function gameEnd(g) { return (g.days || []).reduce((m, d) => (d.date > m ? d.date : m), ''); }
