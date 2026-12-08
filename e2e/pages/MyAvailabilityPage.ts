import { expect, type Locator } from '@playwright/test';
import { AppShell } from './AppShell';
import { dateIn } from '../support/dates';

export type Answer = 'yes' | 'no';

/** An umpire's own availability: a card per association, a section per group of dates to answer. */
export class MyAvailabilityPage extends AppShell {
  readonly cards = this.page.locator('.avail-card, .pending-card');
  readonly groups = this.page.locator('.comp-section');
  readonly waiting = this.page.locator('.waiting-org, .pending-card');
  readonly toast = this.page.locator('.toast').last();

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

  /** The association's own card (not the "waiting for approval" one). */
  orgCard(name: string): Locator {
    return this.page.locator(`.avail-card:not(.waiting-org):has(h2:has-text("${name}"))`);
  }

  /** The first group in the card with at least `min` dates to answer, opened. */
  async openGroupWithDates(card: Locator, min = 2): Promise<AvailabilityGroup> {
    const sections = card.locator('.comp-section[data-comp]');
    for (let i = 0; i < await sections.count(); i++) {
      const s = sections.nth(i);
      await s.locator('.comp-head').click();
      await this.page.waitForTimeout(300);
      if (await s.locator('.drow').count() >= min) return new AvailabilityGroup(s);
      await s.locator('.comp-head').click();
    }
    throw new Error(`No group with ${min} dates to answer`);
  }
}

/** One group's dates on My availability. */
export class AvailabilityGroup {
  readonly rows: Locator;
  readonly saveButton: Locator;
  readonly summary: Locator;
  constructor(readonly section: Locator) {
    this.rows = section.locator('.drow');
    this.saveButton = section.locator('.savebar-btns .btn.primary');
    this.summary = section.locator('.group-summary');
  }

  async title(): Promise<string> { return (await this.section.locator('h2.comp-title').innerText()).trim(); }
  async key(): Promise<string> { return (await this.section.getAttribute('data-comp')) || ''; }

  async dates(): Promise<string[]> {
    const out: string[] = [];
    for (let i = 0; i < await this.rows.count(); i++) out.push(dateIn(await this.rows.nth(i).locator('.dlabel').innerText()) || '');
    return out;
  }

  /** Tap Available or Not Available on each date (left alone where it is already chosen). */
  async answer(answers: Record<string, Answer>, dates: string[]): Promise<void> {
    for (const [i, d] of dates.entries()) {
      const btn = this.rows.nth(i).locator(`button.opt.${answers[d]}`);
      if (!((await btn.getAttribute('class')) || '').split(' ').includes('on')) await btn.click();
    }
  }

  async canSave(): Promise<boolean> { return this.saveButton.isEnabled(); }

  async save(): Promise<string> {
    await this.saveButton.click();
    const toast = this.section.page().locator('.toast').last();
    await expect(toast).toBeVisible();
    return toast.innerText();
  }
}
