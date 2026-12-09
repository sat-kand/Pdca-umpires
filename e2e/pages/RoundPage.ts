import { expect, type Locator } from '@playwright/test';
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
    try { await this.board.first().waitFor({ timeout: 15_000 }); }       // a round with several formats has a table for each
     catch { return []; }      // a round with no grades chosen has no board
    await this.page.waitForTimeout(1000);
    const slots = await this.page.locator('select.slot').evaluateAll(sels => sels.map(s => ({
      label: s.getAttribute('aria-label') || '',
      groups: [...s.querySelectorAll('optgroup')].map(g => ({ name: g.label, names: [...g.querySelectorAll('option')].map(o => o.textContent || '') })),
    })));
    return slots.map(s => ({ ...s, date: dateIn(s.label) }));
  }

  /** The one button that saves, publishes or re-publishes the board: Save, Publish, Re-publish, or "Published <when>". */
  get mainButton(): Locator { return this.page.locator('.publish .pub-main'); }
  readonly toast = this.page.locator('.toast').last();

  /** The picker of one slot, by its label (see slots()). */
  slotPicker(label: string): Locator { return this.page.getByLabel(label, { exact: true }); }

  /** The game a slot belongs to, as the row writes it: "Home v Away". */
  async fixtureOf(label: string): Promise<string> {
    return (await this.slotPicker(label).locator('xpath=ancestor::tr').locator('.fixture').innerText()).replace(/\s+/g, ' ').trim();
  }

  /** The note a game carries when something changed (such as an umpire pulling out), by the game's row. */
  noteOf(label: string): Locator { return this.slotPicker(label).locator('xpath=ancestor::tr').locator('.change'); }

  /** Pick an umpire for a slot, as an officer does from the list. */
  async pick(label: string, pid: string): Promise<void> {
    await this.slotPicker(label).selectOption({ value: pid }, { force: true });
    await expect(this.slotPicker(label)).toHaveValue(pid);
  }

  /** Press Save and wait until the board offers Publish (or Re-publish): the changes are saved for other admins. */
  async save(): Promise<void> {
    await expect(this.mainButton).toHaveText('Save');
    await this.mainButton.click();
    await expect(this.toast).toContainText('Saved');
    await expect(this.mainButton).toHaveText(/^(Publish|Re-publish)$/);
  }

  /** Press Publish or Re-publish and wait for what the app says (it must match `said`, so an earlier message is never mistaken for it);
   *  the button then reads "Published <when>". */
  async publish(said: RegExp): Promise<void> {
    await expect(this.mainButton).toHaveText(/^(Publish|Re-publish)$/);
    await this.mainButton.click();
    await expect(this.toast).toHaveText(said);
    await expect(this.mainButton).toHaveText(/^Published/);
  }
}
