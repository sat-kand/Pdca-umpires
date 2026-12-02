import test from 'node:test';
import assert from 'node:assert/strict';
import { withReadCache } from '../js/store-supabase.js';

const make = () => {
  const calls = [];
  const rows = [{ id: 1, name: 'A' }];
  const store = {
    mode: 'supabase',
    async listUmpires() { calls.push('listUmpires'); return rows.map(r => ({ ...r })); },
    async getSeason() { calls.push('getSeason'); return { id: 's1' }; },
    async listGames(rid) { calls.push('listGames'); return [rid]; },
    async saveUmpire(u) { calls.push('saveUmpire'); rows[0] = { ...u }; },
  };
  return { store: withReadCache(store, () => 'me@x'), calls };
};

test('a repeated read is answered from memory, and at the same moment shares one request', async () => {
  const { store, calls } = make();
  await Promise.all([store.listUmpires(), store.listUmpires()]);
  await store.listUmpires();
  assert.equal(calls.filter(c => c === 'listUmpires').length, 1);
});

test('a write empties it, so the change shows straight away', async () => {
  const { store, calls } = make();
  await store.listUmpires();
  await store.saveUmpire({ id: 1, name: 'B' });
  assert.equal((await store.listUmpires())[0].name, 'B');
  assert.equal(calls.filter(c => c === 'listUmpires').length, 2);
});

test('each caller gets its own copy of the rows', async () => {
  const { store } = make();
  const a = await store.listUmpires();
  a[0].name = 'changed here';
  assert.equal((await store.listUmpires())[0].name, 'A');
});

test('games are kept too, so a board opens from memory', async () => {
  const { store, calls } = make();
  await store.listGames('r1'); await store.listGames('r1');
  assert.equal(calls.filter(c => c === 'listGames').length, 1);
});

test('a copy in memory is never read again on its own (only a save, pull to refresh or reopening the app empty it)', async () => {
  let n = 0;
  const s = withReadCache({ async getSeason() { n++; return { n }; } });
  await s.getSeason(); await s.getSeason();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(n, 1);
});

test("one member, or one umpire's availability, comes from the whole list already in memory", async () => {
  const asked = [];
  const s = withReadCache({
    async listUmpires() { asked.push('all'); return [{ pid: 7, email: 'a@x', name: 'Ava' }]; },
    async getUmpireByPid() { asked.push('one'); return null; },
    async listAvailability() { asked.push('allA'); return [{ email: 'a@x', days: { d: 'yes' } }]; },
    async getAvailability() { asked.push('oneA'); return null; },
  });
  await s.listUmpires(); await s.listAvailability('s1');
  assert.equal((await s.getUmpireByPid('7')).name, 'Ava');
  assert.deepEqual((await s.getAvailability('s1', 'a@x')).days, { d: 'yes' });
  assert.equal(await s.getAvailability('s1', 'b@x'), null, 'not in the list: no availability');
  assert.deepEqual(asked, ['all', 'allA']);
});

test('a failed read is not remembered', async () => {
  let n = 0;
  const s = withReadCache({ async getSeason() { n++; if (n === 1) throw new Error('offline'); return { id: 's' }; } });
  await assert.rejects(s.getSeason());
  assert.deepEqual(await s.getSeason(), { id: 's' });
});

test('a helper that answers straight away (memberView) still does, so other associations load', () => {
  const view = { getOrg: async () => ({ id: 'b' }) };
  const s = withReadCache({ memberView: id => (id === 'b' ? view : null), async getSeason() { return {}; } });
  assert.equal(s.memberView('b'), view);
});

test('a Map answer stays a Map, and each caller gets its own copy', async () => {
  const s = withReadCache({ async getSeason() { return new Map([['r1', [{ id: 'g1', n: 1 }]]]); } });
  const a = await s.getSeason(); a.get('r1')[0].n = 99;
  const b = await s.getSeason();
  assert.ok(b instanceof Map);
  assert.equal(b.get('r1')[0].n, 1);
});

test('the data version goes up on every save, so a kept page knows it is out of date', async () => {
  const { store } = make();
  const v0 = store.dataVersion;
  await store.listUmpires();
  assert.equal(store.dataVersion, v0);
  await store.saveUmpire({ id: 1, name: 'C' });
  assert.ok(store.dataVersion > v0);
});

import { makeDiskFetch } from '../js/store-supabase.js';
const fakeCaches = saved => ({ open: async () => ({ match: async url => saved[url] || null }) });
const res = (body, type = 'application/json') => new Response(body, { headers: { 'content-type': type } });

