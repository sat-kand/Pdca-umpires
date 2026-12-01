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

test('an old copy is answered at once, and read again behind the scenes for next time', async () => {
  let n = 0;
  const s = withReadCache({ async getSeason() { n++; return { n }; } }, () => '', -1);
  assert.deepEqual(await s.getSeason(), { n: 1 });
  assert.deepEqual(await s.getSeason(), { n: 1 }, 'the copy in memory, straight away');
  for (let t = 0; t < 100 && n < 2; t++) await new Promise(r => setTimeout(r, 2));
  assert.equal(n, 2, 'and the network was asked again');
  await new Promise(r => setTimeout(r, 2));
  const next = await s.getSeason();
  assert.ok(next.n >= 2, 'the next read has the new copy');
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
