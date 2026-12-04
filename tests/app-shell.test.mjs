import test from 'node:test';
import assert from 'node:assert/strict';

test('back from joining an association goes to My Availability, where joining starts', async () => {
  globalThis.document ??= { documentElement: { classList: { contains: () => false } }, createElement: () => ({}) };
  globalThis.window ??= { matchMedia: () => ({ matches: false }) };
  const { parentOf } = await import('../js/app-shell.js');
  assert.equal(parentOf('/join/bcdca', false), '/my');
  assert.equal(parentOf('/associations', false), '/my');
  assert.equal(parentOf('/round/x/availability', true), '/allocate');
});