test('opening the app: database reads come from the copy on the phone, and the network is still asked', async () => {
  const asked = [];
  const d = makeDiskFetch({ cacheStore: fakeCaches({ 'https://x.supabase.co/rest/v1/games?a=1': res('[1]') }), net: async u => { asked.push(u); return res('[2]'); } });
  d.on = true;
  assert.equal(await (await d.fetch('https://x.supabase.co/rest/v1/games?a=1')).text(), '[1]');
  assert.equal(asked.length, 1, 'the network is asked too, to update the copy');
  assert.equal(await (await d.fetch('https://x.supabase.co/rest/v1/other')).text(), '[2]', 'no copy: the network answers');
  d.on = false;
  assert.equal(await (await d.fetch('https://x.supabase.co/rest/v1/games?a=1')).text(), '[2]', 'once open, always the network');
});

test('the copy on the phone is used only for reads of the same shape', async () => {
  const d = makeDiskFetch({ cacheStore: fakeCaches({ 'https://x.supabase.co/rest/v1/orgs?id=eq.1': res('[{"id":1}]') }), net: async () => res('{"id":1}', 'application/vnd.pgrst.object+json') });
  d.on = true;
  const one = await d.fetch('https://x.supabase.co/rest/v1/orgs?id=eq.1', { headers: { Accept: 'application/vnd.pgrst.object+json' } });
  assert.equal(await one.text(), '{"id":1}', 'a list saved for a one-row read: asks the network');
  const w = await d.fetch('https://x.supabase.co/rest/v1/orgs?id=eq.1', { method: 'POST' });
  assert.equal(await w.text(), '{"id":1}', 'writes always go to the network');
});

test('a check for other people\'s changes reads the database, and keeps what it found', async () => {
  let n = 0;
  const s = withReadCache({ async getSeason() { n++; return { n }; } });
  await s.getSeason();
  assert.deepEqual(await s.fromNetwork(() => s.getSeason()), { n: 2 });
  assert.deepEqual(await s.getSeason(), { n: 2 }, 'and the memory now has it');
  assert.equal(n, 2);
});

const guarded = () => {
  const db = { avail: { email: 'u@x', seasonId: 's', days: { 'senior:2026-12-06': 'yes', 'senior:2026-12-13': 'yes' } } };
  const writes = [];
  const s = withReadCache({
    async getAvailability() { return structuredClone(db.avail); },
    async listAvailability() { return [structuredClone(db.avail)]; },
    async saveAvailability(a) { writes.push(structuredClone(a)); db.avail = structuredClone(a); },
  });
  return { s, db, writes };
};

test('saving availability: their change to another round is kept with mine, without asking', async () => {
  const { s, db, writes } = guarded();
  const shown = (await s.listAvailability('s'))[0];
  db.avail.days['senior:2026-12-13'] = 'no';                         // the umpire changed Round 2 meanwhile
  let asked = 0; s.onConflict = async () => { asked++; return true; };
  const r = await s.saveAvailability({ ...shown, days: { ...shown.days, 'senior:2026-12-06': 'no' } });
  assert.equal(asked, 0);
  assert.deepEqual(writes[0].days, { 'senior:2026-12-06': 'no', 'senior:2026-12-13': 'no' });
  assert.equal(r.theirs, true, 'the screen is told there was another change to show');
});

test('saving availability: the same day changed by both asks first; Reload saves nothing', async () => {
  const { s, db, writes } = guarded();
  db.avail.days = { 'senior:2026-12-13': 'yes' };                      // Round 1 not answered yet
  const shown = (await s.listAvailability('s'))[0];
  db.avail.days['senior:2026-12-06'] = 'no';
  let lines = null; s.onConflict = async x => { lines = x.lines; return false; };
  await assert.rejects(s.saveAvailability({ ...shown, days: { ...shown.days, 'senior:2026-12-06': 'yes', 'senior:2026-12-13': 'no' } }), e => e.quiet && e.reload);
  assert.equal(writes.length, 0);
  assert.match(lines[0], /they now say Not Available; you chose Available/);
});

test('saving availability: Save Anyway keeps mine on the clash, and theirs elsewhere', async () => {
  const { s, db, writes } = guarded();
  db.avail.days = { 'senior:2026-12-13': 'yes' };                      // Round 1 not answered yet
  const shown = (await s.listAvailability('s'))[0];
  db.avail.days['senior:2026-12-06'] = 'no';
  s.onConflict = async () => true;
  await s.saveAvailability({ ...shown, days: { ...shown.days, 'senior:2026-12-06': 'yes', 'senior:2026-12-13': 'no' } });
  assert.deepEqual(writes[0].days, { 'senior:2026-12-06': 'yes', 'senior:2026-12-13': 'no' });
});

