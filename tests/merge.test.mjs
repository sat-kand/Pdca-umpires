import test from 'node:test';
import assert from 'node:assert/strict';
import { merge3 } from '../js/merge.js';

test('my Round 1 change and their Round 2 change are both kept: no conflict', () => {
  const base = { email: 'a@x', days: { 'senior:2026-12-06': 'yes', 'senior:2026-12-13': 'yes' }, updatedAt: 't0' };
  const mine = { ...base, days: { ...base.days, 'senior:2026-12-06': 'no' }, updatedAt: 't2' };
  const latest = { ...base, days: { ...base.days, 'senior:2026-12-13': 'no' }, updatedAt: 't1' };
  const r = merge3(base, mine, latest);
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(r.merged.days, { 'senior:2026-12-06': 'no', 'senior:2026-12-13': 'no' });
  assert.equal(r.merged.updatedAt, 't2');
});

test('both changed the same day to different answers: a conflict', () => {
  const base = { days: { d1: 'yes' } };
  const r = merge3(base, { days: { d1: 'no' } }, { days: { d1: 'maybe' } });
  assert.deepEqual(r.conflicts, [{ path: '/days/d1', mine: 'no', theirs: 'maybe' }]);
});

test('both made the same change: no conflict', () => {
  const r = merge3({ days: { d1: 'yes' } }, { days: { d1: 'no' } }, { days: { d1: 'no' } });
  assert.deepEqual(r.conflicts, []);
});

test('an allocation slot: one officer fills slot 1, another slot 2 of the same game, both stay', () => {
  const base = { id: 'g', alloc: { '2026-12-06': [null, null] } };
  const mine = { id: 'g', alloc: { '2026-12-06': [{ p: 'ava' }, null] } };
  const latest = { id: 'g', alloc: { '2026-12-06': [null, { p: 'ben' }] } };
  const r = merge3(base, mine, latest);
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(r.merged.alloc['2026-12-06'], [{ p: 'ava' }, { p: 'ben' }]);
});

test('the same slot filled by both with different people: a conflict', () => {
  const base = { alloc: { d: [null] } };
  const r = merge3(base, { alloc: { d: [{ p: 'ava' }] } }, { alloc: { d: [{ p: 'ben' }] } });
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].path, '/alloc/d/0/p');
});

test('a field I cleared stays cleared, and member fields merge one by one', () => {
  const base = { firstName: 'Ava', phone: '0400', notes: 'x' };
  const r = merge3(base, { firstName: 'Ava', phone: '0400' }, { firstName: 'Ava', phone: '0411', notes: 'x' });
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(r.merged, { firstName: 'Ava', phone: '0411' });
});
