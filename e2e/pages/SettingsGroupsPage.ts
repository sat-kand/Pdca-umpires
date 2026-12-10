import { AppShell } from './AppShell';

/** Settings, Groups: each group's grades. */
export class SettingsGroupsPage extends AppShell {
  readonly card = this.page.locator('.groups-card');
  readonly gradePills = this.page.locator('.groups-card .grade-pill:enabled');

  async open(): Promise<void> {
    await this.goTo('settings/groups');
    await this.card.waitFor({ timeout: 30_000 });
    await this.page.locator('.groups-card .grade-pill').first().waitFor({ timeout: 120_000 });
  }

  /** Every grade listed in every group's grade list. */
  async gradeNames(): Promise<string[]> {
    const names: string[] = [];
    for (const pill of await this.gradePills.all()) {
      await pill.click();
      const dialog = this.page.locator('dialog.grades-modal[open]');
      await dialog.waitFor();
      names.push(...(await dialog.locator('.grade-names > span:first-child').allInnerTexts()).map(n => n.trim()));
      await dialog.locator('button:has-text("Cancel")').click();
    }
    return names;
  }
}
