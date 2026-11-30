import test from 'node:test';
import assert from 'node:assert/strict';
import { appEnv } from '../scripts/app-env.mjs';

test('the branch decides the environment', () => {
  assert.equal(appEnv({ CF_PAGES_BRANCH: 'main' }), 'production');
  assert.equal(appEnv({ CF_PAGES_BRANCH: 'staging' }), 'staging');
  assert.equal(appEnv({ CF_PAGES_BRANCH: 'dev' }), 'dev');
  assert.equal(appEnv({ CF_PAGES_BRANCH: 'supabase-migration' }), 'dev');
});
test('APP_ENV wins, and outside Cloudflare nothing is labelled', () => {
  assert.equal(appEnv({ CF_PAGES_BRANCH: 'staging', APP_ENV: 'production' }), 'production');
  assert.equal(appEnv({}), '');
});
