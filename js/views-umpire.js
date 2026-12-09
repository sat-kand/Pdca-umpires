// Screens for umpires: sign-in, profile, availability, my appointments.

import { reportsDueSection } from './views-reports.js';
import { installBanner } from './install.js';
import { CONFIG } from './config.js';
import { agreeLine } from './legal.js';
import { h, NAME_RULE, providerInput, toast, busy, todayLocal, mapsLink, setChildren, ask , pageHead, sectionHead } from './ui.js';
import { recordWithdrawal } from './withdrawals.js';
import { PLAYER_UMPIRE_COMPS, playerUmpireAllowed } from './player-umpire.js';
import { newDatesFor, newDatesBanner } from './notify.js';
import { groupOpen, fmtDay, fmtRange, gradeShort, compareGrades, allocFor, publishedAllocFor, newPid, emailKey, upcomingDates, byMonth, availKey, compKeyOf, compLabel, nameParts, fullName, COMPS, groupNeedsUmpires, needsUmpires, membershipOf, joinSettings } from './logic.js';
import { otherAssociationsCard, pendingCard, standingChip, cancelButton, joinBtn } from './views-join.js';

export function viewLogin(ctx) {
  const { store, S } = ctx;
  const live = store.mode !== 'demo' || store.demoCodes;            // demo mode signs straight in, unless testing the code screen
  let pending = null;                                                 // { email, at }: a code was sent; kept over a reload
  try { pending = JSON.parse(sessionStorage.getItem('tu-code') || 'null'); } catch { /* no storage */ }
  if (pending && Date.now() - pending.at > 60 * 60 * 1000) pending = null;
  let last = '';
  try { last = (S && S.linkProblem && localStorage.getItem('pdca-last-email')) || ''; } catch { /* no storage */ }
  const email = h('input', { type: 'email', required: true, placeholder: 'you@example.com', autocomplete: 'email', id: 'login-email', value: (pending && pending.email) || last });
  const msg = h('div');
  // An old emailed link that did not work: say why; the way out is the form below.
  const problem = S && S.linkProblem ? h('p', { class: 'notice warn', role: 'alert' }, S.linkProblem) : h('span');
  const btn = h('button', { class: 'btn primary wide', type: 'submit' }, live ? 'Email me a code' : 'Sign in (demo)');
  const gLogo = () => { const t = document.createElement('template'); t.innerHTML = '<svg class="g-logo" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.9-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>'; return t.content.firstChild; };
  const google = store.signInGoogle && h('button', { class: 'btn wide google-btn', type: 'button' }, gLogo(), h('span', {}, 'Continue with Google'));
  if (google) google.onclick = busy(google, async () => { await store.signInGoogle(); });

  const remember = v => { try { v ? sessionStorage.setItem('tu-code', JSON.stringify(v)) : sessionStorage.removeItem('tu-code'); } catch { /* fine */ } };
  const friendly = e => {
    const m = (e && e.message) || String(e);
    if (/expired|invalid|otp/i.test(m)) return 'That code did not work. Use the code from the newest email, or send a new one.';
    const wait = /after (\d+) seconds?/i.exec(m);
    if (wait) return `Please wait ${wait[1]} seconds before asking for another code.`;
    if (/rate limit/i.test(m)) return 'Too many codes asked for. Please wait a few minutes and try again.';
    return m;
  };

  // Step 1: the email address.
  const step1 = h('form', { class: 'email-signin', onsubmit: busy(btn, async e => {
    e.preventDefault();
    const addr = emailKey(email.value);
    if (!live) { await store.sendLink(addr); return; }
    try { await store.sendCode(addr); } catch (err) { setChildren(msg, h('p', { class: 'notice warn', role: 'alert' }, friendly(err))); return; }
    if (S) S.linkProblem = '';
    problem.remove();
    pending = { email: addr, at: Date.now() }; remember(pending);
    showCode();
  }) }, h('label', {}, 'Email Address', email), btn);

  // Step 2: the code from the email, typed in this same tab.
  const step2 = h('div', { class: 'code-step' });
  // While typing the code, Google is out of the way: the only button is the one that uses the code.
  // Installed Android app: Google's own button replaces ours once it is ready, so signing in never leaves the app.
  const googleSlot = h('div', { class: 'google-slot' });
  const googleBlock = h('div', { class: 'google-block' }, google ? [google, googleSlot, h('div', { class: 'or-line' }, h('span', {}, 'or sign in with your email'))] : null);
  if (google && store.inPageGoogle) {
    store.inPageGoogle(googleSlot, e => setChildren(msg, h('p', { class: 'notice warn', role: 'alert' }, friendly(e)))).then(ok => { if (ok) google.hidden = true; });
  }
  const showCode = () => {
    setChildren(msg);
    const code = h('input', { id: 'login-code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]*', maxlength: 10, required: true,
      placeholder: '123456', 'aria-label': 'Code from the email', class: 'code-input' });
    const verifyBtn = h('button', { class: 'btn primary wide', type: 'submit' }, 'Sign in');
    const err = h('div');
    const resend = h('button', { class: 'link', type: 'button' }, 'Send a new code');
    let tick = null;
    const cooldown = secs => {
      clearInterval(tick); resend.disabled = true;
      const end = Date.now() + secs * 1000;
      const draw = () => { const left = Math.ceil((end - Date.now()) / 1000); if (left <= 0) { clearInterval(tick); resend.disabled = false; resend.textContent = 'Send a new code'; } else resend.textContent = `Send a new code (${left}s)`; };
      draw(); tick = setInterval(draw, 1000);
    };
    cooldown(Math.max(0, 60 - Math.round((Date.now() - pending.at) / 1000)));
    const verify = busy(verifyBtn, async e => {
      if (e) e.preventDefault();
      const token = code.value.replace(/\D/g, '');
      if (token.length < 6) { setChildren(err, h('p', { class: 'notice warn', role: 'alert' }, 'Type the 6-digit code from the email.')); return; }
      setChildren(err);
      try { await store.verifyCode(pending.email, token); remember(null); clearInterval(tick); }
      catch (e2) { setChildren(err, h('p', { class: 'notice warn', role: 'alert' }, friendly(e2))); code.select(); }
    });
    code.oninput = () => { const d = code.value.replace(/\D/g, ''); if (d !== code.value) code.value = d; if (d.length === 6) verify(); };
    resend.onclick = busy(resend, async () => {
      try { await store.sendCode(pending.email); pending.at = Date.now(); remember(pending); cooldown(60); setChildren(err, h('p', { class: 'notice ok' }, 'A new code is on its way. Use the newest one.')); }
      catch (e2) { setChildren(err, h('p', { class: 'notice warn', role: 'alert' }, friendly(e2))); }
    });
    const change = h('button', { class: 'link', type: 'button', onclick: () => { clearInterval(tick); pending = null; remember(null); step2.replaceWith(step1); googleBlock.hidden = false; setTimeout(() => email.focus(), 0); } }, 'Use a different email');
    setChildren(step2,
      h('p', {}, 'We emailed a 6-digit code to ', h('strong', {}, pending.email), '. Type it here to sign in.'),
      h('form', { onsubmit: verify }, h('label', {}, 'Code', code), verifyBtn),
      err,
      h('p', { class: 'code-links small' }, resend, h('span', { class: 'muted' }, ' · '), change),
      h('p', { class: 'muted small' }, 'Not there? Check your spam folder. The code works for an hour.'));
    if (step1.parentNode) step1.replaceWith(step2);
    googleBlock.hidden = true;
    setTimeout(() => code.focus(), 0);
  };

  // A phone (installed app or mobile browser): one screen over the ground photo, where only the frosted panel changes
  // (start → email → code), so signing in never feels like moving to another page. Wider screens keep the card.
  const phone = typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches;
  let card;
  if (phone) {
    const panel = h('div', { class: 'tl-panel' });
    const show = step => { setChildren(panel, step); step.classList.remove('tl-in'); void step.offsetWidth; step.classList.add('tl-in'); };
    const back = h('button', { class: 'tl-back', type: 'button' }, '\u2039 Back');
    const emailStep = h('div', { class: 'tl-step' }, back, step1, msg);
    const start = h('div', { class: 'tl-step' },
      google, googleSlot,
      live && h('button', { class: 'btn wide tl-ghost', type: 'button', onclick: () => { show(emailStep); setTimeout(() => email.focus(), 250); } }, 'Sign in with my email'),
      !live && step1);
    back.onclick = () => { const change = step2.isConnected && step2.querySelector('.code-links .link:last-child'); if (change) change.click(); else show(start); };
    // While the code is being typed, Back goes back to the email (the code screen's own "use a different email").
    const envLabel = { staging: 'Staging', dev: 'Dev' }[CONFIG.env];
    card = h('div', { class: 'tl-landing' },
      h('div', { class: 'tl-top' },
        h('div', { class: 'tl-brand' }, h('img', { src: '/img/logo-badge.png', alt: '', width: 60, height: 60 }), h('strong', {}, CONFIG.appName),
          envLabel && h('span', { class: `env-chip env-${CONFIG.env}` }, envLabel)),
        h('h1', {}, 'Your umpiring, in one place'),
        h('p', {}, 'Availability, appointments and match reports for your association.')),
      h('div', { class: 'tl-bottom' }, problem, panel,
        h('p', { class: 'tl-trust' }, 'No password stored · Never sold · ', h('a', { href: '/privacy' }, 'How we keep it safe')),
        agreeLine()));
    show(pending && live ? emailStep : start);
    if (!live) panel.prepend(h('p', { class: 'tl-demo' }, 'Demo mode: no email is sent. Use admin@demo.test, or umpire1@demo.test … umpire10@demo.test.'));
  } else {
    card = h('div', { class: 'card narrow signin-card' },
    h('h1', {}, 'Sign in'),
    problem,
    !live && h('p', { class: 'muted' }, 'Demo mode: no email is sent. Type any address to continue. Use admin@demo.test for the appointments officer view, or umpire1@demo.test … umpire10@demo.test for sample umpires.'),
    google ? googleBlock : live && h('p', { class: 'muted' }, 'Enter your email address and we will email you a code to sign in.'),
    step1, msg, agreeLine());
  }
  if (pending && live) showCode();
  const formOut = card;
  if (!(CONFIG.passwordLogin && store.signInPassword)) return formOut;
  // Staging only: the test accounts used by the automated tests.
  const pwEmail = h('input', { type: 'email', id: 'pw-email', autocomplete: 'username', placeholder: 'test-...@thirdumpire.test', required: true });
  const pwPass = h('input', { type: 'password', id: 'pw-password', autocomplete: 'current-password', required: true });
  const pwBtn = h('button', { class: 'btn', type: 'submit', id: 'pw-submit' }, 'Sign in with password');
  const pwForm = h('form', { class: 'card narrow test-login', onsubmit: busy(pwBtn, async e => { e.preventDefault(); await store.signInPassword(emailKey(pwEmail.value), pwPass.value); }) },
    h('h2', {}, 'Test Accounts (staging only)'),
    h('p', { class: 'muted small' }, 'For the automated tests. Real sign-in is by email link or Google, above.'),
    h('label', {}, 'Email', pwEmail), h('label', {}, 'Password', pwPass), pwBtn);
  if (phone) { card.append(h('div', { class: 'tl-test' }, pwForm)); return card; }      // inside the landing, below the fold
  return h('div', {}, formOut, pwForm);
}

