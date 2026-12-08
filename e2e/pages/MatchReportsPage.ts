import { AppShell } from './AppShell';

/** The officer's Match Reports. */
export class MatchReportsPage extends AppShell {
  async open(): Promise<void> {
    await this.goTo('reports');
    await this.page.waitForTimeout(2500);
  }
}
