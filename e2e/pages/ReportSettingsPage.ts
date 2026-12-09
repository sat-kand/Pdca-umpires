import { type Locator } from '@playwright/test';
import { AppShell } from './AppShell';

/** Settings > Match Reports: the switch, the questions (and the bank of more), the due date, and the previews of the form. */
export class ReportSettingsPage extends AppShell {
  readonly switch = this.page.locator('.rep-switch input');
  readonly questions = this.page.locator('.rep-qs:not(.bank) .rep-q');
  readonly bank = this.page.locator('.rep-qs.bank .rep-q');
  readonly editForm = this.page.locator('.rep-edit-form');
  readonly due = this.page.locator('.rep-due-set select');
  readonly send = this.page.locator('.rep-send button').first();
  readonly missing = this.page.locator('.rep-missing');

  async open(): Promise<void> {
    await this.goTo('settings/match-reports');
    await this.page.locator('.rep-settings').waitFor({ timeout: 60_000 });
  }

  async openQuestions(): Promise<void> {
    await this.open();
    await this.page.locator('.rep-qs').first().waitFor();
  }

  question(text: string): Locator { return this.questions.filter({ hasText: text }); }
  bankQuestion(text: string): Locator { return this.bank.filter({ hasText: text }); }

  /** Open the preview of the form for a one-day or two-day game. */
  async preview(kind: 'One-day game' | 'Two-day game'): Promise<void> {
    await this.page.locator('.rep-preview-btns a', { hasText: kind }).click();
    await this.page.locator('.rep-fill .rep-qbox').first().waitFor();
  }

  /** A question's box on the form being previewed or filled in. */
  box(name: string): Locator { return this.page.locator('.rep-qbox', { hasText: name }).first(); }
}