export async function viewProfile(ctx) {
  const { store, S, go, refreshUser } = ctx;
  const existing = S.umpire;
  const was = nameParts(existing || {});
  const first = h('input', { required: true, ...NAME_RULE, value: was.firstName, autocomplete: 'given-name' });
  const last = h('input', { required: true, ...NAME_RULE, value: was.lastName, autocomplete: 'family-name' });
  const dob = h('input', { type: 'date', value: existing?.dob || '' });
  const address = h('input', { value: existing?.address || '', placeholder: 'Optional', autocomplete: 'street-address' });
  const phone = h('input', { type: 'tel', value: existing?.phone || '', placeholder: 'Optional', autocomplete: 'tel' });
  const accreditation = h('input', { value: existing?.accreditation || '', placeholder: 'Optional' });
  const provider = providerInput(existing?.accreditationProvider || '');
  // Signing up asks only for what is needed (a name); the rest is added later from the profile.
  const btn = h('button', { class: 'btn primary', type: 'submit' }, existing ? 'Save' : 'Apply');
  return h('form', { class: 'card narrow', onsubmit: busy(btn, async e => {
    e.preventDefault();
    const names = { firstName: first.value.trim(), lastName: last.value.trim(), name: fullName(first.value, last.value) };
    await store.saveUmpire(existing
      ? { ...names, pid: existing.pid, email: S.user.email, dob: dob.value, address: address.value.trim(), phone: phone.value.trim(),
          accreditation: accreditation.value.trim(), accreditationProvider: provider.value.trim(), active: existing.active, updatedAt: new Date().toISOString() }
      : { ...names, pid: newPid(), email: S.user.email, active: S.isAdmin, updatedAt: new Date().toISOString() });
    await refreshUser();
    toast('Details saved');
    go(existing ? '/profile' : S.isAdmin ? '/my' : '/');
  }) },
  h('h1', {}, existing ? 'Your Details' : 'Welcome'),
  !existing && h('p', { class: 'muted' }, `Apply to join ${(store.org && store.org.name) || 'the association'}. You can add the rest of your details later from your profile.`),
  h('div', { class: 'two-up' }, h('label', {}, 'First Name', first), h('label', {}, 'Last Name', last)),
  existing && [h('label', {}, 'Date of Birth', dob),
  h('label', {}, 'Address', address),
  h('label', {}, 'Mobile', phone),
  h('div', { class: 'two-up' }, h('label', {}, 'Umpire Accreditation Number', accreditation), h('label', {}, 'Accreditation Provider', provider)),
  h('p', { class: 'muted small' }, 'Your date of birth, address and mobile are only visible to your association.')],
  h('p', {}, btn, ' ', existing && h('a', { class: 'btn', href: '/profile' }, 'Cancel')));
}

// The umpire's one and only page: upcoming appointments (if any) and the
// season's availability, answered with two buttons per day and one Save.
const availTitle = () => pageHead({ title: 'My Availability', cls: 'avail-title' });

