import { AppShell } from './AppShell';
import { dateIn } from '../support/dates';

export type BoardSlot = { label: string; date: string | null; groups: { name: string; names: string[] }[] };

/** A round: its grades, and the Assign board where umpires are picked for each slot. */
export class RoundPage extends AppShell {
  readonly gradesButton = this.page.locator('[data-act=grades]');
  readonly board = this.page.locator('table.board');

  async open(path: string): Promise<void> {
    await this.goTo(path.replace(/^\//, ''));
  }

  /** Tick every grade on the round, as an officer does on each one. */
  async chooseAllGrades(): Promise<void> {
    await this.gradesButton.waitFor({ timeout: 60_000 });
    await this.gradesButton.click();
    const dialog = this.page.locator('dialog[aria-label="Select grades"]');
    await dialog.waitFor({ timeout: 15_000 });
    await dialog.locator('button.link:text-is("All")').click();
    await dialog.locator('button:text-is("Done")').click();
    await dialog.waitFor({ state: 'detached', timeout: 30_000 });
  }

  /** Every slot on the Assign board, with who is listed under each heading of its picker. Empty when the round has no board. */
  async slots(): Promise<BoardSlot[]> {
    try { await this.board.waitFor({ timeout: 15_000 }); } catch { return []; }      // a round with no grades chosen has no board
    await this.page.waitForTimeout(1000);
    const slots = await this.page.locator('select.slot').evaluateAll(sels => sels.map(s => ({
      label: s.getAttribute('aria-label') || '',
      groups: [...s.querySelectorAll('optgroup')].map(g => ({ name: g.label, names: [...g.querySelectorAll('option')].map(o => o.textContent || '') })),
    })));
    return slots.map(s => ({ ...s, date: dateIn(s.label) }));
  }
}
