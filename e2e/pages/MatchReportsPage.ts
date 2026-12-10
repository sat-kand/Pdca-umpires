import { type Locator } from '@playwright/test';
import { AppShell } from './AppShell';

/** The officer's Match Reports: a week at a time, a row per umpire per game, a pop-up per report, and a Detailed View table. */
export class MatchReportsPage extends AppShell {
  readonly card = this.page.locator('.rep-card');
  readonly rows = this.page.locator('.rep-row');
  readonly pop = this.page.locator('dialog.rep-pop[open]');
  readonly lock = this.page.locator('.rep-lock');
  readonly note = this.page.locator('.rep-note');
  readonly filterButton = this.page.locator('.rep-filter-btn');
  readonly filterCount = this.page.locator('.rep-filter-n');
  readonly filter = this.page.locator('dialog.rep-filter[open]');
  readonly detailSwitch = this.page.locator('.rep-dv');
  readonly table = this.page.locator('.rep-table');
  readonly tableRows = this.page.locator('.rep-table tbody tr');
  readonly offNote = this.page.locator('.rep-off-note');

  async open(): Promise<void> {
    await this.goTo('reports');
    await this.page.waitForTimeout(2500);
  }

  /** The row of an umpire's game, by their name and the status chip it shows (such as Overdue, Not Submitted, Needs Attention). */
  row(name: string, status: string): Locator {
    return this.rows.filter({ hasText: name }).filter({ hasText: status });
  }

  /** Open a report's pop-up from the list. */
  async openReport(row: Locator): Promise<void> {
    await row.click();
    await this.pop.waitFor();
  }

  async closePop(): Promise<void> {
    await this.page.keyboard.press('Escape');
    await this.pop.waitFor({ state: 'detached' });
  }

  async openFilter(): Promise<void> {
    await this.filterButton.click();
    await this.filter.waitFor();
  }

  /** A choice in the Filter pop-up, such as Needs Attention. */
  pill(name: string): Locator {
    return this.page.locator('dialog.rep-filter .rep-pill', { hasText: name });
  }
}
