import { AppShell } from './AppShell';
import { dateIn } from '../support/dates';
import type { Answer } from './MyAvailabilityPage';

/** The officer's Availabilities: a tab per group, a row per umpire, a button per date. */
export class AvailabilitiesPage extends AppShell {
  readonly rows = this.page.locator('table.board tbody tr');

  async open(group: string): Promise<void> {
    await this.page.goto('/availability');
    await this.page.locator('nav.tabs .tab').first().waitFor({ timeout: 60_000 });
    await this.page.locator(`nav.tabs .tab:text-is("${group}")`).click();
    await this.page.locator('table.board').waitFor();
  }

  async search(text: string): Promise<void> {
    await this.page.locator('.grid-search').fill(text);
    await this.page.waitForTimeout(800);
  }

  /** The answers shown in the rows, by date: from each date button's tooltip ("Sat, 13 Dec: Available"). */
  async answers(): Promise<Record<string, Answer | 'none'>> {
    const titles = await this.page.locator('table.board tbody tr button.avbtn').evaluateAll(els => els.map(e => (e as HTMLElement).title));
    const out: Record<string, Answer | 'none'> = {};
    for (const t of titles) {
      const d = dateIn(t), m = /: (Available|Not Available|No Answer)\b/.exec(t);
      if (d && m) out[d] = m[1] === 'Available' ? 'yes' : m[1] === 'Not Available' ? 'no' : 'none';
    }
    return out;
  }
}