// One "My Appointments" list for every association the umpire is in, soonest first. Each association adds its
// own games (main = the open association, extra = the others); with more than one, each game says whose it is.
// (the association the page opened on; set by viewMy)
let ctxOrgId = () => '';
function apptHost() {
  const head = h('h2', { class: 'page-h appt-head' }, 'My Appointments');
  const list = h('ul', { class: 'plain appt-list-all' });
  const host = { head, list, main: [], extra: [],
    render() {
      const all = [...host.main, ...host.extra].sort((a, b) => (a.dataset.sort || '').localeCompare(b.dataset.sort || ''));
      setChildren(list, all);
      const orgs = new Set(all.map(el => el.dataset.org));
      const here = ctxOrgId();
      list.classList.toggle('multi-org', orgs.size > 1 || [...orgs].some(o => o !== here));   // say whose game it is when it is not only this association's
      head.hidden = list.hidden = !all.length;
      if (host.after) host.after(all.length);
    },
    // Where it goes when the page has no list of its own yet: above "My Availability".
    place(root) {
      if (head.isConnected) return;
      const at = root.querySelector(':scope > .page-head, :scope > section');
      if (at) at.before(head, list); else root.append(head, list);
    } };
  return host;
}
const apptOrgLine = name => h('div', { class: 'appt-org' }, name || '');
export async function viewMy(ctx, mode = 'availability') {
  const { store, S } = ctx;
  ctxOrgId = () => (store.org && store.org.id) || '';
  const u = S.umpire;
  if (!u) {
    const page = h('div', { class: 'narrow-page avail-page' }, availTitle(), h('section', { class: 'card avail-card' },
      h('div', { class: 'avail-head head-status' }, h('h2', {}, (store.org && store.org.name) || ''), standingChip({ officer: true, u: null }, store.org)),
      joinSettings(store.org).open
        ? [h('p', { class: 'muted' }, 'To give your own availability here, join the association first, the same as any umpire.'), joinBtn(store.org)]
        : h('p', { class: 'muted' }, 'Umpires are not joining this association through Third Umpire right now, so there is no availability to give.')));
    if (mode === 'appointments') return appointmentsPage(ctx, apptHost());
    await placeOtherOrgs(ctx, page, page.lastChild, S.user.email, store.org && store.org.id, null);
    return page;
  }
  const [season, rounds] = await Promise.all([store.getSeason(), store.listRounds()]);
  const root = h('div', { class: 'narrow-page avail-page' }, installBanner());
  // Everyone who is (or is asking to be) a member gives availability; that is what makes them an
  // Active umpire. Suspended and rejected people are not asked.
  const status = membershipOf(u);
  if (status === 'suspended' || status === 'rejected') {
    root.append(h('section', { class: 'card' }, h('h2', {}, (store.org && store.org.name) || 'Membership'),
      h('p', {}, status === 'suspended' ? 'Your membership is suspended at the moment. Contact the association if that is not right.' : 'Your application was not approved. Contact the association if you have questions.')));
    if (mode === 'appointments') return appointmentsPage(ctx, apptHost());
    const here = root.lastChild;
    await placeOtherOrgs(ctx, root, here, u.email, undefined, null);
    return root;
  }
  // Asked to join and not approved yet: nothing to answer until an officer approves, unless the association
  // says membership is not needed to umpire (then the form is open straight away).
  if (status === 'applied' && joinSettings(store.org).membershipRequired) {
    if (mode === 'appointments') return appointmentsPage(ctx, apptHost());
    const card = pendingCard(ctx, u);
    root.append(availTitle(), card);
    await placeOtherOrgs(ctx, root, card, u.email, undefined, null);
    return root;
  }
  // ---- what the umpire has already answered (needed by the appointments below as well)
  const existing = season ? await store.getAvailability(season.id, u.email) : null;
  // Two copies: what is saved, and what is on screen. Only the parts that are ticked are ever saved,
  // and "Unsaved changes" is worked out per part by comparing the two.
  const days = { ...((existing && existing.days) || {}) };
  let savedDays = { ...days };
  const keysOf = c => c.dates.map(d => availKey(c.comp, d));

  // How this member umpires: give their availability for the officer to allocate, choose games
  // themselves (player umpire), or both. Their chosen games are saved with their availability.
  // Player umpiring is never ticked for them: only by their own choice (or games they already chose).
  const modes = { regular: true, player: !!(existing && (existing.picks || []).length), ...((existing && existing.modes) || {}) };
  // Player umpiring is switched on, and described, by the appointments officer in Settings.
  const pu = (store.org && store.org.playerUmpire) || {};
  const orgName = (store.org && store.org.name) || 'Availability';
  const puOn = playerUmpireAllowed(store.org) && !!pu.enabled && PLAYER_UMPIRE_COMPS.length > 0;    // on, with at least one group to choose from
  modes.regular = true;                          // Full umpire is a heading; each competition is ticked on its own
  // Which competitions they give availability for. Before they have said, the ones they have
  // answered in, or all of them for someone new.
  const ALL_COMPS = COMPS.map(c => c.key);           // the association's groups, in its order
  if (!Array.isArray(modes.comps)) {
    const answered = ALL_COMPS.filter(k => Object.keys((existing && existing.days) || {}).some(x => x.startsWith(k + ':')));
    modes.comps = answered.length ? answered : [...ALL_COMPS];
  }
  let savedPicks = ((existing && existing.picks) || []).filter(p => PLAYER_UMPIRE_COMPS.includes(p.comp));
  // A group the association added after this member last saved, which they have not answered yet.
  let lastSaved = existing;                     // seen as of their last save: a group added after it is new to them
  const isNewGroup = k => isNewFor(COMPS.find(c => c.key === k), lastSaved);
  // Player umpiring, switched on (or given another group) after they last saved, with no games chosen.
  const isNewPlayer = () => isNewFor({ key: '\u0000', addedAt: pu.addedAt }, lastSaved) && !savedPicks.length;
  let picks = savedPicks.map(p => ({ ...p, dates: [...p.dates] }));
  // Answers changed but not saved yet are kept in this browser, so they survive Close, a reload or coming back later.
  const DRAFT = season && `pdca-avail-draft:${(store.org && store.org.id) || ''}:${season.id}:${u.email}`;
  try {
    const d = DRAFT && JSON.parse(localStorage.getItem(DRAFT) || 'null');
    if (d && d.days) for (const [x, v] of Object.entries(d.days)) { if (v) days[x] = v; else delete days[x]; }
    if (d && Array.isArray(d.picks)) picks = d.picks.filter(p => PLAYER_UMPIRE_COMPS.includes(p.comp));
  } catch { /* no draft, or private mode */ }

  const keysFor = comp => [...new Set([...Object.keys(days), ...Object.keys(savedDays)].filter(x => x.startsWith(comp + ':')))];
  const pickSig = list => list.map(p => `${p.gameId}:${[...p.dates].sort().join('+')}`).sort().join('|');
  const picksChanged = () => puOn && pickSig(picks) !== pickSig(savedPicks);
  // Appointments they turned down, with when: a turn-down stands until the officer publishes the round again.
  let declined = ((existing && existing.declined) || []).slice();
  const put = async (d, p) => {
    await store.saveAvailability({
      ...(existing || {}),                          // keeps what the officer marked (edited) and anything else not ours
      declined,
      seasonId: season.id, email: u.email, name: u.name, days: d,
      modes: { regular: true, player: p.length > 0, comps: ALL_COMPS.filter(k => Object.keys(d).some(x => x.startsWith(k + ':'))) }, picks: p, updatedAt: new Date().toISOString(),
    });
    if (ctx.newDatesChanged) ctx.newDatesChanged();   // the count on the availability tab follows their answers
  };

  // ---- appointments (only shown when there are some)
  const today = todayLocal();
  const mine = [];
  // Every published round that is not over yet (not just the latest few, which could miss the next game).
  const upcoming = rounds.filter(r => r.published && (r.end || r.start || '') >= today);
  const byRound = upcoming.length ? await store.gamesByRound(upcoming.map(r => r.id)) : new Map();       // just these rounds' games, in two queries
  for (const r of upcoming) {
    for (const g of byRound.get(r.id) || []) {
      if (g.removed) continue;
      // Only what the officer has published: changes since then reach umpires when they publish again.
      for (const d of g.days) if (d.date >= today && publishedAllocFor(r, g, d.date).some(a => a && a.p === u.pid)) mine.push({ g, d, r });
    }
  }
  // Soonest first: by date, then start time, then grade.
  mine.sort((a, b) => a.d.date.localeCompare(b.d.date) || (a.d.time || '').localeCompare(b.d.time || '') || gradeShort(a.g.grade).localeCompare(gradeShort(b.g.grade), undefined, { numeric: true }));

  const host = apptHost(), apptList = host.list;
  let repaintAvailability = () => {};                  // set once the availability buttons exist
  let drawSummary = () => {};                          // set once the summary exists

  // Turning down an appointment is the same as saying "Not available" for that day: the slot is
  // freed and the appointments officer is told. Doing nothing means the umpire is standing.
  const rOf = g => (mine.find(m => m.g === g) || {}).r || {};
  async function decline(g, d, btn) {
    if (!season) { toast('The season dates are not set up yet. Please tell your association.', 'err'); return; }
    const key = availKey(compKeyOf(g), d.date);
    if (!await ask(`Tell the association you can't umpire ${gradeShort(g.grade)} on ${fmtDay(d.date)}?\n\nYou will be marked "Not available" for that day and taken off the game.`, { ok: 'Can\'t Umpire', danger: true })) return;
    btn.disabled = true;
    const before = savedDays;
    const next = { ...savedDays, [key]: 'no' };
    // A game they chose as a player umpire is given back for that day too, so it leaves their
    // choices and the officer's board as well.
    declined = [...declined.filter(x => !(x.gameId === g.id && x.date === d.date)), { roundId: rOf(g).id, gameId: g.id, comp: compKeyOf(g), date: d.date, at: new Date().toISOString() }];
    const nextPicks = savedPicks.map(p => (p.gameId === g.id ? { ...p, dates: p.dates.filter(x => x !== d.date) } : p)).filter(p => p.dates.length);
    try {
      await put(next, nextPicks);
      savedDays = next;
      days[key] = 'no';
      if (nextPicks.length !== savedPicks.length || nextPicks.some((p, i) => p.dates.length !== savedPicks[i].dates.length)) {
        savedPicks = nextPicks;
        picks = picks.map(p => (p.gameId === g.id ? { ...p, dates: p.dates.filter(x => x !== d.date) } : p)).filter(p => p.dates.length);
        drawPlayer();
      }
      await recordWithdrawal(store, { umpire: u, before, after: next, also: [{ comp: compKeyOf(g), date: d.date }] });
      toast('You are marked not available for that day.', 'warn');
    } catch (e) {
      console.error(e);
      btn.disabled = false;
      toast('Could not save that. Please try again.', 'err');
      return;
    }
    drawAppointments();
    repaintAvailability(key);
    drawStatus();
    drawSummary();
  }

  // One card per game: a two-day game's days sit together, each with its own "I can't do this".
  function drawAppointments() {
    const byGame = new Map();
    for (const a of mine) { if (!byGame.has(a.g.id)) byGame.set(a.g.id, []); byGame.get(a.g.id).push(a); }
    host.main = [...byGame.values()].map(days => {
      const { g } = days[0];
      const link = mapsLink(g);
      return h('li', { class: 'appt-game', 'data-org': (store.org && store.org.id) || '', 'data-sort': `${days[0].d.date} ${days[0].d.time || ''}` },
        apptOrgLine(store.org && store.org.name),
        h('div', {}, h('span', { class: 'chip' }, compLabel(compKeyOf(g))), ' ', h('span', { class: 'chip grade' }, gradeShort(g.grade)), g.roundName ? h('span', { class: 'chip' }, g.roundName) : null, ' ', `${g.home.name} v ${g.away.name}`),
        h('div', { class: 'muted' }, link ? h('a', { href: link, target: '_blank', rel: 'noopener' }, g.ground || 'Ground TBC') : (g.ground || 'Ground TBC')),
        h('div', { class: 'appt-days' }, days.map(({ d, r }) => {
          // Turned down, and the officer has not published the round again since (if they have, and the
          // umpire is still on the game, the officer has put them back on it).
          const said = declined.find(x => x.gameId === g.id && x.date === d.date);
          const isDeclined = !!said && !((r.publishedAt || '') > said.at);
          const btn = h('button', { class: 'btn small', type: 'button' }, "I can't do this");
          btn.onclick = () => decline(g, d, btn);
          return h('div', { class: 'appt row-between' + (isDeclined ? ' declined' : ''), 'data-date': d.date },
            h('div', { class: 'appt-date' }, h('strong', {}, fmtDay(d.date)), d.time && h('span', { class: 'muted' }, d.time),
              g.days.length > 1 && h('span', { class: 'chip' }, `Day ${d.day}`)),
            h('div', { class: 'appt-action' }, isDeclined ? h('span', { class: 'chip warn' }, "You said you can't do this") : btn));
        })));
    });
    host.render();
  }

  // Games they have said they can't do are not listed any more (the officer decides, and publishes).
  let apptCard = null;
  const gaveBack = ({ g, d, r }) => { const x = declined.find(y => y.gameId === g.id && y.date === d.date); return !!x && !((r.publishedAt || '') > x.at); };
  for (let i = mine.length - 1; i >= 0; i--) if (gaveBack(mine[i])) mine.splice(i, 1);
  apptCard = { remove() { host.main = []; host.render(); } };
  drawAppointments();

  // ---- the cards: one for each group, and one for player umpiring. Each has its own status, Edit, Save and Cancel.
  const playerBody = h('div', { class: 'player-edit' });
  let playerEditing = false;
  let drawStatus = () => {};

  // Player umpire: the games this member has chosen, and a way to choose more.
  let lists = null;                                   // each upcoming round's games, loaded when first needed
  const ui = { comp: '', round: '' };
  const pickFor = id => picks.find(p => p.gameId === id);
  const takenOn = (comp, date, gameId) => picks.find(p => p.comp === comp && p.gameId !== gameId && p.dates.includes(date));

  function choosePick(list, g, dates) {
    picks = picks.filter(p => p.gameId !== g.id);
    picks.push({ roundId: list.roundId, gameId: g.id, comp: list.comp, grade: g.grade, label: `${g.home.name} v ${g.away.name}`, ground: g.ground || '', dates });
    picks.sort((a, b) => a.dates[0].localeCompare(b.dates[0]));
    drawPlayer();
    drawStatus();
  }
  function release(p) {
    picks = picks.filter(x => x !== p);
    drawPlayer();
    drawStatus();
  }

  async function drawPlayer() {
    if (!puOn || !playerEditing) { setChildren(playerBody); return; }
    if (!lists) {
      setChildren(playerBody, h('p', { class: 'muted' }, 'Loading the fixtures\u2026'));
      try {
        lists = (await store.listFixtureLists()).map(l => ({ ...l, games: (l.games || []).filter(needsUmpires) }))   // no grades set to None
          .filter(l => PLAYER_UMPIRE_COMPS.includes(l.comp) && groupNeedsUmpires(l.comp) && groupOpen(l.comp) && (l.end || '') >= today && l.games.length).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
      }
      catch (e) { console.error(e); lists = []; }
    }
    const order = COMPS.map(c => c.key);
    const compsHere = order.filter(k => lists.some(l => l.comp === k));
    if (!compsHere.includes(ui.comp)) ui.comp = compsHere[0] || '';
    const roundsHere = lists.filter(l => l.comp === ui.comp);
    if (!roundsHere.some(l => l.roundId === ui.round)) ui.round = (roundsHere[0] || {}).roundId || '';
    const list = roundsHere.find(l => l.roundId === ui.round);
    const gradesHere = list ? [...new Set(list.games.map(g => g.grade))].sort(compareGrades) : [];
    if (ui.grade && !gradesHere.includes(ui.grade)) ui.grade = '';
    const gradeSel = h('select', { 'aria-label': 'Grade', onchange: e => { ui.grade = e.target.value; drawPlayer(); } },
      h('option', { value: '' }, 'All grades'),
      gradesHere.map(gr => h('option', { value: gr, selected: gr === ui.grade }, gr)));

    const compSel = h('select', { 'aria-label': 'Competition', onchange: e => { ui.comp = e.target.value; ui.round = ''; drawPlayer(); } },
      compsHere.map(k => h('option', { value: k, selected: k === ui.comp }, compLabel(k))));
    const roundSel = h('select', { 'aria-label': 'Round', onchange: e => { ui.round = e.target.value; drawPlayer(); } },
      roundsHere.map(l => h('option', { value: l.roundId, selected: l.roundId === ui.round }, `${fmtRange(l.dates)}${l.title ? ` \u00b7 ${l.title}` : ''}`)));

    const gameRow = g => {
      const mine = pickFor(g.id);
      const future = g.days.filter(d => d.date >= today);
      const btn = (text, dates) => {
        const clash = dates.map(d => takenOn(list.comp, d, g.id)).find(Boolean);
        const on = mine && mine.dates.length === dates.length && dates.every(d => mine.dates.includes(d));
        return h('button', { type: 'button', class: 'opt yes' + (on ? ' on' : ''), disabled: !!clash || on,
          title: clash ? `You have already chosen ${gradeShort(clash.grade)} ${clash.label} that day` : '',
          onclick: () => choosePick(list, g, dates) }, text);
      };
      const choices = future.length > 1
        ? [...future.map(d => btn(`Day ${d.day}`, [d.date])), btn('Both Days', future.map(d => d.date))]
        : future.length ? [btn(mine ? 'Chosen' : 'Choose', [future[0].date])] : [];
      return h('li', { class: 'pick-row' + (mine ? ' chosen' : '') },
        h('div', {}, h('span', { class: 'chip grade' }, gradeShort(g.grade)), ` ${g.home.name} v ${g.away.name}`),
        h('div', { class: 'muted' }, [g.ground, g.days[0].time, g.matchType].filter(Boolean).join(' \u00b7 ')),
        h('div', { class: 'opts' }, choices, mine && h('button', { class: 'link', type: 'button', onclick: () => release(mine) }, 'Remove')));
    };

    setChildren(playerBody,
      picks.length
        ? h('ul', { class: 'plain my-picks' }, picks.map(p => h('li', { class: 'row-between' },
          h('span', {}, h('strong', {}, p.dates.map(fmtDay).join(' + ')), ' ', h('span', { class: 'chip' }, compLabel(p.comp)), ' ', h('span', { class: 'chip grade' }, gradeShort(p.grade)), ` ${p.label}`),
          h('button', { class: 'link', type: 'button', onclick: () => release(p) }, 'Remove'))))
        : h('p', { class: 'muted' }, 'You have not chosen any games yet.'),
      lists.length
        ? h('div', { class: 'chooser' },
          h('h3', {}, compsHere.length === 1 ? `Choose a ${compLabel(compsHere[0])} game` : 'Choose a game'),
          h('div', { class: 'chooser-pick' }, compsHere.length > 1 && compSel, roundSel, gradeSel),
          list && h('ul', { class: 'plain pick-list' }, [...list.games].filter(g => !ui.grade || g.grade === ui.grade)
            .sort((a, b) => compareGrades(a.grade, b.grade) || a.home.name.localeCompare(b.home.name))
            .filter(g => g.days.some(d => d.date >= today)).map(gameRow)))
        : h('p', { class: 'muted' }, 'No fixtures are available to choose from yet.'));
  }


  // My Appointments shows only the appointments (everything above is set up, so "I can't do this" works the same).
  if (mode === 'appointments') {
    const page = await appointmentsPage(ctx, host);
    // New dates they have not answered: a notice at the top until they do.
    const note = newDatesBanner(ctx.newDatesForNotice ? await ctx.newDatesForNotice() : [], ctx.answerNow || (() => {}), { email: S.user && S.user.email });
    const top = page && page.querySelector && page.querySelector(':scope > .page-head');
    if (note && top) top.after(note);
    return page;
  }

  // ---- availability: one card for each group, answered and saved on its own
  const comps = season ? upcomingDates(season.calendar, today, COMPS, { byDate: true }).filter(c => groupNeedsUmpires(c.comp) && groupOpen(c.comp)) : [];   // not groups that need no umpires, or that the officer has not opened
  const compsOffered = comps.map(c => c.comp);
  // A status for each group and for player umpiring.
  const statusChips = Object.fromEntries([...ALL_COMPS, 'player'].map(k => [k, h('span', { class: 'chip' })]));
  if (!season) {
    const card = h('section', { class: 'card avail-card' },
      h('div', { class: 'avail-head' }, h('h2', {}, orgName)),
      h('p', { class: 'muted' }, 'No dates to answer yet.'));
    root.append(availTitle(), card);
    await placeOtherOrgs(ctx, root, card, u.email, undefined, null);
    return root;
  }
  // newDates: dates added since this group was answered, not answered yet.
  const paintChip = (c, changed, has, fresh = false, newDates = 0, todo = 0) => { paintStatus(c, changed, has, fresh, newDates, todo); };
  const newTags = {};
  const buttons = {};
  const rowEl = {};
  const paint = key => {
    if (!buttons[key]) return;
    buttons[key].forEach(([v, b]) => { b.classList.toggle('on', days[key] === v); b.setAttribute('aria-pressed', String(days[key] === v)); });
    if (days[key] && rowEl[key]) rowEl[key].classList.remove('missing');
  };
  const choose = (key, v) => {
    if (days[key] === v) delete days[key]; else days[key] = v;
    paint(key); drawStatus();
  };
  repaintAvailability = key => { if (buttons[key]) { paint(key); drawStatus(); } };
  const optBtn = (key, v, label) => h('button', { type: 'button', class: `opt ${v}`, 'aria-pressed': String(days[key] === v), onclick: () => choose(key, v) }, label);
  const sentOf = k => Object.keys(savedDays).some(x => x.startsWith(k + ':'));
  const dirtyOf = k => keysFor(k).some(x => days[x] !== savedDays[x]);

  // One card per group: availability is separate for Senior, T20 and Junior, even when the dates overlap.
  // Answered groups fold into a short summary with Edit; a group not answered yet is open.
  const editing = {};
  // Arriving from Answer now (the pop-up or the notice): the groups with dates new to them open by themselves.
  // Groups never answered that were announced as new: all their dates count as new until they answer them.
  const mineNew = newDatesFor({ season, avail: existing, today });
  const newGroups = new Set(mineNew.filter(x => x.newGroup).map(x => x.comp));
  const newKeys = new Set(mineNew.flatMap(x => x.newKeys || []));      // the dates that are really new (not just unanswered)
  const here = (store.org && store.org.id) || '';
  const openNew = S.openNew instanceof Set ? S.openNew : null;   // kept until they leave My availability
  const groupCards = comps.map(c => {
    const k = c.comp, keys = keysOf(c);
    const markAll = h('button', { class: 'link', type: 'button', onclick: () => { keys.forEach(x => { days[x] = 'yes'; paint(x); }); drawStatus(); } }, 'Mark all available');
    const row = (date, label, key = availKey(c.comp, date)) => {
      const yes = optBtn(key, 'yes', 'Available'), no = optBtn(key, 'no', 'Not Available');
      buttons[key] = [['yes', yes], ['no', no]];
      yes.classList.toggle('on', days[key] === 'yes'); no.classList.toggle('on', days[key] === 'no');
      newTags[key] = h('span', { class: 'chip new date-new', hidden: '' }, 'New');
      return (rowEl[key] = h('div', { class: 'drow' }, h('span', { class: 'dlabel' }, label, ' ', newTags[key]), h('div', { class: 'opts' }, yes, no)));
    };
    // Same-length groups: Round 2 -> Day 1 / Day 2. Mixed lengths (Juniors): a plain list of dates grouped by month.
    const tiles = c.mode === 'rounds'
      ? c.rounds.map(g => h('div', { class: 'tile' }, h('h3', {}, g.label),
          g.rows.map(r => row(r.date, r.of > 1 ? `Day ${r.dayNo} · ${fmtDay(r.date)}` : fmtDay(r.date)))))
      : byMonth(c.dates).map(m => h('div', { class: 'tile' }, h('h3', {}, m.month), m.dates.map(date => row(date, fmtDay(date)))));
    const chip = statusChips[k];
    const summary = h('span', { class: 'muted group-summary' });
    const hint = h('span', { class: 'muted' });
    const cancelBtn = h('button', { class: 'btn', type: 'button' }, 'Close');
    const discardBtn = h('button', { class: 'link discard', type: 'button' }, 'Discard changes');
    const saveBtn = h('button', { class: 'btn primary', type: 'button' }, `Save ${c.label}`);
    const body = h('div', { class: 'group-dates' }, h('div', { class: 'group-tools' }, markAll), tiles);
    const foot = h('div', { class: 'group-foot' }, h('span', {}, hint, ' ', discardBtn), h('span', { class: 'savebar-btns' }, cancelBtn, saveBtn));
    // One line: the group, what was answered, and its status. Tap the line to answer or change that group.
    const head = h('div', { class: 'row-between comp-head', role: 'button', tabindex: '0' }, h('div', { class: 'comp-headline' }, h('span', { class: 'chev', 'aria-hidden': 'true' }), h('h2', { class: 'comp-title' }, c.label), summary), chip);
    const el = h('li', { class: 'comp-section', 'data-comp': k }, head, body, foot);
    // Compact: a line each; opened by a tap (or arriving from another association's card). A group they answered before
    // that has new dates opens by itself, so the new dates are in front of them.
    editing[k] = S.openGroup === k || !!(openNew && openNew.has(`${here}:${k}`));
    if (editing[k] && openNew) el.classList.add('from-answer');
    const update = () => {
      const on = !!editing[k], dirty = dirtyOf(k), sent = sentOf(k);
      const yes = keys.filter(x => savedDays[x] === 'yes').length, no = keys.filter(x => savedDays[x] === 'no').length;
      // A date this member has not answered, in a group they already sent: new to them (added since).
      // Dates still to answer: any unanswered date of a group they sent (saving needs every date, so it came later),
      // or every date of a new group. The same count as the pop-up, the notice and the tab.
      const todo = keys.filter(x => !savedDays[x]);
      const nTodo = sent || newGroups.has(k) ? todo.length : 0;
      const nNew = todo.filter(x => newKeys.has(x)).length;
      for (const x of keys) if (newTags[x]) newTags[x].hidden = !(newKeys.has(x) && !savedDays[x]);   // New only on dates added since they last saved
      paintChip(chip, dirty, sent, isNewGroup(k) && !sent, nNew, nTodo);
      if (on && nTodo && ctx.newDatesViewed) ctx.newDatesViewed(here, todo);      // opened: they have seen the new dates, the badge goes
      summary.textContent = sent ? `${yes} available · ${no} not available` : '';
      summary.hidden = on; body.hidden = !on; foot.hidden = !on;
      head.classList.toggle('tap', !on); head.setAttribute('aria-expanded', String(on));
      const left = keys.filter(x => !days[x]).length;
      hint.textContent = left ? `${left} date${left > 1 ? 's' : ''} not answered yet` : 'All dates answered';
      saveBtn.disabled = !dirty;                          // nothing has changed since the last save
      discardBtn.hidden = !dirty;
    };
    const tap = () => { editing[k] = !editing[k]; drawStatus(); };    // tapping the line opens or closes just this group
    head.onclick = tap;
    head.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } };
    cancelBtn.onclick = () => { editing[k] = false; drawStatus(); };   // folds away; the changes stay (Unsaved changes) until saved
    discardBtn.onclick = () => {                          // put back what was saved for this group
      for (const x of keysFor(k)) { if (savedDays[x]) days[x] = savedDays[x]; else delete days[x]; paint(x); }
      keys.forEach(x => rowEl[x] && rowEl[x].classList.remove('missing'));
      drawStatus();
    };
    const save = busy(saveBtn, async () => {
      if (!dirtyOf(k)) return;
      // Every date of the group must be answered, Available or Not available.
      const blanks = keys.filter(x => !days[x]);
      if (blanks.length) {
        keys.forEach(x => rowEl[x] && rowEl[x].classList.remove('missing'));
        blanks.forEach(x => rowEl[x] && rowEl[x].classList.add('missing'));
        const first = rowEl[blanks[0]];
        if (first && first.scrollIntoView) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast(`Answer every date before saving ${c.label}: ${blanks.length} left.`, 'err');
        return;
      }
      const before = savedDays;
      const next = { ...savedDays };                      // the other groups stay as last saved
      for (const x of keysFor(k)) { if (days[x]) next[x] = days[x]; else delete next[x]; }
      await put(next, savedPicks);
      savedDays = next;
      lastSaved = { days: next, updatedAt: new Date().toISOString() };
      editing[k] = false;
      drawStatus();
      // Pulling out of a game that is already published: free the slot and tell the appointments officer.
      const w = await recordWithdrawal(store, { umpire: u, before, after: next });
      if (w) {
        // Like "I can't do this": those days leave My appointments until the officer publishes again.
        const at = new Date().toISOString();
        declined = [...declined.filter(x => !w.games.some(y => y.gameId === x.gameId && y.date === x.date)),
          ...w.games.map(y => ({ roundId: y.roundId, gameId: y.gameId, comp: y.comp, date: y.date, at }))];
        await put(next, savedPicks);
        for (let i = mine.length - 1; i >= 0; i--) if (gaveBack(mine[i])) mine.splice(i, 1);
        if (!mine.length) apptCard && apptCard.remove();
      }
      if (mine.length) drawAppointments();
      if (w) { const n = new Set(w.games.map(x => x.roundId + '|' + x.gameId)).size;      // a two-day game is one game
        toast(`Saved ${c.label}. You were down for ${n} game${n === 1 ? '' : 's'} on those dates.`, 'warn'); }
      else toast(`${c.label} availability saved`);
    });
    saveBtn.onclick = async () => { await save(); drawStatus(); };   // busy() re-enables the button; put it back to how it should be
    return { el, update, open: () => { editing[k] = true; }, isOpen: () => !!editing[k] };
  });

  // Player umpiring: its own card, with its own Edit, Save and Cancel.
  const puTitle = (pu.title || '').trim() || 'Player Umpire';
  const pSummary = h('div', { class: 'player-picks' });
  const pHint = h('span', { class: 'muted' });
  const pCancel = h('button', { class: 'btn', type: 'button' }, 'Close');
  const pDiscard = h('button', { class: 'link discard', type: 'button' }, 'Discard changes');
  const pSave = h('button', { class: 'btn primary', type: 'button' }, `Save ${puTitle}`);
  const pFoot = h('div', { class: 'group-foot' }, h('span', {}, pHint, ' ', pDiscard), h('span', { class: 'savebar-btns' }, pCancel, pSave));
  const pCount = h('span', { class: 'muted group-summary' });
  const pHead = h('div', { class: 'row-between comp-head', role: 'button', tabindex: '0' }, h('div', { class: 'comp-headline' }, h('span', { class: 'chev', 'aria-hidden': 'true' }), h('h2', { class: 'comp-title' }, puTitle), pCount), statusChips.player);
  const playerCard = h('li', { class: 'comp-section player-card' }, pHead,
    (pu.description || '').trim() && h('p', { class: 'muted group-note' }, (pu.description || '').trim()),
    pSummary, playerBody, pFoot);
  playerCard.hidden = !puOn;
  const updatePlayer = () => {
    const on = playerEditing, n = savedPicks.length, dirty = picksChanged();
    paintChip(statusChips.player, dirty, n > 0, isNewPlayer() && !on);
    setChildren(pSummary, n ? h('ul', { class: 'plain muted small' }, savedPicks.map(p => h('li', {}, `${p.dates.map(fmtDay).join(' & ')} · ${gradeShort(p.grade)} · ${p.label}`))) : null);
    pCount.textContent = n ? `${n} game${n === 1 ? '' : 's'} chosen` : '';
    pCount.hidden = on; pSummary.hidden = on || !n; playerBody.hidden = !on; pFoot.hidden = !on;
    pHead.classList.toggle('tap', !on); pHead.setAttribute('aria-expanded', String(on));
    pHint.textContent = `${picks.length} game${picks.length === 1 ? '' : 's'} chosen`;
    pSave.disabled = !dirty;
    pDiscard.hidden = !dirty;
  };
  const pOpen = () => { playerEditing = !playerEditing; drawPlayer(); drawStatus(); };
  pHead.onclick = pOpen;
  pHead.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pOpen(); } };
  pCancel.onclick = () => { playerEditing = false; drawPlayer(); drawStatus(); };
  pDiscard.onclick = () => { picks = savedPicks.map(p => ({ ...p, dates: [...p.dates] })); drawPlayer(); drawStatus(); };
  const savePlayer = busy(pSave, async () => {
    if (!picksChanged()) return;
    const nextPicks = picks.map(p => ({ ...p, dates: [...p.dates] }));
    await put(savedDays, nextPicks);
    savedPicks = nextPicks;
    lastSaved = { days: savedDays, updatedAt: new Date().toISOString() };
    playerEditing = false;
    drawPlayer(); drawStatus();
    toast(nextPicks.length ? 'Saved. The association will see the games you chose.' : `${puTitle} saved`);
  });
  pSave.onclick = async () => { await savePlayer(); drawStatus(); };

  const saveDraft = () => {
    if (!DRAFT) return;
    const d = {};
    for (const x of new Set([...Object.keys(days), ...Object.keys(savedDays)])) if (days[x] !== savedDays[x]) d[x] = days[x] || null;
    const draft = { days: d, ...(pickSig(picks) !== pickSig(savedPicks) ? { picks } : {}) };
    try { if (Object.keys(d).length || draft.picks) localStorage.setItem(DRAFT, JSON.stringify(draft)); else localStorage.removeItem(DRAFT); } catch { /* private mode */ }
  };
  if (S.openGroup === 'player' && puOn) playerEditing = true;
  S.openGroup = '';
  drawStatus = () => { groupCards.forEach(g => g.update()); updatePlayer(); saveDraft(); };
  drawSummary = drawStatus;
  drawStatus();
  drawPlayer();
  // One compact card for the association: a line for each group (and player umpiring), each opened and saved on its own.
  const mineCard = h('section', { class: 'card avail-card' },
    h('div', { class: 'avail-head head-status' }, h('h2', {}, orgName), standingChip({ officer: !!(ctx.S && ctx.S.isAdmin), u: ctx.S && ctx.S.umpire }, store.org)),
    groupCards.length ? h('ul', { class: 'plain group-list' }, groupCards.map(g => g.el), playerCard) : h('p', { class: 'muted' }, COMPS.some(c => c.closed) ? 'No availabilities are open yet. Your association will open them when the dates are ready.' : 'No dates to answer yet.'));
  root.append(availTitle(), mineCard);
  await placeOtherOrgs(ctx, root, mineCard, u.email, undefined, null);
  if (openNew) setTimeout(() => { const g = root.querySelector('.comp-section.from-answer'); if (!g || !g.scrollIntoView) return;
    const tag = [...g.querySelectorAll('.date-new')].find(t => !t.hidden);      // the first date waiting for an answer
    (tag ? tag.closest('.drow') : g).scrollIntoView({ behavior: 'smooth', block: tag ? 'center' : 'start' }); }, 250);
  return root;
}

