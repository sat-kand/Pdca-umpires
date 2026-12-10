import { expect, type Page } from '@playwright/test';
import { go } from '../support/app';

/** What every signed-in page has: the header, the menu, and moving between pages. Page objects for each screen extend it. */
export class AppShell {
  readonly envChip;
  constructor(readonly page: Page) {
    this.envChip = page.locator('header .env-chip');
  }

  /** Open the site signed in and wait until the person's first page has drawn. */
  async start(): Promise<void> {
    await this.page.goto('/');
    await expect(this.page.locator('.who-name')).toBeVisible();
    await this.page.waitForFunction(() => !!document.querySelector('main')?.dataset.path && !document.querySelector('main.busy'), null, { timeout: 60_000 });
  }

  /** Move to another page of the app the way a tap on a link does (no reload). */
  async goTo(path: string): Promise<void> {
    await go(this.page, path);
  }

  path(): string {
    return new URL(this.page.url()).pathname;
  }

  async bodyText(): Promise<string> {
    return this.page.locator('body').innerText();
  }

  /** The text of the page's main part, one trimmed line per line. */
  async mainText(): Promise<string> {
    return (await this.page.locator('main').innerText()).split('\n').map(l => l.trim()).filter(Boolean).join('\n');
  }

  /** The association's name, as the menu shows it at the top of its pages. */
  async menuText(): Promise<string> {
    await this.page.locator('#top .hamburger').click();
    const drawer = this.page.locator('dialog.nav-drawer.shown');
    await drawer.waitFor();
    const text = await this.page.locator('dialog.nav-drawer .drawer-body').innerText();
    await this.page.keyboard.press('Escape');
    await this.page.locator('dialog.nav-drawer').waitFor({ state: 'hidden' });
    return text;
  }

  /** True when nothing on the page is wider than the screen (no sideways scrolling on a phone). */
  async fitsScreenWidth(): Promise<boolean> {
    return this.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  }
}
