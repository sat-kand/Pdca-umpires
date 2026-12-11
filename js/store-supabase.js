// Live back-end: Supabase Auth + Postgres. Same interface as store-demo.js, so the app code is identical.
// Every association's data is kept apart by row-level security (supabase/migrations/0002_rls.sql);
// nothing here relies on the browser being honest.
// Loaded lazily from a CDN so demo mode needs no network at all.

import { merge3 } from './merge.js';
import { SUPABASE_SDK } from './config.js';
import { fixtureList } from './rounds.js';
import {
  orgToRow, rowToOrg, personRow, membershipRow, rowToUmpire, roundToRow, rowToRound,
  gameToItem, itemToGame, withdrawalToRow, rowToWithdrawal, rowToMembershipLine, rowToStanding,
} from './supabase-map.js';
import { newPid } from './logic.js';

const PAGE = 1000;
// A match report row (migration 0011) as the app reads it.
const rowToReport = r => ({ ...(r.data || {}), gameId: r.game_id, pid: r.pid, email: r.email, roundId: r.round_id || '', date: r.game_date || '', submittedAt: r.submitted_at, updatedAt: r.updated_at });
const rowToReopen = r => ({ gameId: r.game_id, pid: r.pid, until: r.until });
const reportRow = (aid, r) => { const { gameId, pid, email, roundId, date, submittedAt, updatedAt, ...data } = r; return { association_id: aid, game_id: gameId, pid: String(pid), email: String(email).toLowerCase(), round_id: roundId || null, game_date: date || null, data, submitted_at: submittedAt || new Date().toISOString(), updated_at: new Date().toISOString() }; };                                              // PostgREST returns at most 1000 rows a call
// Usage counts (migration 0015): one small row per key action, sent in the background. It never waits, never throws and
// never carries a name or an email: a missing table or a lost connection simply means one count is not kept.
const deviceKind = () => (typeof matchMedia !== 'function' ? 'desktop' : matchMedia('(display-mode: standalone)').matches ? 'app' : matchMedia('(max-width: 640px)').matches ? 'phone' : 'desktop');
const fail = ({ error }) => { if (error) throw Object.assign(new Error(error.message), { code: error.code }); };

const LINK_MESSAGE = 'This sign-in link cannot be used. It may have been used already, be more than an hour old, or have been opened in a different browser from the one you asked for it in. Get a new link below and open it in this same browser.';