// A group's status: Unsaved Changes, N New Dates (dates waiting for their answer), Submitted, Newly Added or Not Submitted.
function paintStatus(c, changed, has, fresh, newDates, todo = newDates) {
  if (!changed && !newDates && todo) { c.className = 'chip warn'; c.textContent = `${todo} Not Answered`; return; }
  c.className = 'chip ' + (changed ? 'warn' : newDates ? 'new attn' : has ? 'ok' : fresh ? 'new' : 'muted-chip');
  c.textContent = changed ? 'Unsaved Changes' : newDates ? `${newDates} New Date${newDates === 1 ? '' : 's'}` : has ? '✓ Submitted' : fresh ? 'Newly Added' : 'Not Submitted';
}

// A group the association added after the member last saved, and that they have not answered.
function isNewFor(group, avail) {
  if (!group || !group.addedAt || !avail || !avail.updatedAt) return false;
  return avail.updatedAt < group.addedAt && !Object.keys(avail.days || {}).some(x => x.startsWith(group.key + ':'));
}

function summaryRow(label, sent, yes, no, fresh) {
  return h('li', { class: 'row-between' },
    h('span', {}, h('strong', {}, label), sent && h('span', { class: 'muted' }, ` \u00b7 ${yes} available \u00b7 ${no} not available`)),
    h('span', { class: 'chip ' + (sent ? 'ok' : fresh ? 'new' : 'muted-chip') }, sent ? '\u2713 Submitted' : fresh ? 'Newly Added' : 'Not Submitted'));
}

