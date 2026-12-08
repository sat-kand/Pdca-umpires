import { defineConfig } from '@playwright/test';
import { BASE_URL } from './support/env';

// Tests run against the deployed STAGING site with real Supabase data (see README.md).
export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  // Staging is one shared database: CI runs the tests one at a time so they never step on each other.
  fullyParallel: false,
  workers: process.env.CI ? 1 : 2,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: BASE_URL,
    screenshot: 'on',                 // a picture of how every test ended, passed or failed
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    // Signs each test account in once and keeps the session, so tests start signed in.
    { name: 'setup', testDir: './fixtures', testMatch: /auth\.setup\.ts/ },
    {
      name: 'phone',
      dependencies: ['setup'],
      testMatch: /smoke\/umpire\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 } },
    },
    {
      name: 'desktop',
      dependencies: ['setup'],
      testIgnore: /smoke\/umpire\.spec\.ts/,
      use: { browserName: 'chromium', viewport: { width: 1280, height: 900 } },
    },
  ],
});