test('allocating: someone made unavailable or put on another game meanwhile is flagged', async () => {
  const db = {
    games: [{ id: 'g1', grade: 'A1', home: { name: 'Hawks' }, away: { name: 'Owls' }, alloc: { '2026-12-06': [null] } },
            { id: 'g2', grade: 'A2', home: { name: 'Kites' }, away: { name: 'Doves' }, alloc: { '2026-12-06': [null] } }],
    avail: { email: 'ava@x', days: { 'senior:2026-12-06': 'yes' } },
  };
  const s = withReadCache({
    async listGames() { return structuredClone(db.games); },
    async listUmpires() { return [{ pid: 7, email: 'ava@x', name: 'Ava Stone' }]; },
    async listAvailability() { return [structuredClone(db.avail)]; },
    async getAvailability() { return structuredClone(db.avail); },
    async saveGame(rid, g) { db.saved = g; },
  });
  const [g1] = await s.listGames('r'); await s.listUmpires(); await s.listAvailability('s');
  db.games[1].alloc['2026-12-06'] = [{ p: 7, n: 'Ava Stone' }];
  db.avail.days['senior:2026-12-06'] = 'no';
  let lines = []; s.onConflict = async x => { lines = x.lines; return true; };
  await s.saveGame('r', { ...g1, alloc: { '2026-12-06': [{ p: 7, n: 'Ava Stone' }] } });
  assert.equal(lines.length, 2, lines.join(' | '));
  assert.match(lines.join(' '), /Ava Stone has just been put on A2: Kites v Doves/);
  assert.match(lines.join(' '), /not available on that day/);
});

test('after Clear All (many games saved at once), assigning one game is not called a clash with an emptier', async () => {
  const db = { games: [{ id: 'g1', grade: 'A1', alloc: { '2026-12-05': [{ p: 7, n: 'Ava Stone' }] } }] };
  const s = withReadCache({
    async listGames() { return structuredClone(db.games); },
    async saveGames(rid, gs) { db.games = structuredClone(gs); },
    async saveGame(rid, g) { db.games = [structuredClone(g)]; },
  });
  const [g1] = await s.listGames('r');
  await s.saveGames('r', [{ ...g1, alloc: { '2026-12-05': [null] } }]);          // Clear All
  let asked = 0; s.onConflict = async () => { asked++; return true; };
  await s.saveGame('r', { ...g1, alloc: { '2026-12-05': [{ p: 8, n: 'Bo Lee' }] } });  // then assigning someone
  assert.equal(asked, 0, 'no false "someone else emptied it" question');
});

test('a draft kept on the device is checked against what others saved since it was first read, and only where both changed', async () => {
  const slot = '2026-12-05';
  const db = { games: [{ id: 'g1', grade: 'A1', alloc: { [slot]: [{ p: 7, n: 'Ava Stone' }, null] } }] };
  const s = withReadCache({
    async listGames() { return structuredClone(db.games); },
    async saveGame(rid, g) { db.games = [structuredClone(g)]; },
  });
  const base = structuredClone(db.games[0]);
  // Someone else empties slot 1 and fills slot 2 while this device's draft is kept.
  db.games[0].alloc[slot] = [null, { p: 9, n: 'Cy Moon' }];
  await s.listGames('r');
  s.setGameBase('r', base);
  let lines = []; s.onConflict = async x => { lines = x.lines; return true; };
  // Draft: slot 1 gets someone new (both changed it) and slot 2 is not touched.
  await s.saveGame('r', { ...db.games[0], alloc: { [slot]: [{ p: 8, n: 'Bo Lee' }, { p: 9, n: 'Cy Moon' }] } });
  assert.equal(lines.length, 1, lines.join(' | '));
  assert.match(lines[0], /umpire 1/);
  // A draft that touches only a field nobody else changed asks nothing.
  const base2 = structuredClone(db.games[0]); db.games[0].grade = 'A1 Reserve';
  await s.listGames('r'); s.setGameBase('r', base2);
  let asked = 0; s.onConflict = async () => { asked++; return true; };
  await s.saveGame('r', { ...base2, alloc: { [slot]: [{ p: 8, n: 'Bo Lee' }, { p: 10, n: 'Di Ray' }] } });
  assert.equal(asked, 0);
});
