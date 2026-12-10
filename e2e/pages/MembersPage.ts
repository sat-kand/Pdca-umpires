import { expect } from '@playwright/test';
import { AppShell } from './AppShell';

/** The officer's Members: join requests waiting for approval, and the members table. */
export class MembersPage extends AppShell {
  readonly table = this.page.locator('table.members');
  readonly rows = this.page.locator('table.members tbody tr');
  readonly memberRows = this.page.locator('.m-row');
  readonly requests = this.page.locator('.join-requests');

  async open(): Promise<void> {
    await this.page.goto('/members');
    await this.page.locator('main table.members, main .join-requests, main .muted').first().waitFor({ timeout: 30_000 });
    await this.page.waitForTimeout(1500);
  }

  request(email: string) {
    return this.page.locator(`.join-requests .request:has-text("${email}")`);
  }

  async approve(email: string): Promise<void> {
    await this.request(email).locator('button:has-text("Approve")').click();
    await expect(this.request(email)).toHaveCount(0);
  }

  async search(text: string): Promise<void> {
    await this.page.locator('.member-search').fill(text);
    await this.page.waitForTimeout(800);
  }

  /** A member's row, found by first and last name (they sit in separate cells). */
  row(fullName: string) {
    return this.memberRows.filter({ hasText: new RegExp(fullName.split(' ').join('\\s*')) }).first();
  }
}