// Summary cards for every other association this member belongs to, read with their member access there.
// The member's other associations, each a compact card like this one, in the same order as the menu.
// Tapping a group line switches to that association (staying on this page) with that group open.
// Waits for every card, so the page appears once, complete and in its final order, instead of cards arriving and pushing each other down.
async function placeOtherOrgs(ctx, root, current, email, skipId, host = apptHost()) {
  const order = ((ctx.S && ctx.S.myOrgs) || []).map(o => o.id);
  const here = ctx.store.org && ctx.store.org.id;
  const warn = e => { console.warn('other associations', e); return null; };
  const [cards, joinCard] = await Promise.all([otherOrgCards(ctx, email, todayLocal(), host).catch(e => warn(e) || []), otherAssociationsCard(ctx, skipId).catch(warn)]);
  if (host && host.extra.length) { host.place(root); host.render(); }
  for (const { orgId, el } of cards) {
    if (order.indexOf(orgId) > -1 && order.indexOf(orgId) < order.indexOf(here)) current.before(el); else root.append(el);
  }
  if (joinCard) root.append(joinCard);                 // last: associations they have not joined (with a Join button)
}

async function otherOrgCards(ctx, email, today, host) {
  const { store } = ctx;
  if (!store.listStandings || !store.memberView) return [];
  // Members, and people who have asked to join an association that does not need to approve them first.
  const ms = (await store.listStandings(email)).filter(st => st.orgId !== (store.org && store.org.id) && st.u
    && ['member', 'applied'].includes(membershipOf(st.u))).map(st => ({ orgId: st.orgId, orgName: '', u: st.u, st }));
  const cards = [];
  for (const m of ms) {
    try {
      const view = store.memberView(m.orgId);
      const [org, season] = await Promise.all([view.getOrg ? view.getOrg() : null, view.getSeason()]);
      if (!org) continue;
      if (membershipOf(m.u) === 'applied' && joinSettings(org).membershipRequired) {            // still waiting: its own card, with where they stand
        cards.push({ orgId: m.orgId, el: h('section', { class: 'card avail-card other-org waiting-org', 'data-org': m.orgId },
          h('div', { class: 'avail-head head-status' }, h('h2', {}, org.name || m.orgId), standingChip(m.st, org)),
          h('p', { class: 'muted' }, 'The association has to approve your request before you can give your availability. It will show here as soon as they do.'),
          h('p', {}, cancelButton(ctx, org))) });
        continue;
      }
      const avail = season ? await view.getAvailability(season.id, m.u.email || email) : null;
      const groups = (org.groups && org.groups.length) ? org.groups : [{ key: 'all', name: 'All grades' }];
      const comps = season ? upcomingDates(season.calendar, today, groups.map(g => ({ key: g.key, label: g.name })), { byDate: true }) : [];   // that association's groups, not the open one's
      const saved = (avail && avail.days) || {};
      const go = key => ctx.chooseOrg(m.orgId, { open: key });          // only for player umpiring, which needs its own game list
      const sv = Object.assign(view, { org });                         // this association, read and saved as the member
      const umpire = { pid: m.u.pid, email, name: m.u.name };
      let savedDays = { ...saved };
      const days = { ...saved };
      let last = avail;
      const paints = [];                                              // each group's repaint, after "I can't do this" below
      const theirNew = season ? newDatesFor({ season, avail, today, org }) : [];
      const newGroups = new Set(theirNew.filter(x => x.newGroup).map(x => x.comp));
      const newKeys = new Set(theirNew.flatMap(x => x.newKeys || []));
      const openNew = ctx.S && ctx.S.openNew instanceof Set ? ctx.S.openNew : null;
      const put = d => sv.saveAvailability({ ...(last || {}), seasonId: season.id, email, name: umpire.name, days: d,
        modes: { regular: true, player: ((last && last.picks) || []).length > 0, comps: groups.map(g => g.key).filter(k => Object.keys(d).some(x => x.startsWith(k + ':'))) },
        picks: (last && last.picks) || [], updatedAt: new Date().toISOString() });
      const chipOf = (sent, fresh) => h('span', { class: 'chip ' + (sent ? 'ok' : fresh ? 'new' : 'muted-chip') }, sent ? '✓ Submitted' : fresh ? 'Newly Added' : 'Not Submitted');
      const line = (key, title, summary, chip) => h('li', { class: 'comp-section' },
        h('div', { class: 'row-between comp-head tap', role: 'button', tabindex: '0', 'aria-expanded': 'false', onclick: () => go(key),
          onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(key); } } },
          h('div', { class: 'comp-headline' }, h('span', { class: 'chev', 'aria-hidden': 'true' }), h('h2', { class: 'comp-title' }, title), summary && h('span', { class: 'muted group-summary' }, summary)), chip));
      // A group opens right here, on this page: its dates, Available / Not available, and its own Save.
      const groupLine = (g, c) => {
        const keys = c.dates.map(d => availKey(g.key, d));
        const rowEls = {};
        const row = (date, label, key = availKey(g.key, date)) => {
          const yes = h('button', { type: 'button', class: 'opt yes', onclick: () => pick(key, 'yes') }, 'Available');
          const no = h('button', { type: 'button', class: 'opt no', onclick: () => pick(key, 'no') }, 'Not Available');
          const tag = h('span', { class: 'chip new date-new', hidden: '' }, 'New');
          rowEls[key] = { el: h('div', { class: 'drow' }, h('span', { class: 'dlabel' }, label, ' ', tag), h('div', { class: 'opts' }, yes, no)), yes, no, tag };
          return rowEls[key].el;
        };
        const tiles = c.mode === 'rounds'
          ? c.rounds.map(r => h('div', { class: 'tile' }, h('h3', {}, r.label), r.rows.map(x => row(x.date, x.of > 1 ? `Day ${x.dayNo} · ${fmtDay(x.date)}` : fmtDay(x.date)))))
          : byMonth(c.dates).map(mo => h('div', { class: 'tile' }, h('h3', {}, mo.month), mo.dates.map(date => row(date, fmtDay(date)))));
        const chip = h('span', { class: 'chip' });
        const summary = h('span', { class: 'muted group-summary' });
        const hint = h('span', { class: 'muted' });
        const markAll = h('button', { class: 'link', type: 'button', onclick: () => { keys.forEach(x => { days[x] = 'yes'; }); paint(); } }, 'Mark all available');
        const closeBtn = h('button', { class: 'btn', type: 'button' }, 'Close');
        const discardBtn = h('button', { class: 'link discard', type: 'button' }, 'Discard changes');
        const saveBtn = h('button', { class: 'btn primary', type: 'button' }, `Save ${g.name}`);
        const body = h('div', { class: 'group-dates' }, h('div', { class: 'group-tools' }, markAll), tiles);
        const foot = h('div', { class: 'group-foot' }, h('span', {}, hint, ' ', discardBtn), h('span', { class: 'savebar-btns' }, closeBtn, saveBtn));
        const head = h('div', { class: 'row-between comp-head', role: 'button', tabindex: '0' },
          h('div', { class: 'comp-headline' }, h('span', { class: 'chev', 'aria-hidden': 'true' }), h('h2', { class: 'comp-title' }, g.name), summary), chip);
        const el = h('li', { class: 'comp-section', 'data-comp': g.key }, head, body, foot);
        let open = !!(openNew && openNew.has(`${m.orgId}:${g.key}`));          // arriving from Answer now
        if (open) el.classList.add('from-answer');
        const dirty = () => keys.some(x => days[x] !== savedDays[x]);
        const paint = () => {
          const sent = Object.keys(savedDays).some(x => x.startsWith(g.key + ':')), d = dirty(), fresh = !sent && isNewFor(g, last);
          const yes = keys.filter(x => savedDays[x] === 'yes').length, no = keys.filter(x => savedDays[x] === 'no').length;
          const todo = keys.filter(x => !savedDays[x]);
          const nTodo = sent || newGroups.has(g.key) ? todo.length : 0;                    // dates waiting for their answer
          const nNew = todo.filter(x => newKeys.has(x)).length;                              // of which added since they last saved
          paintStatus(chip, d, sent, fresh, nNew, nTodo);
          if (open && nTodo && ctx.newDatesViewed) ctx.newDatesViewed(m.orgId, keys.filter(x => !savedDays[x]));   // seen: the badge goes
          summary.textContent = sent ? `${yes} available · ${no} not available` : '';
          summary.hidden = open; body.hidden = !open; foot.hidden = !open;
          head.classList.toggle('tap', !open); head.setAttribute('aria-expanded', String(open));
          for (const x of keys) {
            const r = rowEls[x]; if (!r) continue;
            r.yes.classList.toggle('on', days[x] === 'yes'); r.no.classList.toggle('on', days[x] === 'no');
            r.yes.setAttribute('aria-pressed', String(days[x] === 'yes')); r.no.setAttribute('aria-pressed', String(days[x] === 'no'));
            if (days[x]) r.el.classList.remove('missing');
            r.tag.hidden = !(newKeys.has(x) && !savedDays[x]);
          }
          const left = keys.filter(x => !days[x]).length;
          hint.textContent = left ? `${left} date${left > 1 ? 's' : ''} not answered yet` : 'All dates answered';
          saveBtn.disabled = !d; discardBtn.hidden = !d;
        };
        function pick(key, v) { if (days[key] === v) delete days[key]; else days[key] = v; paint(); }
        const tap = () => { open = !open; paint(); };
        head.onclick = tap;
        head.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } };
        closeBtn.onclick = () => { open = false; paint(); };
        discardBtn.onclick = () => { for (const x of keys) { if (savedDays[x]) days[x] = savedDays[x]; else delete days[x]; } paint(); };
        saveBtn.onclick = busy(saveBtn, async () => {
          if (!dirty()) return;
          const blanks = keys.filter(x => !days[x]);
          if (blanks.length) {                                         // every date of the group needs an answer
            keys.forEach(x => rowEls[x] && rowEls[x].el.classList.remove('missing'));
            blanks.forEach(x => rowEls[x] && rowEls[x].el.classList.add('missing'));
            if (rowEls[blanks[0]].el.scrollIntoView) rowEls[blanks[0]].el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            toast(`Answer every date before saving ${g.name}: ${blanks.length} left.`, 'err');
            return;
          }
          const before = savedDays, next = { ...savedDays };           // the other groups stay as last saved
          for (const x of keys) { if (days[x]) next[x] = days[x]; else delete next[x]; }
          await put(next);
          savedDays = next; last = { ...(last || {}), days: next, updatedAt: new Date().toISOString() };
          open = false; paint();
          const w = await recordWithdrawal(sv, { umpire, before, after: next });
          if (w) toast(`Saved ${g.name}. You were down for games on those dates, and ${org.name} has been told.`, 'warn');
          else toast(`${g.name} availability saved`);
          if (ctx.newDatesChanged) ctx.newDatesChanged();
        });
        paint();
        paints.push(paint);
        return el;
      };
      const items = groups.filter(g => comps.some(c => c.comp === g.key) && groupNeedsUmpires(g.key, org.gradeGroups, org.gradeUmpires) && !g.closed)
        .map(g => groupLine(g, comps.find(c => c.comp === g.key)));
      const pu = org.playerUmpire || {};
      const puOn = !!(org.flags && org.flags.player_umpire) && pu.enabled && (pu.groups || []).length > 0;
      // Every game chosen this season, played or not: the same count the group shows once it is opened.
      const nPicks = ((avail && avail.picks) || []).filter(p => (p.dates || []).length).length;
      if (puOn) items.push(line('player', (pu.title || '').trim() || 'Player Umpire', nPicks ? `${nPicks} game${nPicks === 1 ? '' : 's'} chosen` : '',
        chipOf(nPicks > 0, !nPicks && isNewFor({ key: '\u0000', addedAt: pu.addedAt }, avail))));
      if (host && season) await addOrgAppointments({ host, sv, org, groups, umpire, today, season,
        getSaved: () => savedDays, setSaved: next => { savedDays = next; Object.assign(days, next); last = { ...(last || {}), days: next }; paints.forEach(f => f()); },
        getLast: () => last, setLast: v => { last = v; } });
      cards.push({ orgId: m.orgId, el: h('section', { class: 'card avail-card other-org' },
        h('div', { class: 'avail-head head-status' }, h('h2', {}, org.name || m.orgName || m.orgId), standingChip(m.st, org)),
        items.length ? h('ul', { class: 'plain group-list' }, items) : h('p', { class: 'muted' }, 'No dates to answer yet.')) });
    } catch (e) { console.warn('association', m.orgId, e); }
  }
  return cards;
}

