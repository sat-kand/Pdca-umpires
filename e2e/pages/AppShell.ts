import { expect, type Page } from '@playwright/test';
import { go } from '../support/app';

/** What every signed-in page has: the header, the menu, and moving between pages. */
export class AppShell {
  constructor(readonly page: Page) {}

  /** Open the site signed in and wait until the person's first page has drawn. */
  async start(): Promise<void> {
    await this.page.goto('/');
    await expect(this.page.locator('.who-name')).toBeVisible();
    await this.page.waitForFunction(() => !!document.querySelector('main')?.dataset.path && !document.querySelector('main.busy'), null, { timeout: 60_000 });
  }

  async goTo(path: string): Promise<void> {
    await go(this.page, path);
  }

  path(): string {
    return new URL(this.page.url()).pathname;
  }

  async bodyText(): Promise<string> {
    return this.page.locator('body').innerText();
  }

  /** True when nothing on the page is wider than the screen (no sideways scrolling on a phone). */
  async fitsScreenWidth(): Promise<boolean> {
    return this.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  }
}
