import { AppShell } from './AppShell';

/** My profile: the person's details and the associations they belong to. */
export class ProfilePage extends AppShell {
  readonly orgRows = this.page.locator('.member-profile .org-row');
  readonly details = this.page.locator('.member-profile');
  readonly mobile = this.page.locator('form input[type=tel]');
  readonly save = this.page.locator('form button[type=submit]');
  readonly toast = this.page.locator('.toast').last();

  async open(): Promise<void> {
    await this.goTo('profile');
    await this.details.waitFor();
  }

  /** The person's name, as the officer's pages show it. */
  async name(): Promise<string> {
    return (await this.page.locator('main h1').first().innerText()).trim();
  }

  orgRow(name: string) {
    return this.orgRows.filter({ hasText: name });
  }

  async openEdit(): Promise<void> {
    await this.goTo('profile/edit');
    await this.mobile.waitFor();
  }

  /** Save a new mobile number and return the message the app shows. */
  async saveMobile(value: string): Promise<string> {
    await this.mobile.fill(value);
    await this.save.click();
    await this.toast.waitFor({ timeout: 20_000 });
    return this.toast.innerText();
  }
}
