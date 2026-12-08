import { defineConfig } from '@playwright/test';
import { BASE_URL } from './support/env';

// Tests of the deployed STAGING site with real Supabase data (see README.md).
// Officers are on a desktop and everyone else on a phone: the fixtures in fixtures/test.ts set the screen size per person.
export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  // Staging is one shared database: the tests run one at a time so they never step on each other.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: BASE_URL,
    browserName: 'chromium',
    screenshot: 'on',                 // a picture of how every test ended, passed or failed
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    // Signs each test account in once and keeps the session, so tests start signed in.
    { name: 'sign in', testDir: './fixtures', testMatch: /auth\.setup\.ts/ },
    // Clears and fills the test association: coming rounds from a fake PlayHQ, played rounds, match reports.
    { name: 'test association', testDir: './fixtures', testMatch: /test-association\.setup\.ts/, dependencies: ['sign in'] },
    // The real association (Parramatta): needs only the sign-in.
    { name: 'smoke', testMatch: /smoke\/.*\.spec\.ts/, dependencies: ['sign in'] },
    // Everything that runs in the test association.
    { name: 'test association tests', testIgnore: /smoke\//, dependencies: ['test association'] },
  ],
});
