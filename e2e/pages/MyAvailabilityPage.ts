import type { Page } from '@playwright/test';
import { AppShell } from './AppShell';

/** An umpire's own availability: one card per association, a section per group to answer. */
export class MyAvailabilityPage extends AppShell {
  readonly cards = this.page.locator('.avail-card, .pending-card');
  readonly groups = this.page.locator('.comp-section');
  readonly waiting = this.page.locator('.pending-card');

  constructor(page: Page) { super(page); }

  async open(): Promise<void> {
    await this.goTo('my');
    await this.cards.first().waitFor({ timeout: 60_000 });
  }

  /** Groups to answer, or one of the messages shown when there are none. */
  async showsGroupsOrSaysNoneOpen(): Promise<boolean> {
    const text = await this.bodyText();
    return (await this.groups.count()) > 0 || (await this.waiting.count()) > 0
      || text.includes('No availabilities are open') || text.includes('No dates to answer');
  }
}
