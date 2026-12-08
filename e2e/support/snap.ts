import { test, type Page } from '@playwright/test';

/** Attach a named screenshot to the report at this point of the test. */
export async function snap(page: Page, name: string, fullPage = false): Promise<void> {
  await test.info().attach(name, { body: await page.screenshot({ fullPage }), contentType: 'image/png' });
}
