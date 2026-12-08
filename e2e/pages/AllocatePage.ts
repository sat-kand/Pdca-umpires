import { AppShell } from './AppShell';

/** The officer's Allocate page: a tile per group of games in the coming rounds. */
export class AllocatePage extends AppShell {
  readonly tiles = this.page.locator('.comp-tile');
  readonly tilesWithGrades = this.page.locator('.comp-tile .tile-count');
  readonly fixturesError = this.page.locator('.notice.err');

  async open(): Promise<void> {
    await this.page.goto('/allocate');
    await this.page.locator('.week, .comp-tile, .notice').first().waitFor({ timeout: 120_000 });
    await this.page.waitForTimeout(1500);
  }

  /** The round pages of a group's tiles that have grades chosen. */
  async roundLinks(group: string): Promise<string[]> {
    return this.page.locator(`.comp-tile:has(h2:text-is("${group}")):has(.tile-count) a.tile-body`)
      .evaluateAll(els => els.map(e => e.getAttribute('href') || ''));
  }
}
