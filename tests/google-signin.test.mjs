import test from 'node:test';
import assert from 'node:assert/strict';
import { wantsInPageGoogle, mountGoogleButton, sha256Hex } from '../js/google-signin.js';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const standalone = on => () => ({ matches: on });
const cfg = { googleClientId: 'abc.apps.googleusercontent.com' };

test('the in-page Google button is wanted only in the installed Android app, with a client ID', () => {
  assert.equal(wantsInPageGoogle(cfg, { userAgent: ANDROID }, standalone(true)), true);
  assert.equal(wantsInPageGoogle(cfg, { userAgent: ANDROID }, standalone(false)), false, 'the website in Chrome');
  assert.equal(wantsInPageGoogle(cfg, { userAgent: IPHONE }, standalone(true)), false, 'iPhone keeps the usual button');
  assert.equal(wantsInPageGoogle({}, { userAgent: ANDROID }, standalone(true)), false, 'no client ID in this build');
  assert.equal(wantsInPageGoogle(undefined, { userAgent: ANDROID }, standalone(true)), false);
});

const slot = () => ({ isConnected: true, clientWidth: 320 });
const fakeGsi = () => { const g = { calls: [] }; g.initialize = o => { g.init = o; }; g.renderButton = (el, o) => { g.rendered = [el, o]; }; return g; };

test('Google gets the hashed nonce, Supabase the original, and the ID token goes to Supabase', async () => {
  const gsi = fakeGsi(); const sent = [];
  const el = slot();
  const ok = await mountGoogleButton({ slot: el, clientId: 'cid', load: async () => gsi, signIn: async a => { sent.push(a); return { error: null }; } });
  assert.equal(ok, true);
  assert.equal(gsi.init.client_id, 'cid');
  assert.equal(gsi.init.use_fedcm_for_button, true);
  assert.equal(gsi.rendered[0], el);
  assert.equal(gsi.rendered[1].text, 'continue_with');
  assert.equal(gsi.rendered[1].width, 320);
  await gsi.init.callback({ credential: 'ID.TOKEN' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].provider, 'google'); assert.equal(sent[0].token, 'ID.TOKEN');
  assert.match(sent[0].nonce, /^[0-9a-f]{32}$/);
  assert.equal(await sha256Hex(sent[0].nonce), gsi.init.nonce, 'Google was given the hash of what Supabase is given');
});

test('a failed sign-in is reported, and does not throw out of Google\'s callback', async () => {
  const gsi = fakeGsi(); const errs = [];
  await mountGoogleButton({ slot: slot(), clientId: 'c', load: async () => gsi, onError: e => errs.push(e.message), signIn: async () => ({ error: new Error('Nonce mismatch') }) });
  await gsi.init.callback({ credential: 'x' });
  assert.deepEqual(errs, ['Nonce mismatch']);
  const gsi2 = fakeGsi(); const errs2 = [];
  await mountGoogleButton({ slot: slot(), clientId: 'c', load: async () => gsi2, onError: e => errs2.push(e.message), signIn: async () => { throw new Error('offline'); } });
  await gsi2.init.callback({ credential: 'x' });
  assert.deepEqual(errs2, ['offline']);
});

test('when Google\'s script cannot load or draw, the usual button stays (false)', async () => {
  assert.equal(await mountGoogleButton({ slot: slot(), clientId: 'c', load: async () => { throw new Error('blocked'); }, signIn: async () => ({}) }), false);
  const broken = { initialize() {}, renderButton() { throw new Error('boom'); } };
  assert.equal(await mountGoogleButton({ slot: slot(), clientId: 'c', load: async () => broken, signIn: async () => ({}) }), false);
});