// Another association's published games for this umpire, added to the one "My Appointments" list, each day with its own
// "I can't do this" (marks them Not available that day for that association and tells its officer).
async function addOrgAppointments({ host, sv, org, groups, umpire, today, season, getSaved, setSaved, getLast, setLast }) {
  const keyOf = g => (org.gradeGroups || {})[g.grade] || g.comp || (groups[0] && groups[0].key) || 'all';
  const nameOf = k => (groups.find(x => x.key === k) || { name: k }).name;
  const mine = [];
  const upcoming = (await sv.listRounds()).filter(r => r.published && (r.end || r.start || '') >= today);
  const byRound = upcoming.length ? await sv.gamesByRound(upcoming.map(r => r.id)) : new Map();
  for (const r of upcoming) {
    for (const g of byRound.get(r.id) || []) {
      if (g.removed) continue;
      for (const d of g.days) if (d.date >= today && publishedAllocFor(r, g, d.date).some(a => a && a.p === umpire.pid)) mine.push({ g, d, r });
    }
  }
  const declinedNow = () => (getLast() && getLast().declined) || [];
  const gaveBack = ({ g, d, r }) => { const x = declinedNow().find(y => y.gameId === g.id && y.date === d.date); return !!x && !((r.publishedAt || '') > x.at); };
  const byGame = new Map();
  for (const a of mine.filter(a => !gaveBack(a))) { if (!byGame.has(a.g.id)) byGame.set(a.g.id, []); byGame.get(a.g.id).push(a); }
  for (const list of byGame.values()) {
    list.sort((a, b) => a.d.date.localeCompare(b.d.date));
    const { g } = list[0], link = mapsLink(g), k = keyOf(g);
    const li = h('li', { class: 'appt-game', 'data-org': org.id, 'data-sort': `${list[0].d.date} ${list[0].d.time || ''}` }, apptOrgLine(org.name),
      h('div', {}, h('span', { class: 'chip' }, nameOf(k)), ' ', h('span', { class: 'chip grade' }, gradeShort(g.grade)), g.roundName ? h('span', { class: 'chip' }, g.roundName) : null, ' ', `${g.home.name} v ${g.away.name}`),
      h('div', { class: 'muted' }, link ? h('a', { href: link, target: '_blank', rel: 'noopener' }, g.ground || 'Ground TBC') : (g.ground || 'Ground TBC')),
      h('div', { class: 'appt-days' }, list.map(({ d, r }) => {
        const btn = h('button', { class: 'btn small', type: 'button' }, "I can't do this");
        const row = h('div', { class: 'appt row-between', 'data-date': d.date },
          h('div', { class: 'appt-date' }, h('strong', {}, fmtDay(d.date)), d.time && h('span', { class: 'muted' }, d.time), g.days.length > 1 && h('span', { class: 'chip' }, `Day ${d.day}`)),
          h('div', { class: 'appt-action' }, btn));
        btn.onclick = async () => {
          if (!await ask(`Tell ${org.name} you can't umpire ${gradeShort(g.grade)} on ${fmtDay(d.date)}?\n\nYou will be marked "Not available" for that day and taken off the game.`, { ok: 'Can\'t Umpire', danger: true })) return;
          btn.disabled = true;
          const key = availKey(k, d.date), before = getSaved(), next = { ...before, [key]: 'no' };
          const declined = [...declinedNow().filter(x => !(x.gameId === g.id && x.date === d.date)), { roundId: r.id, gameId: g.id, comp: k, date: d.date, at: new Date().toISOString() }];
          try {
            const last = getLast() || {};
            const picks = (last.picks || []).map(p => (p.gameId === g.id ? { ...p, dates: (p.dates || []).filter(x => x !== d.date) } : p)).filter(p => (p.dates || []).length);   // a game they chose as a player umpire is given back too
            const rec = { ...last, declined, seasonId: season.id, email: umpire.email, name: umpire.name, days: next,
              modes: { ...(last.modes || {}), regular: true, player: picks.length > 0 }, picks, updatedAt: new Date().toISOString() };
            await sv.saveAvailability(rec);
            setLast(rec); setSaved(next);
            await recordWithdrawal(sv, { umpire, before, after: next, also: [{ comp: k, date: d.date }] });
            toast(`You are marked not available for that day with ${org.name}.`, 'warn');
          } catch (e) { console.error(e); btn.disabled = false; toast('Could not save that. Please try again.', 'err'); return; }
          row.remove();
          if (!li.querySelector('.appt')) { host.extra = host.extra.filter(x => x !== li); host.render(); }
        };
        return row;
      })));
    host.extra.push(li);
  }
}

