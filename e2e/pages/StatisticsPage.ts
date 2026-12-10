import { AppShell } from './AppShell';

/** An umpire's Statistics: games by grade and format, match reports sent, and the Matches and Career tabs. */
export class StatisticsPage extends AppShell {
  async open(): Promise<void> {
    await this.goTo('stats');
    await this.page.waitForTimeout(3000);
  }

  async openTab(name: string): Promise<void> {
    const tab = this.page.getByRole('tab', { name });
    await (await tab.count() ? tab : this.page.getByText(name, { exact: true }).first()).click();
    await this.page.waitForTimeout(1500);
  }
}