export async function createSupabaseStore(cfg, { createClient } = {}) {
  createClient ||= (await import(SUPABASE_SDK)).createClient;
  // The auth library's default lock is shared by every tab (navigator.locks). On phones a tab that is closed or asleep
  // mid-refresh can hold it for good, and every later call in every tab then waits forever ("Starting..." never ends).
  // A lock within this tab only is enough: it still stops two calls in this tab refreshing the session at once.
  let chain = Promise.resolve();
  const tabLock = (_name, _timeout, fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
  const disk = makeDiskFetch({ net: makeSharedFetch(makeTimedFetch()) });
  const sb = createClient(cfg.url, cfg.anonKey, { auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, lock: tabLock },
    global: { fetch: disk.fetch } });
  let org = null;                                               // the association in use
  let me = '';
  const A = () => { if (!org) throw new Error('No association selected'); return org.id; };
  const ok = async q => { const r = await q; fail(r); return r.data; };
  const track = (name, association_id) => { try { Promise.resolve(sb.from('events').insert({ name, association_id: association_id || null, device: deviceKind() })).catch(() => {}); } catch { /* not counted */ } };
  // Every row of a query, a page at a time. `make` builds a fresh query each call.
  const all = async make => {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const rows = await ok(make().range(from, from + PAGE - 1));
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  };
  const one = async q => (await ok(q.limit(1)))[0] || null;
  sb.auth.onAuthStateChange((_e, s) => { me = ((s && s.user && s.user.email) || '').toLowerCase(); });

  // Games with their days and appointments, for one round (or all of an association's)
  const gamesOf = async (aid, rid) => {
    const q = () => sb.from('games').select('*, game_days(*)').eq('association_id', aid).order('id');
    const gs = await all(() => Array.isArray(rid) ? q().in('round_id', rid) : rid ? q().eq('round_id', rid) : q());
    const aq = () => sb.from('appointments').select('*').eq('association_id', aid);
    const ids = new Set(gs.map(g => g.id));
    // Appointments of just these games, in batches asked for together (a long list in one request is too long for the address).
    const idList = [...ids], batches = [];
    for (let i = 0; i < idList.length; i += 80) batches.push(idList.slice(i, i + 80));
    const appts = rid ? (await Promise.all(batches.map(b => all(() => aq().in('game_id', b))))).flat() : (await all(aq)).filter(a => ids.has(a.game_id));
    return assemble(gs, appts);
  };
  const assemble = (gs, appts) => {
    const by = new Map();
    for (const a of appts) (by.get(a.game_id) || by.set(a.game_id, []).get(a.game_id)).push(a);
    const out = gs.map(g => itemToGame(g, g.game_days, by.get(g.id) || []));
    out.roundOf = new Map(gs.map(g => [g.id, g.round_id]));
    return out;
  };
  // Only the games one person is appointed to (with everyone on them): their appointments first, then those games, in small batches
  // asked for together. Far less than the whole season when all that is wanted is "my games".
  const gamesOfPerson = async (aid, pid) => {
    const ids = [...new Set((await all(() => sb.from('appointments').select('game_id').eq('association_id', aid).eq('pid', pid))).map(a => a.game_id))];
    const batches = [];
    for (let i = 0; i < ids.length; i += 80) batches.push(ids.slice(i, i + 80));
    const parts = await Promise.all(batches.map(async b => {
      const [gs, appts] = await Promise.all([
        all(() => sb.from('games').select('*, game_days(*)').eq('association_id', aid).in('id', b).order('id')),
        all(() => sb.from('appointments').select('*').eq('association_id', aid).in('game_id', b))]);
      return { gs, appts };
    }));
    return byRound(assemble(parts.flatMap(x => x.gs), parts.flatMap(x => x.appts)));
  };
  const byRound = games => {
    const by = new Map();
    for (const g of games) { const k = games.roundOf.get(g.id); (by.get(k) || by.set(k, []).get(k)).push(g); }
    return by;
  };
  const saveItems = async (aid, rid, games) => {
    for (let i = 0; i < games.length; i += 100) await ok(sb.rpc('save_games', { aid, rid, items: games.slice(i, i + 100).map(gameToItem) }));
  };

  // Start-up in one request (migration 0014): the memberships, officer roles, associations and features of the person signing in,
  // kept for the few seconds start-up takes and then dropped, so every later read goes to the database as before. If the
  // function is not there yet (or fails) start-up simply asks the old way.
  let boot = null;
  const live = email => (boot && boot.email === email && Date.now() - boot.at < 15000 ? boot.d : null);
  const flagsFrom = (d, aid) => Object.fromEntries([...d.defaults.map(f => [f.key, !!f.enabled_by_default]), ...d.flags.filter(f => f.association_id === aid).map(f => [f.key, !!f.enabled])]);

  const view = id => ({                                         // a member's own view of one association
    async getUmpire(email) {
      const d = live(email);
      if (d) return rowToUmpire(d.memberships.find(m => m.association_id === id) || null);
      return rowToUmpire(await one(sb.from('memberships').select('*, people(*)').eq('association_id', id).eq('email', email)));
    },
    async saveUmpire(u) { await saveUmpire(id, u); },
    async getSeason() { return seasonOf(id); },
    async getOrg() { const o = rowToOrg(await one(sb.from('associations').select('*').eq('id', id))); if (o) o.flags = await flagsOf(id); return o; },
    async listRounds() { return (await all(() => sb.from('rounds').select('*').eq('association_id', id).eq('published', true))).map(rowToRound); },
    async listGames(rid) { return gamesOf(id, rid); },
    // Every round's games in two queries (not two per round), each round's list by its id.
    async gamesByRound(rounds) { return byRound(await gamesOf(id, rounds)); },
    async gamesOfPerson(pid) { return gamesOfPerson(id, pid); },
    async listAppointed(from, to, pid) {                    // one person's played published games (an umpire can read only their own)
      const q = sb.from('appointments').select('pid').eq('association_id', id).eq('status', 'published').gte('date', from).lt('date', to);
      return [...new Set((await ok(pid ? q.eq('pid', pid) : q)).map(r => r.pid))];
    },
    async getAvailability(seasonId, email) { const r = await one(sb.from('availability').select('data').eq('association_id', id).eq('season_id', seasonId).eq('email', email)); return r ? r.data : null; },
    // Answering from another association's card on My availability, without opening that association.
    async saveAvailability(a) { await ok(sb.from('availability').upsert({ association_id: id, season_id: a.seasonId, email: a.email, data: a, updated_at: new Date().toISOString() })); track('availability_saved', id); },
    async saveWithdrawal(w) { await ok(sb.from('withdrawals').insert(withdrawalToRow(id, w))); track('pulled_out', id); },
    async queueMail(m) { await ok(sb.from('mail_queue').insert({ association_id: id, to_email: m.to, message: m.message })); },
    // Their own match reports there, and sending one (the database checks it is theirs and they were on the game).
    async listMyReports(email) { return (await ok(sb.from('match_reports').select('*').eq('association_id', id).eq('email', email))).map(rowToReport); },
    async saveReport(r) { await ok(sb.from('match_reports').upsert(reportRow(id, r))); track('report_sent', id); },
    // Reports an admin has opened again for 24 hours (migration 0012).
    async listMyReopens() { return (await ok(sb.from('report_reopens').select('*').eq('association_id', id))).map(rowToReopen); },
  });
  const flagsOf = async id => {
    const [defs, own] = await Promise.all([
      ok(sb.from('feature_flags').select('key, enabled_by_default')),
      ok(sb.from('association_flags').select('key, enabled').eq('association_id', id)),
    ]);
    return Object.fromEntries([...(defs || []).map(f => [f.key, !!f.enabled_by_default]), ...(own || []).map(f => [f.key, !!f.enabled])]);
  };
  const seasonOf = async id => { const r = await one(sb.from('seasons').select('data').eq('association_id', id).order('updated_at', { ascending: false })); return r ? r.data : null; };

  async function saveUmpire(aid, u) {
    const email = u.email.toLowerCase();
    const p = personRow({ ...u, email });
    // A person's own details are theirs: only they can change an existing record. An officer adding a
    // brand-new member creates it, and never overwrites one.
    if (email === me) await ok(sb.from('people').upsert(p));
    else {
      // An admin adding someone: through the database function (migration 0009), which can add a person the
      // admin cannot read yet. Before that migration is run, the plain insert as before.
      const r = await sb.rpc('officer_add_person', { aid, p });
      if (r.error && /officer_add_person/.test(r.error.message || '') && /find|exist/i.test(r.error.message || '')) await ok(sb.from('people').upsert(p, { ignoreDuplicates: true }));
      else fail(r);
    }
    const m = membershipRow(aid, { ...u, email });
    if (email === me) {
      // Their own record: change the membership that is there (an "insert or update" is checked against the rule for
      // new members, which only allows a membership still waiting for approval, so it fails for an approved member).
      // Only when there is none yet is it added.
      const { association_id: _a, email: _e, pid: _p, ...change } = m;
      const done = Object.keys(change).length
        ? await ok(sb.from('memberships').update(change).eq('association_id', aid).eq('email', email).select('pid'))
        : await ok(sb.from('memberships').select('pid').eq('association_id', aid).eq('email', email));
      if (!done.length) await ok(sb.from('memberships').insert(m));
      return;
    }
    await ok(sb.from('memberships').upsert(m));
  }

  const store = {
    mode: 'supabase',
    async init() {},

    // ----- auth -----
    onAuth(cb) {
      // One source of truth: the library announces the session it starts with (INITIAL_SESSION), then every change.
      // The callback runs inside the library's lock, so the app's own work (which calls Supabase) starts just after it.
      const { data } = sb.auth.onAuthStateChange((_e, s) => {
        const e = ((s && s.user && s.user.email) || '').toLowerCase();
        me = e;
        setTimeout(() => cb(e ? { email: e } : null), 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async sendLink(email) {
      try { localStorage.setItem('pdca-last-email', email); } catch { /* private mode: the form just starts empty */ }
      fail(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + '/', shouldCreateUser: true } }));
      return { sent: true };
    },
    // Sign-in by a code typed in this tab: the email carries a code ({{ .Token }} in the Supabase email template).
    async sendCode(email) {
      try { localStorage.setItem('pdca-last-email', email); } catch { /* fine */ }
      fail(await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } }));
    },
    async verifyCode(email, token) { fail(await sb.auth.verifyOtp({ email, token, type: 'email' })); },
    // Call once at start-up. Links from before the switch to codes still work. Returns true if opened from one (?code=...).
    async completeLink() {
      // Supabase sends an already-used or expired emailed link back here with the error in the address (in the query or after the #).
      const bad = new URLSearchParams(location.search).get('error_code') ? new URLSearchParams(location.search)
        : /(^|[#&?])error_code=/.test(location.hash || '') ? new URLSearchParams(location.hash.replace(/^#\/?\??/, '')) : null;
      if (bad) {
        history.replaceState(null, '', '/');
        const { data } = await sb.auth.getSession();
        if (data && data.session) return true;                  // already signed in: the old link does not matter
        throw Object.assign(new Error(LINK_MESSAGE), { signInLink: true });
      }
      const code = new URLSearchParams(location.search).get('code');
      if (!code) return false;
      // The code is single-use: take it out of the address first, so a second start-up (or a reload) cannot try it again.
      history.replaceState(null, '', '/');
      const { error } = await Promise.race([sb.auth.exchangeCodeForSession(code),
        new Promise(r => setTimeout(() => r({ error: new Error('timed out') }), 20000))]);
      if (error) {
        const { data } = await sb.auth.getSession();            // already signed in by an earlier attempt with this same link: not a problem
        if (data && data.session) return true;
        // A used link and a link opened in another browser look the same from here (a used link also loses its key in this browser),
        // so the message names the likely causes instead of guessing one.
        throw Object.assign(new Error(LINK_MESSAGE), { signInLink: true });
      }
      return true;
    },
    // Staging only (the form is shown only when the build switches it on): the automated test accounts.
    async signInPassword(email, password) {
      if (!/@thirdumpire\.test$/.test(email)) throw new Error('Password sign-in is only for the test accounts.');
      fail(await sb.auth.signInWithPassword({ email, password }));
    },
    async signInGoogle() { fail(await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/' } })); },
    async signOut() {
      // Ending the session must work even when the auth library cannot reach the server. A phone just woken from sleep often
      // cannot: the library then fails to refresh its old token, refuses to sign out, and leaves the session stored, so the
      // app starts again still signed in. So: ask the server (not for ever), then remove what is stored here whatever happened.
      const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r({ error: new Error('timed out') }), ms))]);
      let r; try { r = await within(sb.auth.signOut(), 5000); } catch (e) { r = { error: e }; }
      if (r && r.error) { try { await within(sb.auth.signOut({ scope: 'local' }), 1500); } catch { /* removed below */ } }
      try { Object.keys(localStorage).filter(k => /^sb-.+-auth-token(-code-verifier)?$/.test(k)).forEach(k => localStorage.removeItem(k)); } catch { /* no storage */ }
      me = '';
    },
    track,
    async isPlatformAdmin(email) { return !!(await one(sb.from('platform_admins').select('email').eq('email', email))); },

    // ----- associations -----
    get org() { return org; },
    async startContext(email) {
      try { const r = await sb.rpc('start_context'); fail(r); boot = { email, at: Date.now(), d: r.data }; return true; }
      catch { boot = null; return false; }
    },
    endStart() { boot = null; },
    async useOrg(id) {
      const d = boot && boot.d;
      if (d && id) {
        const row = d.associations.find(a => a.id === id);
        if (row) { org = rowToOrg(row); org.flags = flagsFrom(d, id); return org; }
      }
      // The association and its features (the platform owner's defaults, then its own) are read together.
      const [row, flags] = id ? await Promise.all([one(sb.from('associations').select('*').eq('id', id)), flagsOf(id).catch(() => null)]) : [null, null];
      org = id ? rowToOrg(row) : null;
      if (org) org.flags = flags || await flagsOf(id);
      return org;
    },
    async getOrg(id) { return rowToOrg(await one(sb.from('associations').select('*').eq('id', id))); },
    async listMyOrgs(email) {
      const d = live(email);
      if (d) return d.associations.map(rowToOrg);
      const [m, o] = await Promise.all([
        ok(sb.from('memberships').select('association_id').eq('email', email)),
        ok(sb.from('officers').select('association_id').eq('email', email)),
      ]);
      const ids = [...new Set([...m, ...o].map(r => r.association_id))];
      if (!ids.length) return [];
      return (await ok(sb.from('associations').select('*').in('id', ids))).map(rowToOrg);
    },
    // ----- joining: the associations on Square Ump, and a person's place in each -----
    // Every association that is open to the platform (not suspended). Each decides for itself whether it is listed for new umpires.
    async listJoinableOrgs() {
      return (await ok(sb.from('associations').select('id, name, plan, config').in('plan', ['trial', 'active']).order('name'))).map(rowToOrg);
    },
    // The details already on someone's profile (kept once, whatever association they join).
    async getProfile(email) {
      const p = await one(sb.from('people').select('*').eq('email', email));
      return p ? rowToUmpire({ pid: '', email, people: p }) : null;
    },
    // A person's own details (name, mobile, date of birth, address, accreditation), kept whether or not they are in an association.
    async saveProfile(details) { await ok(sb.from('people').upsert(personRow({ ...details, email: (details.email || me).toLowerCase() }))); },
    // Where this person stands in every association they have asked to join or officiate for.
    async listStandings(email) {
      const d = live(email);
      const [m, o] = d ? [d.memberships, d.officers] : await Promise.all([
        ok(sb.from('memberships').select('association_id, pid, email, active, approved, rejected, suspended, deactivated, non_member, created_at').eq('email', email)),
        ok(sb.from('officers').select('association_id').eq('email', email)),
      ]);
      const officer = new Set(o.map(r => r.association_id));
      const out = m.map(r => ({ ...rowToStanding(r), officer: officer.has(r.association_id) }));
      for (const id of officer) if (!out.some(x => x.orgId === id)) out.push({ orgId: id, u: null, officer: true });
      return out;
    },
    // Ask to join: save the details they gave on their own profile, then add a membership that waits for approval.
    // Not tied to the association in use: a person can join one they have not opened. Safe to repeat.
    async joinOrg(orgId, details) {
      const email = (details.email || me).toLowerCase();
      const had = await one(sb.from('memberships').select('pid').eq('association_id', orgId).eq('email', email));
      await ok(sb.from('people').upsert(personRow({ ...details, email })));
      // The association's own questions are answered on the membership (needs the answers column, migration 0008).
      const answers = details.answers && Object.keys(details.answers).length ? { answers: details.answers } : {};
      if (had) {
        if (answers.answers) await ok(sb.from('memberships').update(answers).eq('association_id', orgId).eq('email', email));
        return had.pid;
      }
      const pid = newPid();
      await ok(sb.from('memberships').insert(membershipRow(orgId, { email, pid, active: false, ...answers })));
      track('join_requested', orgId);
      return pid;
    },
    // Take back a request that is still waiting (the database refuses once an officer has decided).
    async cancelJoin(orgId, email) { await ok(sb.from('memberships').delete().eq('association_id', orgId).eq('email', email)); },
    // The people in this association who might be waiting for approval (not active); the app picks out who is.
    async listJoinRequests() { return (await all(() => sb.from('memberships').select('*, people(*)').eq('association_id', A()).eq('active', false).order('created_at'))).map(rowToUmpire); },
    async rememberOrg() {},                                    // membership and officer rows are the list; nothing to remember
    async createOrg(o, email) {
      const row = orgToRow({ ...o, createdBy: email });
      await ok(sb.from('associations').insert(row));
      await ok(sb.from('officers').insert({ association_id: o.id, email }));
      track('association_created', o.id);
      return rowToOrg(row);
    },
    async saveOrg(patch) {
      const next = { ...org, ...patch };
      const { id, createdBy, plan, flags, playhqOrgId, ...rest } = next;   // the plan, flags and PlayHQ organisation are the platform owner's to change
      const row = orgToRow(rest); delete row.created_by;
      await ok(sb.from('associations').update(row).eq('id', org.id));
      org = next;
    },
    async listAdmins() { return (await ok(sb.from('officers').select('email').eq('association_id', A()))).map(r => r.email); },
    // Admins with what each may do (perms null = Full Admin). Before migration 0013 there are no permissions: all Full.
    async listOfficers() {
      const r = await sb.from('officers').select('email, perms').eq('association_id', A());
      if (r.error && /perms/.test(r.error.message || '')) { store.permsReady = false; return (await this.listAdmins()).map(email => ({ email, perms: null })); }
      store.permsReady = true;
      return (await ok(r)).map(x => ({ email: x.email, perms: x.perms || null }));
    },
    async getMyPerms(email) {
      const d = live(email);
      if (d) { const o = d.officers.find(x => x.association_id === A()); return o ? o.perms || null : null; }
      const r = await sb.from('officers').select('perms').eq('association_id', A()).eq('email', email).maybeSingle();
      if (r.error) return null;                                     // no permissions yet (before 0013): a Full Admin
      return r.data ? (r.data.perms || null) : null;
    },
    async setAdminPerms(email, perms) {
      if (store.permsReady === false) throw new Error('Admin permissions need the database update (migration 0013) first.');
      await ok(sb.from('officers').update({ perms }).eq('association_id', A()).eq('email', email));
    },
    async addAdmin(email, perms = null) {
      const row = { association_id: A(), email: email.toLowerCase() };
      if (perms) row.perms = perms;
      await ok(sb.from('officers').upsert(row, { ignoreDuplicates: true }));
    },
    async removeAdmin(email) { await ok(sb.from('officers').delete().eq('association_id', A()).eq('email', email)); },
    async isAdmin(email) { const d = live(email); if (d && org) return d.officers.some(o => o.association_id === org.id); return !!org && !!(await one(sb.from('officers').select('email').eq('association_id', org.id).eq('email', email))); },

    // ----- umpires -----
    memberView: view,
    async getUmpire(email) { return view(A()).getUmpire(email); },
    async saveUmpire(u) { return saveUmpire(A(), u); },
    async deleteUmpire(email) { await ok(sb.from('memberships').delete().eq('association_id', A()).eq('email', email)); },
    async getUmpireByPid(pid) { return rowToUmpire(await one(sb.from('memberships').select('*, people(*)').eq('association_id', A()).eq('pid', pid))); },
    async listUmpires() { return (await all(() => sb.from('memberships').select('*, people(*)').eq('association_id', A()).order('pid'))).map(rowToUmpire); },

    // ----- rounds & games -----
    async listRounds() { return (await all(() => sb.from('rounds').select('*').eq('association_id', A()).order('start_date', { ascending: false }))).map(rowToRound); },
    async getRound(id) { return rowToRound(await one(sb.from('rounds').select('*').eq('association_id', A()).eq('id', id))); },
    async saveRound(r) {
      const old = await this.getRound(r.id);
      await ok(sb.from('rounds').upsert(roundToRow(A(), { ...(old || {}), ...r })));
      if (r.published && !(old && old.published)) track('round_published', A());
    },
    listGames(rid) { return gamesOf(A(), rid); },
    // Every round's games in two queries (not two per round), each round's list by its id.
    async gamesByRound(rounds) { return byRound(await gamesOf(A(), rounds)); },
    async gamesOfPerson(pid) { return gamesOfPerson(A(), pid); },
    // Who was on a published game from `from` up to (not including) `to`: the pids, once each.
    async listAppointed(from, to) {
      const rows = await all(() => sb.from('appointments').select('pid').eq('association_id', A()).eq('status', 'published').gte('date', from).lt('date', to));
      return [...new Set(rows.map(r => r.pid))];
    },
    async saveGame(rid, g) { await saveItems(A(), rid, [g]); },
    async saveGames(rid, games) { await saveItems(A(), rid, games); },

    // ----- PlayHQ fixtures: asked of the `playhq` Edge Function, which holds the key -----
    async playhq(action, params = {}) {
      const { data, error } = await sb.functions.invoke('playhq', { body: { action, associationId: A(), ...params } });
      if (error) throw new Error('Could not reach the fixture service. Try again in a minute.');
      if (data && data.error) throw new Error(data.error);
      return data;
    },

    // ----- season calendar (the dates umpires answer for) -----
    getSeason() { return seasonOf(A()); },
    async saveSeason(s) {
      const id = String((s && s.id) || 'season');
      await ok(sb.from('seasons').upsert({ association_id: A(), id, name: s.name || null, data: s, updated_at: new Date().toISOString() }));
    },

    // ----- availability: one row per umpire per season -----
    getAvailability: (seasonId, email) => view(A()).getAvailability(seasonId, email),
    async saveAvailability(a) {
      await ok(sb.from('availability').upsert({ association_id: A(), season_id: a.seasonId, email: a.email, data: a, updated_at: new Date().toISOString() }));
      track('availability_saved', A());
    },
    async listAvailability(seasonId) { return (await all(() => sb.from('availability').select('data').eq('association_id', A()).eq('season_id', seasonId))).map(r => r.data); },

    // ----- withdrawals, mail, settings -----
    async listWithdrawals() { return (await all(() => sb.from('withdrawals').select('*').eq('association_id', A()))).map(rowToWithdrawal); },
    async saveWithdrawal(w) {
      const old = await one(sb.from('withdrawals').select('*').eq('association_id', A()).eq('id', w.id));
      const row = withdrawalToRow(A(), { ...(old ? rowToWithdrawal(old) : {}), ...w });
      // An upsert is checked as an insert first, and only an umpire recording their own pull-out may insert: the officer
      // marking it handled has to be a plain update.
      if (old) await ok(sb.from('withdrawals').update(row).eq('association_id', A()).eq('id', w.id));
      else { await ok(sb.from('withdrawals').insert(row)); track('pulled_out', A()); }
    },
    async queueMail(m) { await ok(sb.from('mail_queue').insert({ association_id: A(), to_email: m.to, message: m.message })); },
    // ----- match reports (migration 0011): every umpire's, for the games that finished between two dates -----
    async listReports(from, to) {
      return (await all(() => sb.from('match_reports').select('*').eq('association_id', A()).gte('game_date', from).lte('game_date', to).order('game_date'))).map(rowToReport);
    },
    listMyReports: email => view(A()).listMyReports(email),
    saveReport: r => view(A()).saveReport(r),
    async listReopens() { return (await all(() => sb.from('report_reopens').select('*').eq('association_id', A()))).map(rowToReopen); },
    listMyReopens: () => view(A()).listMyReopens(),
    async reopenReport(gameId, pid, until, by) { await ok(sb.from('report_reopens').upsert({ association_id: A(), game_id: gameId, pid: String(pid), until, by_email: by || null })); },
    async closeReport(gameId, pid) { await ok(sb.from('report_reopens').delete().eq('association_id', A()).eq('game_id', gameId).eq('pid', String(pid))); },
    async deleteReport(gameId, pid) { await ok(sb.from('match_reports').delete().eq('association_id', A()).eq('game_id', gameId).eq('pid', String(pid))); },
    async getSettings() { const r = await one(sb.from('association_settings').select('data').eq('association_id', A())); return (r && r.data) || {}; },
    async saveSettings(s) {
      const cur = await this.getSettings();
      await ok(sb.from('association_settings').upsert({ association_id: A(), data: { ...cur, ...s } }));
    },

    // Members read the fixtures straight from the games tables (appointments are held back until a round is published).
    async saveFixtureList() {},
    async listFixtureLists() {
      const rounds = (await all(() => sb.from('rounds').select('*').eq('association_id', A()))).map(rowToRound);
      const games = await gamesOf(A());
      const byRound = new Map();
      for (const g of games) { const k = games.roundOf.get(g.id); (byRound.get(k) || byRound.set(k, []).get(k)).push(g); }
      return rounds.map(r => fixtureList(r, byRound.get(r.id) || []));
    },

    // ----- memberships across associations: membership only (association, type, active, since) -----
    async saveMembershipLink() {},                              // derived from memberships; nothing to write
    async listMemberships(email) {
      const rows = await ok(sb.from('memberships').select('association_id, membership, active, member_since, associations(name)').eq('email', email));
      return rows.map(rowToMembershipLine);
    },
  };
  // Opening the installed app: reads come from the copy kept on the phone (what the service worker saved last time),
  // so the first page is drawn at once; the app then reads everything again from the network.
  store.setDiskFirst = on => { disk.on = !!on; if (!on && store.clearMemory) store.clearMemory(); };
  return withReadCache(store, () => me);
}

