import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseStore } from '../js/store-supabase.js';

const KEY = 'sb-abcdefgh-auth-token';
// Object.keys(localStorage) in the browser lists the stored keys; give the stand-in the same behaviour.
const asBrowserStorage = m => { const o = {}; const proxy = new Proxy(o, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (_, k) => m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined,
  get: (_, k) => k === 'removeItem' ? k2 => m.delete(k2) : k === 'getItem' ? k2 => m.get(k2) ?? null : k === 'setItem' ? (k2, v) => m.set(k2, String(v)) : m.get(k) }); globalThis.localStorage = proxy; return m; };
const fake = signOut => () => ({ auth: { signOut, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, from() { return {}; } });

test('sign-out removes the stored session even when the library cannot reach the server', async () => {
  const m = asBrowserStorage(new Map([[KEY, '{"access_token":"old"}'], [KEY + '-code-verifier', 'v'], ['pdca-org', 'x'], ['sb-other-thing', 'keep']]));
  const calls = [];
  const store = await createSupabaseStore({ url: 'https://abcdefgh.supabase.co', anonKey: 'k' }, { createClient: fake(async o => { calls.push(o); return { error: new Error('AuthRetryableFetchError') }; }) });
  await store.signOut();
  assert.equal(calls.length, 2, 'it tried the server, then this browser only');
  assert.equal(m.has(KEY), false, 'the session is gone');
  assert.equal(m.has(KEY + '-code-verifier'), false);
  assert.equal(m.get('pdca-org'), 'x', 'nothing else is touched');
  assert.equal(m.get('sb-other-thing'), 'keep');
});

test('sign-out does not wait for ever on a server that never answers', async () => {
  const m = asBrowserStorage(new Map([[KEY, '{}']]));
  const store = await createSupabaseStore({ url: 'https://abcdefgh.supabase.co', anonKey: 'k' }, { createClient: fake(() => new Promise(() => {})) });
  const t = Date.now(); await store.signOut();
  assert.ok(Date.now() - t < 9000);
  assert.equal(m.has(KEY), false);
});

test('a normal sign-out still just works', async () => {
  const m = asBrowserStorage(new Map([[KEY, '{}']]));
  const store = await createSupabaseStore({ url: 'https://abcdefgh.supabase.co', anonKey: 'k' }, { createClient: fake(async () => { m.delete(KEY); return { error: null }; }) });
  await store.signOut(); assert.equal(m.has(KEY), false);
});
