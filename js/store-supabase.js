// Live back-end: Supabase Auth + Postgres. Same interface as store-demo.js, so the app code is identical.
// Every association's data is kept apart by row-level security (supabase/migrations/0002_rls.sql);
// nothing here relies on the browser being honest.
// Loaded lazily from a CDN so demo mode needs no network at all.

import { SUPABASE_SDK } from './config.js';
import { fixtureList } from './rounds.js';
import {
  orgToRow, rowToOrg, personRow, membershipRow, rowToUmpire, roundToRow, rowToRound,
  gameToItem, itemToGame, withdrawalToRow, rowToWithdrawal, rowToMembershipLine, rowToStanding,
} from './supabase-map.js';
import { newPid } from './logic.js';

const PAGE = 1000;                                              // PostgREST returns at most 1000 rows a call
const fail = ({ error }) => { if (error) throw Object.assign(new Error(error.message), { code: error.code }); };

const LINK_MESSAGE = 'This sign-in link cannot be used. It may have been used already, be more than an hour old, or have been opened in a different browser from the one you asked for it in. Get a new link below and open it in this same browser.';

export async function createSupabaseStore(cfg, { createClient } = {}) {
  createClient ||= (await import(SUPABASE_SDK)).createClient;
  // The auth library's default lock is shared by every tab (navigator.locks). On phones a tab that is closed or asleep
  // mid-refresh can hold it for good, and every later call in every tab then waits forever ("Starting..." never ends).
  // A lock within this tab only is enough: it still stops two calls in this tab refreshing the session at once.
  let chain = Promise.resolve();
  const tabLock = (_name, _timeout, fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
  const disk = makeDiskFetch();
  const sb = createClient(cfg.url, cfg.anonKey, { auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, lock: tabLock },
    global: { fetch: disk.fetch } });
  let org = null;                                               // the association in use
  let me = '';
  const A = () => { if (!org) throw new Error('No association selected'); return org.id; };
  const ok = async q => { const r = await q; fail(r); return r.data; };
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
    const gs = await all(() => rid ? q().eq('round_id', rid) : q());
    const aq = () => sb.from('appointments').select('*').eq('association_id', aid);
    const ids = new Set(gs.map(g => g.id));
    const appts = (await all(() => rid ? aq().in('game_id', [...ids]) : aq())).filter(a => ids.has(a.game_id));
    const by = new Map();
    for (const a of appts) (by.get(a.game_id) || by.set(a.game_id, []).get(a.game_id)).push(a);
    const out = gs.map(g => itemToGame(g, g.game_days, by.get(g.id) || []));
    out.roundOf = new Map(gs.map(g => [g.id, g.round_id]));
    return out;
  };
  const saveItems = async (aid, rid, games) => {
    for (let i = 0; i < games.length; i += 100) await ok(sb.rpc('save_games', { aid, rid, items: games.slice(i, i + 100).map(gameToItem) }));
  };

  const view = id => ({                                         // a member's own view of one association
    async getUmpire(email) { return rowToUmpire(await one(sb.from('memberships').select('*, people(*)').eq('association_id', id).eq('email', email))); },
    async saveUmpire(u) { await saveUmpire(id, u); },
    async getSeason() { return seasonOf(id); },
    async getOrg() { const o = rowToOrg(await one(sb.from('associations').select('*').eq('id', id))); if (o) o.flags = await flagsOf(id); return o; },
    async listRounds() { return (await all(() => sb.from('rounds').select('*').eq('association_id', id).eq('published', true))).map(rowToRound); },
    async listGames(rid) { return gamesOf(id, rid); },
    async getAvailability(seasonId, email) { const r = await one(sb.from('availability').select('data').eq('association_id', id).eq('season_id', seasonId).eq('email', email)); return r ? r.data : null; },
    // Answering from another association's card on My availability, without opening that association.
    async saveAvailability(a) { await ok(sb.from('availability').upsert({ association_id: id, season_id: a.seasonId, email: a.email, data: a, updated_at: new Date().toISOString() })); },
    async saveWithdrawal(w) { await ok(sb.from('withdrawals').insert(withdrawalToRow(id, w))); },
    async queueMail(m) { await ok(sb.from('mail_queue').insert({ association_id: id, to_email: m.to, message: m.message })); },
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
      // If the server cannot be reached the library keeps the session; always end it in this browser.
      let r; try { r = await sb.auth.signOut(); } catch (e) { r = { error: e }; }
      if (r && r.error) { try { await sb.auth.signOut({ scope: 'local' }); } catch { /* nothing more to clear */ } }
      me = '';
    },
    async isPlatformAdmin(email) { return !!(await one(sb.from('platform_admins').select('email').eq('email', email))); },

    // ----- associations -----
    get org() { return org; },
    async useOrg(id) {
      org = id ? rowToOrg(await one(sb.from('associations').select('*').eq('id', id))) : null;
      // Features the platform owner has switched on for this association (defaults, then the association's own).
      if (org) {
        org.flags = await flagsOf(id);
      }
      return org;
    },
    async getOrg(id) { return rowToOrg(await one(sb.from('associations').select('*').eq('id', id))); },
    async listMyOrgs(email) {
      const [m, o] = await Promise.all([
        ok(sb.from('memberships').select('association_id').eq('email', email)),
        ok(sb.from('officers').select('association_id').eq('email', email)),
      ]);
      const ids = [...new Set([...m, ...o].map(r => r.association_id))];
      if (!ids.length) return [];
      return (await ok(sb.from('associations').select('*').in('id', ids))).map(rowToOrg);
    },
    // ----- joining: the associations on Third Umpire, and a person's place in each -----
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
      const [m, o] = await Promise.all([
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
    async addAdmin(email) { await ok(sb.from('officers').upsert({ association_id: A(), email: email.toLowerCase() }, { ignoreDuplicates: true })); },
    async removeAdmin(email) { await ok(sb.from('officers').delete().eq('association_id', A()).eq('email', email)); },
    async isAdmin(email) { return !!org && !!(await one(sb.from('officers').select('email').eq('association_id', org.id).eq('email', email))); },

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
    },
    listGames(rid) { return gamesOf(A(), rid); },
    // Every round's games in two queries (not two per round), each round's list by its id.
    async gamesByRound() {
      const games = await gamesOf(A());
      const by = new Map();
      for (const g of games) { const k = games.roundOf.get(g.id); (by.get(k) || by.set(k, []).get(k)).push(g); }
      return by;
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
      else await ok(sb.from('withdrawals').insert(row));
    },
    async queueMail(m) { await ok(sb.from('mail_queue').insert({ association_id: A(), to_email: m.to, message: m.message })); },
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
  'listGames', 'gamesByRound', 'getAvailability', 'listMyOrgs', 'listStandings', 'getProfile', 'listJoinRequests', 'listJoinableOrgs', 'listFixtureLists'];
// A read answered from a list already in memory (one member, or one umpire's availability, from the whole list).
const FROM_LIST = {
  getUmpireByPid: { list: 'listUmpires', args: () => [], pick: (all, [pid]) => all.find(u => String(u.pid) === String(pid)) || null },
  getUmpire: { list: 'listUmpires', args: () => [], pick: (all, [email]) => all.find(u => u.email === email) || null },
  getAvailability: { list: 'listAvailability', args: ([seasonId]) => [seasonId], pick: (all, [, email]) => all.find(a => a.email === email) || null },
};
export function withReadCache(store, who = () => '', ttl = 20000) {
  // Every read is answered from memory when it can be, at once; if that copy is older than `ttl` it is read again
  // behind the scenes for next time. Only a save empties the memory (so a person always sees their own change).
  const cache = new Map();
  store.dataVersion = 0;                       // goes up whenever something is saved: a page kept from before it is out of date
  const fresh = v => v instanceof Map ? new Map([...v].map(([k, x]) => [k, fresh(x)])) : Array.isArray(v) ? v.map(x => (x && typeof x === 'object' && !Array.isArray(x) ? { ...x } : x)) : v && typeof v === 'object' ? { ...v } : v;
  const keyOf = (name, args) => `${who()}|${store.org ? store.org.id : ''}|${name}|${JSON.stringify(args)}`;
  const raw = {};
  let netFirst = 0;
  const load = (name, args, key) => {
    const hit = { at: Date.now(), p: Promise.resolve(raw[name].apply(store, args)) };
    hit.p.then(v => { hit.value = v; hit.has = true; }, () => { if (cache.get(key) === hit) cache.delete(key); });
    cache.set(key, hit);
    return hit;
  };
  for (const name of Object.keys(store)) {
    const fn = store[name];
    if (typeof fn !== 'function' || ['onAuth', 'saveMembershipLink', 'setDiskFirst'].includes(name)) continue;       // saveMembershipLink writes nothing here
    if (CACHED.includes(name)) {
      raw[name] = fn;
      store[name] = (...args) => {
        const key = keyOf(name, args);
        let hit = cache.get(key);
        if (netFirst > 0 && !(hit && !hit.has)) return load(name, args, key).p.then(fresh);      // checking for changes: the network, and keep what it says
        if (hit && hit.has) {
          if (Date.now() - hit.at > ttl && !hit.again) {                     // old: read again for next time, answer now
            hit.again = true;
            const ver = store.dataVersion;
            Promise.resolve(raw[name].apply(store, args)).then(v => { if (cache.get(key) === hit && store.dataVersion === ver) { hit.value = v; hit.at = Date.now(); } })
              .catch(() => {}).finally(() => { hit.again = false; });
          }
          return Promise.resolve(fresh(hit.value));
        }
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
      store[name] = (...args) => {
        cache.clear(); store.dataVersion++;
        const r = fn.apply(store, args);
        return r && typeof r.then === 'function' ? r.finally(() => { cache.clear(); store.dataVersion++; }) : r;
      };
    }
  }
  store.refreshData = () => { cache.clear(); store.dataVersion++; };      // pull to refresh: read everything again
  store.clearMemory = () => cache.clear();
  // While a check for other people's changes runs, reads go to the network (and refresh the memory).
  store.fromNetwork = async fn => { netFirst++; try { return await fn(); } finally { netFirst--; } };                                 // forget what was read, without counting as a change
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
