// Demo back-end: everything lives in this browser's localStorage.
// Same interface as store-supabase.js, so the app code is identical.
// "Sign in" simply asks for an email (no link is sent).
//
// Data is kept per association (org), exactly like the live back-end:
//   db.orgs[orgId] = { org, admins, umpires, rounds, games, availability, settings, season }
//   db.users[email] = [orgId, ...]      which associations a person has opened

import { DEMO_ORG } from './config.js';
import { newPid } from './logic.js';

const KEY = 'pdca-umpires-demo-v2';
const clone = x => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const blank = org => ({ org, admins: [], umpires: {}, rounds: {}, games: {}, availability: {}, settings: {}, season: null, withdrawals: {}, mail: {}, fixtures: {}, reports: {} });

export function createDemoStore() {
  let db = null;
  let cur = null;                       // id of the association in use
  const listeners = [];

  const load = () => {
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
    if (!db) {
      db = { orgs: {}, users: {}, session: null };
      db.orgs[DEMO_ORG.id] = { ...blank({ ...DEMO_ORG, createdBy: 'admin@demo.test' }), admins: ['admin@demo.test'] };
      db.users['admin@demo.test'] = [DEMO_ORG.id];
    }
  };
  // Another tab (say the officer in one and an umpire in another) may have saved since: always work
  // from what is stored, so one tab never overwrites the other's changes with an old copy.
  let lastRaw = null;
  let version = 0;                                   // goes up whenever the data changes (here or in another tab)
  const fresh = () => { const raw = localStorage.getItem(KEY); if (raw !== lastRaw) { load(); lastRaw = raw; version++; } };
  const save = () => { lastRaw = JSON.stringify(db); localStorage.setItem(KEY, lastRaw); version++; };
  const emit = () => listeners.forEach(cb => cb(db.session ? { email: db.session } : null));
  const o = () => { fresh(); if (!cur || !db.orgs[cur]) throw new Error('No association selected'); return db.orgs[cur]; };
  const index = (email, id) => { const l = (db.users[email] ||= []); if (!l.includes(id)) l.push(id); };

  load();
  return {
    mode: 'demo',
    get dataVersion() { fresh(); return version; },
    async init() { load(); },

    onAuth(cb) { listeners.push(cb); setTimeout(() => cb(db.session ? { email: db.session } : null), 0); return () => {}; },
    async sendLink(email) { db.session = email.trim().toLowerCase(); save(); emit(); return { sent: false, signedIn: true }; },
    async completeLink() { return false; },
    // The code screen, for the tests only (localStorage 'demo-codes' on): the code is always 123456.
    get demoCodes() { try { return !!localStorage.getItem('demo-codes'); } catch { return false; } },
    async sendCode(email) { if (/^slow@/.test(email)) throw new Error('For security purposes, you can only request this after 42 seconds.'); },
    async verifyCode(email, token) { if (token !== '123456') throw new Error('Token has expired or is invalid'); db.session = email.trim().toLowerCase(); save(); emit(); },
    async signOut() { db.session = null; save(); emit(); },

    // ----- associations -----
    get org() { return cur && db.orgs[cur] ? clone(db.orgs[cur].org) : null; },
    useOrg(id) { cur = id && db.orgs[id] ? id : null; return this.org; },
    async getOrg(id) { return db.orgs[id] ? clone(db.orgs[id].org) : null; },
    // Like the live back-end: the associations they are an officer of or have a membership in (waiting or not).
    async listMyOrgs(email) { fresh(); return Object.values(db.orgs).filter(x => x.admins.includes(email) || x.umpires[email]).map(x => clone(x.org)); },
    async rememberOrg(email, id) { index(email, id); save(); },

    // ----- joining: the associations in this browser, and a person's place in each -----
    async listJoinableOrgs() { fresh(); return Object.values(db.orgs).map(x => clone(x.org)).filter(x => x.plan !== 'suspended').sort((a, b) => (a.name || '').localeCompare(b.name || '')); },
    // Details already on their profile: whatever any association here holds for this email.
    async getProfile(email) {
      fresh();
      const out = {};
      for (const x of Object.values(db.orgs)) {
        const u = x.umpires[email];
        if (u) for (const k of ['firstName', 'lastName', 'name', 'dob', 'address', 'phone', 'accreditation', 'accreditationProvider']) if (u[k] && !out[k]) out[k] = u[k];
      }
      const own = (db.profiles || {})[email];                        // details saved by someone not in any association yet
      if (own) for (const k of Object.keys(own)) if (own[k] && !out[k]) out[k] = own[k];
      return Object.keys(out).length ? { email, ...out } : null;
    },
    async listStandings(email) {
      fresh();
      const out = [];
      for (const [id, x] of Object.entries(db.orgs)) {
        const u = x.umpires[email], officer = x.admins.includes(email);
        if (u || officer) out.push({ orgId: id, u: u ? clone(u) : null, officer });
      }
      return out;
    },
    // A person's own details, kept whether or not they are in an association.
    async saveProfile(details) {
      fresh();
      const keep = ['firstName', 'lastName', 'name', 'dob', 'address', 'phone', 'accreditation', 'accreditationProvider'];
      (db.profiles ||= {})[details.email] = Object.fromEntries(keep.filter(k => k in details).map(k => [k, details[k]]));
      for (const x of Object.values(db.orgs)) {                       // and on every association's copy
        const u = x.umpires[details.email];
        if (u) Object.assign(u, clone(db.profiles[details.email]));
      }
      save();
    },
    async joinOrg(orgId, details) {
      fresh();
      const x = db.orgs[orgId];
      if (!x) throw new Error('No such association');
      const email = details.email;
      const had = x.umpires[email];
      // The person's own details go on every association's copy that already has them; the new membership waits for approval.
      const person = Object.fromEntries(['firstName', 'lastName', 'name', 'dob', 'address', 'phone', 'accreditation', 'accreditationProvider'].filter(k => k in details).map(k => [k, details[k]]));
      const answers = details.answers && Object.keys(details.answers).length ? { answers: clone(details.answers) } : {};
      x.umpires[email] = had ? { ...had, ...clone(person), ...answers } : { ...clone(person), ...answers, email, pid: newPid(), active: false, createdAt: new Date().toISOString() };
      for (const y of Object.values(db.orgs)) if (y.umpires[email]) y.umpires[email] = { ...y.umpires[email], ...clone(person) };
      index(email, orgId); save();
      return x.umpires[email].pid;
    },
    async cancelJoin(orgId, email) {
      fresh();
      const x = db.orgs[orgId];
      const u = x && x.umpires[email];
      if (!u || u.active || u.approved || u.rejected) return;            // only a request still waiting can be taken back
      delete x.umpires[email];
      if (!x.admins.includes(email)) db.users[email] = (db.users[email] || []).filter(id => id !== orgId);
      save();
    },
    async listJoinRequests() { return Object.values(clone(o().umpires)).filter(u => !u.active); },
    async createOrg(org, email) {
      if (db.orgs[org.id]) throw new Error('That association already exists');
      db.orgs[org.id] = { ...blank({ ...clone(org), createdBy: email }), admins: [email] };
      index(email, org.id); save();
      return clone(db.orgs[org.id].org);
    },
    async saveOrg(patch) { Object.assign(o().org, clone(patch)); save(); },
    async listAdmins() { return [...o().admins]; },
    async listOfficers() { return o().admins.map(email => ({ email, perms: (o().perms || {})[email] || null })); },
    async getMyPerms(email) { return (o().perms || {})[email] || null; },
    async setAdminPerms(email, perms) {
      const all = o().perms || (o().perms = {});
      if (!perms && all[email] === undefined) return;
      if (perms) all[email] = perms; else delete all[email];
      if (!o().admins.some(e => !all[e])) { delete all[email]; throw new Error('An association needs at least one Full Admin'); }
      save();
    },
    async addAdmin(email, perms = null) { if (!o().admins.includes(email)) o().admins.push(email); if (perms) (o().perms || (o().perms = {}))[email] = perms; index(email, cur); save(); },
    async removeAdmin(email) { o().admins = o().admins.filter(e => e !== email); if (o().perms) delete o().perms[email]; save(); },
    async isAdmin(email) { return !!cur && o().admins.includes(email); },

    // A member's own view of one of their associations (any of them, not just the one open now):
    // their record there, its season, and its published rounds and games.
    memberView(id) {
      const x = () => { fresh(); if (!db.orgs[id]) throw new Error('No such association'); return db.orgs[id]; };
      return {
        org: clone(db.orgs[id] && db.orgs[id].org),
        async getUmpire(email) { return clone(x().umpires[email]) || null; },
        async saveUmpire(u) { x().umpires[u.email] = { ...(x().umpires[u.email] || {}), ...clone(u) }; save(); },
        async getSeason() { return clone(x().season) || null; },
        async getOrg() { return clone(x().org) || null; },
        async listRounds() { return Object.values(clone(x().rounds)).filter(r => r.published); },
        async listGames(rid) { return Object.values(clone(x().games[rid] || {})); },
        async gamesByRound() { return new Map(Object.entries(clone(x().games)).map(([rid, gs]) => [rid, Object.values(gs)])); },
        async gamesOfPerson() { return this.gamesByRound(); },
        async getAvailability(seasonId, email) { return clone(x().availability[`${seasonId}__${email}`]) || null; },
        async saveAvailability(a) { x().availability[`${a.seasonId}__${a.email}`] = clone(a); save(); },
        async saveWithdrawal(w) { (x().withdrawals ||= {})[w.id] = clone(w); save(); },
        async queueMail(m) { (x().mail ||= {})['m' + Date.now().toString(36)] = clone(m); save(); },
        async listMyReports(email) { return Object.values(clone(x().reports || {})).filter(r => r.email === email); },
        async listMyReopens() { return Object.values(clone(x().reopens || {})); },
        async saveReport(r) { const k = `${r.gameId}__${r.pid}`, had = (x().reports ||= {})[k]; x().reports[k] = { ...clone(r), submittedAt: (had && had.submittedAt) || r.submittedAt || new Date().toISOString(), updatedAt: new Date().toISOString() }; save(); },
      };
    },
    async getUmpire(email) { return clone(o().umpires[email]) || null; },
    async saveUmpire(u) { o().umpires[u.email] = { ...(o().umpires[u.email] || {}), ...clone(u) }; index(u.email, cur); save(); },
    async deleteUmpire(email) { delete o().umpires[email]; save(); },
    async listUmpires() { return Object.values(clone(o().umpires)); },

    async listRounds() { return Object.values(clone(o().rounds)).sort((a, b) => (b.start || '').localeCompare(a.start || '')); },
    async getRound(id) { return clone(o().rounds[id]) || null; },
    async saveRound(r) { o().rounds[r.id] = { ...(o().rounds[r.id] || {}), ...clone(r) }; save(); },
    async listGames(rid) { return Object.values(clone(o().games[rid] || {})); },
    // Every round's games at once, each round's list by its id.
    async gamesByRound() { return new Map(Object.entries(clone(o().games)).map(([rid, gs]) => [rid, Object.values(gs)])); },
    async gamesOfPerson() { return this.gamesByRound(); },
    async listAppointed(from, to) {
      const pids = new Set();
      for (const r of Object.values(o().rounds)) if (r.published) for (const g of Object.values(o().games[r.id] || {})) {
        for (const [d, arr] of Object.entries((r.publishedAlloc || {})[g.id] || {})) if (d >= from && d < to) for (const a of arr) if (a && a.p) pids.add(a.p);
      }
      return [...pids];
    },
    async getUmpireByPid(pid) { return clone(Object.values(o().umpires).find(u => u.pid === pid)) || null; },
    async saveGame(rid, g) { (o().games[rid] ||= {})[g.id] = clone(g); save(); },
    async saveGames(rid, games) { for (const g of games) (o().games[rid] ||= {})[g.id] = clone(g); save(); },

    async getSeason() { return clone(o().season) || null; },
    async saveSeason(s) { o().season = clone(s); save(); },

    async getAvailability(seasonId, email) { return clone(o().availability[`${seasonId}__${email}`]) || null; },
    async saveAvailability(a) { o().availability[`${a.seasonId}__${a.email}`] = clone(a); save(); },
    async listAvailability(seasonId) { return Object.values(clone(o().availability)).filter(a => a.seasonId === seasonId); },

    // An umpire who pulls out after a round is published: the officer's app picks these up.
    async listWithdrawals() { return Object.values(clone(o().withdrawals || {})); },
    async saveWithdrawal(w) { (o().withdrawals ||= {})[w.id] = { ...(o().withdrawals[w.id] || {}), ...clone(w) }; save(); },
    async queueMail(m) { (o().mail ||= {})[`m${Date.now()}${Math.random().toString(36).slice(2, 6)}`] = clone(m); save(); },

    // A plain list of each round's games, which every member can read (the games themselves carry allocations).
    async saveFixtureList(rid, list) { (o().fixtures ||= {})[rid] = clone(list); save(); },
    // Memberships across associations: worked out from every association in this browser, plus
    // made-up ones the sample data adds for associations that are not here.
    async saveMembershipLink() {},
    async listMemberships(email) {
      fresh();
      const out = [];
      for (const [id, x] of Object.entries(db.orgs)) {
        const u = x.umpires && x.umpires[email];
        if (u) out.push({ orgId: id, orgName: x.org.name || id, membership: u.membership || '', active: !!u.active });
      }
      return [...out, ...clone((db.otherMemberships || {})[email] || [])];
    },
    async seedOtherMemberships(map) { fresh(); db.otherMemberships = clone(map); save(); },

    async listFixtureLists() { return Object.values(clone(o().fixtures || {})); },

    // Match reports: one per umpire per game, kept by game and member id.
    async listReports(from, to) { return Object.values(clone(o().reports || {})).filter(r => (!from || r.date >= from) && (!to || r.date <= to)); },
    async listMyReports(email) { return this.memberView(cur).listMyReports(email); },
    async saveReport(r) { return this.memberView(cur).saveReport(r); },
    async listReopens() { return Object.values(clone(o().reopens || {})); },
    async listMyReopens() { return this.memberView(cur).listMyReopens(); },
    async reopenReport(gameId, pid, until) { (o().reopens ||= {})[`${gameId}__${pid}`] = { gameId, pid: String(pid), until }; save(); },
    async closeReport(gameId, pid) { delete (o().reopens || {})[`${gameId}__${pid}`]; save(); },
    async deleteReport(gameId, pid) { delete (o().reports || {})[`${gameId}__${pid}`]; save(); },

    async getSettings() { return clone(o().settings); },
    async saveSettings(s) { o().settings = { ...o().settings, ...clone(s) }; save(); },

    // demo-only helpers
    demoReset() { localStorage.removeItem(KEY); cur = null; load(); emit(); },
    demoRaw() { return db; },
    demoPersist() { save(); },
  };
}
