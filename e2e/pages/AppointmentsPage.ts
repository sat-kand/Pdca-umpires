import { AppShell } from './AppShell';
import { DATE_RE } from '../support/dates';

/** My Appointments: the games the umpire is on. */
export class AppointmentsPage extends AppShell {
  async open(): Promise<void> {
    await this.goTo('appointments');
    await this.page.locator('.appts-page').waitFor({ timeout: 60_000 });
    await this.page.waitForTimeout(1000);
  }

  /** Every date the umpire is appointed on, as the page writes it. */
  async dates(): Promise<Set<string>> {
    return new Set((await this.bodyText()).match(DATE_RE) || []);
  }
}
