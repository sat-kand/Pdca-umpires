import { type Locator } from '@playwright/test';
import { AppShell } from './AppShell';

/** The match report form an umpire fills in (opened from a card on My Appointments or from Statistics). */
export class ReportFormPage extends AppShell {
  readonly boxes = this.page.locator('.rep-qbox');
  readonly send = this.page.locator('.rep-send button').first();
  readonly clearAll = this.page.locator('.rep-send button', { hasText: 'Clear all' });
  readonly missing = this.page.locator('.rep-missing');
  readonly game = this.page.locator('.rep-game');
  readonly answered = this.page.locator('.rep-opt.on');

  async waitForForm(): Promise<void> {
    await this.page.locator('.rep-questions .rep-qbox').first().waitFor({ timeout: 60_000 });
  }

  box(name: string): Locator { return this.page.locator('.rep-qbox', { hasText: name }).first(); }
  option(name: string, label: string): Locator { return this.box(name).locator('button', { hasText: label }).first(); }

  /** Fill every time field: a start and an end for each day. */
  async fillTimes(): Promise<void> {
    const times = this.box('Start and End Time').locator('input[type=time]');
    for (let i = 0; i < await times.count(); i++) await times.nth(i).fill(i % 2 === 0 ? '13:00' : '18:30');
  }

  /** Fill every Runs field with a different number. */
  async fillRuns(): Promise<number> {
    const runs = this.box('Scores').locator("input[aria-label$='Runs']");
    const n = await runs.count();
    for (let i = 0; i < n; i++) await runs.nth(i).fill(String(200 + i));
    return n;
  }
}
