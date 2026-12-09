import type { Locator } from '@playwright/test';
import { AppShell } from './AppShell';
import { DATE_RE } from '../support/dates';

/** My Appointments: the games the umpire is on. */
export class AppointmentsPage extends AppShell {
  async open(): Promise<void> {
    await this.goTo('appointments');
    await this.page.locator('.appts-page').waitFor({ timeout: 60_000 });
    await this.page.waitForTimeout(1000);
  }

  /** Every date the umpire is appointed on, as the page writes it. */
  async dates(): Promise<Set<string>> {
    return new Set((await this.bodyText()).match(DATE_RE) || []);
  }

  /** The page opened fresh (a full load), so it shows what the officer has published now. */
  async reload(): Promise<void> {
    await this.page.goto('/appointments');
    await this.page.locator('.appts-page').waitFor({ timeout: 60_000 });
    await this.page.waitForTimeout(1000);
  }

  /** The card of a game, by "Home v Away". */
  card(fixture: string): Locator { return this.page.locator('.appt-game', { hasText: fixture }); }

  /** A day on a card, by the date as the page writes it ("Sat, 13 Dec"). */
  day(fixture: string, date: string): Locator { return this.card(fixture).locator('.appt', { hasText: date }); }

  /** "I can't do this" on a day, confirmed. The app asks in its own sheet, or in the browser's dialog when it is not installed. */
  async pullOut(fixture: string, date: string): Promise<string> {
    this.page.once('dialog', d => void d.accept());
    await this.day(fixture, date).getByRole('button', { name: "I can't do this" }).click();
    const sheet = this.page.locator('.ask-ok');
    if (await sheet.isVisible({ timeout: 3000 }).catch(() => false)) await sheet.click();
    const toast = this.page.locator('.toast').last();
    await toast.waitFor();
    return toast.innerText();
  }
}