// My Appointments: every published game they are appointed to, in every association they are in, soonest first.
// The page umpires land on. It is built by the same code as My Availability (so "I can't do this" works the same:
// they are marked Not available that day and the officer is told), showing only the appointments.
export const viewAppointments = ctx => viewMy(ctx, 'appointments');

async function appointmentsPage(ctx, host) {
  const { store, S } = ctx;
  ctxOrgId = () => (store.org && store.org.id) || '';
  // No games: say why, and what to do. Not in an association yet (or only waiting or not approved): join one first.
  let inOne = !!(S.umpire && membershipOf(S.umpire) === 'member');
  if (!inOne && store.listStandings) {
    try { inOne = (await store.listStandings(S.user.email)).some(st => st.u && membershipOf(st.u) === 'member'); } catch { /* keep the first answer */ }
  }
  const empty = h('section', { class: 'card appts-empty' },
    h('h2', {}, 'No Appointments Yet'),
    inOne ? [h('p', { class: 'muted' }, 'When your association publishes a round with you in it, your games show here, with the ground and the time.'),
      h('a', { class: 'btn primary', href: '/my' }, 'Give Availability')]
      : [h('p', { class: 'muted' }, 'You are not a member of an association yet. Once one approves you, the games they give you show here.'),
        h('a', { class: 'btn primary', href: '/my' }, 'See Associations')]);
  host.after = n => { empty.hidden = n > 0; };
  try { await otherOrgCards(ctx, S.user.email, todayLocal(), host); } catch (e) { console.warn('appointments in other associations', e); }   // their games there too; the cards stay on My Availability
  host.render();
  // Games played that want a match report from them (and the ones sent in the last few days), above the games to come. Older ones are on the Matches tab of Statistics.
  let reports = null;
  try { reports = await reportsDueSection(ctx); } catch (e) { console.warn('match reports', e); }
  if (reports) empty.hidden = true;
  return h('div', { class: 'narrow-page appts-page' }, installBanner(), pageHead({ title: 'My Appointments' }), reports, reports && host.list.children.length ? sectionHead('Coming Up') : null, host.list, empty);
}
