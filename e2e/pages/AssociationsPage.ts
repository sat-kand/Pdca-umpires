import { AppShell } from './AppShell';

/** The list of associations a person can join, and the join form. */
export class AssociationsPage extends AppShell {
  readonly form = this.page.locator('.join-form');

  async open(): Promise<void> {
    await this.goTo('associations');
    await this.page.locator('.org-list').waitFor();
  }

  joinLink(name: string) {
    return this.page.locator(`.org-row:has-text("${name}") a:has-text("Join")`);
  }

  /** Fill in what a new person has not given yet, and send the request. */
  async sendJoinRequest(details: { first: string; last: string; phone: string; dob: string; address: string; accreditation: string }): Promise<void> {
    await this.form.waitFor();
    for (const [i, value] of [details.first, details.last].entries()) {
      const f = this.form.locator('input').nth(i);
      if (!(await f.inputValue())) await f.fill(value);
    }
    for (const [key, value] of Object.entries({ phone: details.phone, dob: details.dob, address: details.address, accreditation: details.accreditation })) {
      const f = this.form.locator(`input[data-field=${key}]`);
      if (await f.count() && !(await f.inputValue())) await f.fill(value);
    }
    await this.form.locator('button[type=submit]').click();
    await this.page.locator('.pending-card, .avail-head').first().waitFor({ timeout: 30_000 });
  }
}