// Reads that are asked for again within a few seconds (moving between pages and tabs) are answered from memory,
// and identical reads in flight at the same moment share one request. Any write, sign-in or association switch
// empties it, so the person's own changes always show straight away; other people's changes appear within TTL.
// Each caller gets its own copy of every row, so a page that edits what it was given cannot change what is kept.
const CACHED = ['getSeason', 'getOrg', 'getSettings', 'listRounds', 'listUmpires', 'listAvailability', 'listWithdrawals', 'listAdmins', 'getUmpire', 'getUmpireByPid', 'getRound', 'listMemberships',
  'listGames', 'gamesByRound', 'gamesOfPerson', 'getAvailability', 'listMyOrgs', 'listStandings', 'getProfile', 'listJoinRequests', 'listJoinableOrgs', 'listFixtureLists', 'listReports', 'listMyReports', 'listReopens', 'listMyReopens'];
// A read answered from a list already in memory (one member, or one umpire's availability, from the whole list).
const FROM_LIST = {
  getUmpireByPid: { list: 'listUmpires', args: () => [], pick: (all, [pid]) => all.find(u => String(u.pid) === String(pid)) || null },
  getUmpire: { list: 'listUmpires', args: () => [], pick: (all, [email]) => all.find(u => u.email === email) || null },
  getAvailability: { list: 'listAvailability', args: ([seasonId]) => [seasonId], pick: (all, [, email]) => all.find(a => a.email === email) || null },
};
export function withReadCache(store, who = () => '') {
  // Every read is answered from memory once it has been read: nothing is read again behind the scenes. The memory is
  // emptied by a save (so a person always sees their own change), by pull to refresh and by opening the app again.
  // Saves of availability, member details and allocations first read the latest copy and merge it field by field
  // (see merge.js); when someone else changed the same thing, the person is asked (store.onConflict).
  const cache = new Map();
  const bases = new Map();                     // the last copy of each record read from the database: what the screen was drawn from
  store.dataVersion = 0;                       // goes up whenever something is saved: a page kept from before it is out of date
  const fresh = v => v instanceof Map ? new Map([...v].map(([k, x]) => [k, fresh(x)])) : Array.isArray(v) ? v.map(x => (x && typeof x === 'object' && !Array.isArray(x) ? { ...x } : x)) : v && typeof v === 'object' ? { ...v } : v;
  const org = () => (store.org ? store.org.id : '');
  const keyOf = (name, args) => `${who()}|${org()}|${name}|${JSON.stringify(args)}`;
  const bkey = (...k) => [org(), ...k].join('|');
  const keep = (k, v) => bases.set(k, structuredClone(v));
  const remember = (name, args, v) => {
    try {
      if (name === 'listUmpires' && Array.isArray(v)) v.forEach(u => u && keep(bkey('u', u.email), u));
      if ((name === 'getUmpire' || name === 'getUmpireByPid') && v) keep(bkey('u', v.email), v);
      if (name === 'listAvailability' && Array.isArray(v)) v.forEach(a => a && keep(bkey('a', args[0], a.email), a));
      if (name === 'getAvailability') keep(bkey('a', args[0], args[1]), v || { seasonId: args[0], email: args[1], days: {} });
      if (name === 'listGames' && Array.isArray(v)) v.forEach(g => g && keep(bkey('g', args[0], g.id), g));
      if (name === 'gamesByRound' && v instanceof Map) v.forEach((gs, rid) => (gs || []).forEach(g => g && keep(bkey('g', rid, g.id), g)));
    } catch { /* a copy that cannot be kept is simply not checked */ }
  };
  const raw = {};
  let netFirst = 0;
  const load = (name, args, key) => {
    const hit = { at: Date.now(), p: Promise.resolve(raw[name].apply(store, args)) };
    hit.p.then(v => { hit.value = v; hit.has = true; remember(name, args, v); }, () => { if (cache.get(key) === hit) cache.delete(key); });
    cache.set(key, hit);
    return hit;
  };
  const writes = {};
  for (const name of Object.keys(store)) {
    const fn = store[name];
    if (typeof fn !== 'function' || ['onAuth', 'saveMembershipLink', 'setDiskFirst', 'onConflict', 'onMerged', 'memberView', 'startContext', 'endStart'].includes(name)) continue;       // saveMembershipLink writes nothing here; memberView only hands back a reader
    if (CACHED.includes(name)) {
      raw[name] = fn;
      store[name] = (...args) => {
        const key = keyOf(name, args);
        let hit = cache.get(key);
        if (netFirst > 0 && !(hit && !hit.has)) return load(name, args, key).p.then(fresh);      // checking for changes: the network, and keep what it says
        if (hit && hit.has) return Promise.resolve(fresh(hit.value));
        const from = FROM_LIST[name];
        if (!hit && from) {
          const list = cache.get(keyOf(from.list, from.args(args)));
          if (list && list.has && Array.isArray(list.value)) return Promise.resolve(fresh(from.pick(list.value, args)));
        }
        if (!hit) hit = load(name, args, key);
        return hit.p.then(fresh);
      };
    } else if (!/^(get|list)/.test(name)) {
      // Anything else may change data: empty the memory before and after. A helper that answers straight away
      // (memberView hands back another association's reader) must keep doing so, not turn into a promise.
      writes[name] = store[name] = (...args) => {
        cache.clear(); store.dataVersion++;
        const r = fn.apply(store, args);
        return r && typeof r.then === 'function' ? r.finally(() => { cache.clear(); store.dataVersion++; }) : r;
      };
    }
  }

  // ----- saving over someone else's change -----
  const nameOfPid = pid => { for (const [k, u] of bases) if (k.startsWith(org() + '|u|') && String(u.pid) === String(pid)) return u.name || [u.firstName, u.lastName].filter(Boolean).join(' '); return 'Someone'; };
  const emailOfPid = pid => { for (const [k, u] of bases) if (k.startsWith(org() + '|u|') && String(u.pid) === String(pid)) return u.email; return ''; };
  const people = (alloc, date) => new Set(((alloc || {})[date] || []).filter(a => a && a.p).map(a => String(a.p)));
  const gameName = g => [g.grade, g.home && g.away && `${g.home.name} v ${g.away.name}`].filter(Boolean).join(': ');
  const GUARDED = {
    saveAvailability: {
      kind: 'availability',
      base: ([a]) => bases.get(bkey('a', a.seasonId, a.email)),
      latest: async ([a]) => (raw.getAvailability ? (await raw.getAvailability.call(store, a.seasonId, a.email)) : null) || { seasonId: a.seasonId, email: a.email, days: {} },
      args: ([a], merged) => [merged],
      key: ([a]) => bkey('a', a.seasonId, a.email),
    },
    saveUmpire: {
      kind: 'member',
      base: ([u]) => u && u.email && bases.get(bkey('u', u.email)),
      latest: async ([u]) => (raw.getUmpire ? raw.getUmpire.call(store, u.email) : null),
      args: ([u], merged) => [merged],
      key: ([u]) => bkey('u', u.email),
    },
    saveGame: {
      kind: 'game',
      base: ([rid, g]) => g && bases.get(bkey('g', rid, g.id)),
      latest: async ([rid, g]) => {
        const all = raw.listGames ? await raw.listGames.call(store, rid) : [];
        (all || []).forEach(x => x && keep(bkey('g', rid, x.id) + '|latest', x));
        return (all || []).find(x => x.id === g.id) || null;
      },
      args: ([rid], merged) => [rid, merged],
      key: ([rid, g]) => bkey('g', rid, g.id),
      // Allocating someone new: are they still free that day, and still available?
      extra: async ([rid, g], base, merged) => {
        const out = [];
        for (const [date] of Object.entries(merged.alloc || {})) {
          const before = people(base.alloc, date);
          for (const pid of people(merged.alloc, date)) {
            if (before.has(pid)) continue;
            const who = nameOfPid(pid);
            for (const [k, other] of bases) {
              if (!k.startsWith(bkey('g', rid, '')) || !k.endsWith('|latest') || other.id === g.id) continue;
              const was = bases.get(k.slice(0, -'|latest'.length));
              if (people(other.alloc, date).has(pid) && !(was && people(was.alloc, date).has(pid))) out.push(`${who} has just been put on ${gameName(other) || 'another game'} that day by someone else.`);
            }
            const email = emailOfPid(pid);
            const ak = [...bases.keys()].find(k => k.startsWith(org() + '|a|') && k.endsWith('|' + email));
            if (email && ak && raw.getAvailability) {
              const season = ak.split('|')[2];
              const now = await raw.getAvailability.call(store, season, email).catch(() => null);
              const then = bases.get(ak);
              const no = av => Object.entries((av && av.days) || {}).some(([d, v]) => d.endsWith(date) && v === 'no');
              if (no(now) && !no(then)) out.push(`${who} has since said they are not available on that day.`);
            }
          }
        }
        return out;
      },
    },
  };
  for (const [name, gd] of Object.entries(GUARDED)) {
    const write = writes[name];
    if (!write) continue;
    store[name] = async (...args) => {
      const base = gd.base(args);
      if (!base || store.mergeOff) return write(...args);           // nothing read before (a new record): saved as it is
      const latest = await gd.latest(args).catch(() => null);
      if (!latest) return write(...args);
      const mine = name === 'saveGame' ? args[1] : args[0];
      const { merged, conflicts, theirs } = merge3(base, mine, latest);
      const lines = [...conflicts.map(c => describe(gd.kind, c, nameOfPid)), ...(gd.extra ? await gd.extra(args, base, merged) : [])];
      const uniq = [...new Set(lines.filter(Boolean))];
      if (uniq.length) {
        const go = store.onConflict ? await store.onConflict({ kind: gd.kind, lines: uniq }) : true;
        if (!go) {
          cache.clear(); store.dataVersion++;
          const e = new Error(''); e.name = ''; e.quiet = true; e.reload = true;
          throw e;
        }
      }
      await write(...gd.args(args, merged));
      keep(gd.key(args), merged);
      if (theirs.length && gd.kind !== 'game' && store.onMerged) setTimeout(() => store.onMerged({ kind: gd.kind }), 0);   // show their change too
      return { merged, theirs: theirs.length > 0 };
    };
  }

  // Saving many games at once (Clear All, Auto-Allocate) is the officer's own change: what they saved is now what they have
  // read, so their next save of one of those games is not mistaken for a clash with it.
  if (writes.saveGames) {
    const bulk = writes.saveGames;
    store.saveGames = async (rid, games, ...rest) => {
      const r = await bulk(rid, games, ...rest);
      (games || []).forEach(g => g && g.id != null && keep(bkey('g', rid, g.id), g));
      return r;
    };
  }

  // Another association's reader (an umpire's cards on My Availability): its availability saves are checked the same way.
  if (typeof store.memberView === 'function') {
    const makeView = store.memberView;
    store.memberView = id => {
      const v = makeView.call(store, id);
      if (!v || typeof v.saveAvailability !== 'function') return v;
      const seen = new Map();
      const g = { ...v };
      g.getAvailability = async (sid, email) => { const r = await v.getAvailability(sid, email); seen.set(sid + '|' + email, structuredClone(r || { seasonId: sid, email, days: {} })); return r; };
      g.saveAvailability = async a => {
        const k = a.seasonId + '|' + a.email, base = seen.get(k);
        let toSave = a, theirs = false;
        if (base && !store.mergeOff) {
          const latest = (await v.getAvailability(a.seasonId, a.email).catch(() => null)) || { seasonId: a.seasonId, email: a.email, days: {} };
          const m = merge3(base, a, latest);
          const lines = [...new Set(m.conflicts.map(c => describe('availability', c, () => '')).filter(Boolean))];
          if (lines.length && store.onConflict && !(await store.onConflict({ kind: 'availability', lines }))) {
            cache.clear(); store.dataVersion++;
            const e = new Error(''); e.name = ''; e.quiet = true; e.reload = true; throw e;
          }
          toSave = m.merged; theirs = m.theirs.length > 0;
        }
        await v.saveAvailability(toSave);
        seen.set(k, structuredClone(toSave));
        cache.clear(); store.dataVersion++;
        if (theirs && store.onMerged) setTimeout(() => store.onMerged({ kind: 'availability' }), 0);
        return { merged: toSave, theirs };
      };
      // A report sent to another association: the pages kept from before it (Appointments, Statistics) are out of date.
      if (typeof v.saveReport === 'function') g.saveReport = async r => { try { return await v.saveReport(r); } finally { cache.clear(); store.dataVersion++; } };
      return g;
    };
  }
  store.refreshData = () => { cache.clear(); bases.clear(); store.dataVersion++; };      // pull to refresh: read everything again
  store.clearMemory = () => cache.clear();
  // While a check for other people's changes runs, reads go to the network (and refresh the memory).
  store.fromNetwork = async fn => { netFirst++; try { return await fn(); } finally { netFirst--; } };
  // The copy of a game that changes by others are told apart from (a draft kept on this device remembers the one it started from).
  store.setGameBase = (rid, g) => { if (g && g.id != null) keep(bkey('g', rid, g.id), g); };
  store.forgetBases = () => bases.clear();                                 // forget what was read, without counting as a change
  return store;
}

// A fetch that, while `on`, answers database reads from the copy the service worker saved last time (and still asks
// the network, so that copy is brought up to date for next time). Writes, and reads with no saved copy, go to the
// network as usual. A saved answer is only used when it is the same shape as the one asked for (one row or a list).
export function makeDiskFetch({ cacheStore = (typeof caches !== 'undefined' ? caches : null), net = (...a) => fetch(...a), cacheName = 'tu-data-v1' } = {}) {
  const d = { on: false };
  d.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = String(init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    if (d.on && cacheStore && method === 'GET' && /\/rest\/v1\//.test(url)) {
      try {
        const hdrs = new Headers(init.headers || (typeof input === 'object' ? input.headers : undefined));
        const wantOne = /vnd\.pgrst\.object/.test(hdrs.get('accept') || '');
        const hit = await (await cacheStore.open(cacheName)).match(url, { ignoreVary: true });
        if (hit && /vnd\.pgrst\.object/.test(hit.headers.get('content-type') || '') === wantOne) {
          net(input, init).catch(() => {});                 // brings the saved copy up to date for next time
          return hit;
        }
      } catch { /* no saved copy: ask the network */ }
    }
    return net(input, init);
  };
  return d;
}

// The same database read asked for twice within a few seconds (start-up asks for another association's details from several
// places at once) goes out once and every asker gets a copy of the answer. Any save empties it, so nobody reads around
// their own change, and after the few seconds every read is fresh again.
export function makeSharedFetch(base, { ttlMs = 3000, now = () => Date.now() } = {}) {
  const seen = new Map();
  return (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = String(init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    if (method !== 'GET') { seen.clear(); return base(input, init); }
    if (!/\/rest\/v1\//.test(url) || (init.signal && init.signal.aborted)) return base(input, init);
    const hdrs = new Headers(init.headers || (typeof input === 'object' ? input.headers : undefined));
    const key = url + '|' + (hdrs.get('accept') || '') + '|' + (hdrs.get('authorization') || '');
    const hit = seen.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.p.then(r => r.clone());
    const p = Promise.resolve(base(input, init));
    const entry = { at: now(), p };
    seen.set(key, entry);
    p.then(r => { if (!r || !r.ok) seen.delete(key); }, () => seen.delete(key));
    return p.then(r => r.clone());
  };
}

// A phone that has been asleep keeps connections that no longer work: a request on one waits for ever, and the page waits
// with it. So every request has a time limit. A read that gets no answer is tried once more on a fresh connection; a save
// or a sign-in request is not repeated (it may have got through), it just fails with a message the app can show.
export function makeTimedFetch(base = (...a) => fetch(...a), { firstMs = 10000, retryMs = 25000, writeMs = 60000, authMs = 10000 } = {}) {
  const once = (input, init, ms) => new Promise((resolve, reject) => {
    const ctl = new AbortController();
    const caller = init && init.signal;
    let timedOut = false;
    const onCaller = () => ctl.abort();
    const done = () => { clearTimeout(timer); if (caller) caller.removeEventListener('abort', onCaller); };
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, ms);
    if (caller) { if (caller.aborted) ctl.abort(); else caller.addEventListener('abort', onCaller, { once: true }); }
    base(input, { ...init, signal: ctl.signal }).then(
      r => { done(); resolve(r); },
      e => { done(); reject(timedOut ? Object.assign(new Error('The server did not answer in time'), { name: 'TimeoutError' }) : e); });
  });
  return (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = String(init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    if (/\/auth\/v1\//.test(url)) return once(input, init, authMs);
    if (method !== 'GET' && method !== 'HEAD') return once(input, init, writeMs);
    return once(input, init, firstMs).catch(e => { if (init.signal && init.signal.aborted) throw e; return once(input, init, retryMs); });
  };
}

// One line for each thing both changed, in words.
function describe(kind, c, nameOfPid) {
  const v = x => x === 'yes' ? 'Available' : x === 'no' ? 'Not Available' : x == null || x === '' ? 'blank' : String(x);
  const day = d => { try { return new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }); } catch { return d; } };
  const parts = c.path.split('/').slice(1);
  if (kind === 'availability' && parts[0] === 'days') {
    const d = (/(\d{4}-\d{2}-\d{2})/.exec(parts[1]) || [])[1];
    return `${d ? day(d) : parts[1]}: they now say ${v(c.theirs)}; you chose ${v(c.mine)}.`;
  }
  if (kind === 'game' && parts[0] === 'alloc') {
    const [, date, i, field] = parts;
    if (field && field !== 'p') return '';                                  // the name next to the person: same slot, said once
    const slot = `${day(date)}, umpire ${Number(i) + 1}`;
    return c.theirs == null ? `${slot}: someone else has emptied it.` : `${slot}: someone else has put ${field ? nameOfPid(c.theirs) : 'someone'} there.`;
  }
  const label = parts.join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, x => x.toUpperCase());
  return `${label}: someone else changed it to ${v(c.theirs)}; you have ${v(c.mine)}.`;
}
