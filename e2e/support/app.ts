import type { Page } from '@playwright/test';

/** Open a page of the app the way a tap on a link does (no reload), then wait for that page, not whatever is showing. */
export async function go(page: Page, path: string): Promise<void> {
  const p = '/' + path.replace(/^\//, '');
  await page.evaluate(p => { history.pushState(null, '', p); window.dispatchEvent(new Event('route')); }, p);
  await page.waitForFunction(
    p => document.querySelector('main')?.dataset.path === p && !document.querySelector('main.busy'),
    p, { timeout: 60_000 });
}

/** The page's visible text, each line trimmed. */
export const textOf = async (page: Page, selector = 'body') =>
  (await page.locator(selector).innerText()).split('\n').map(l => l.trim()).filter(Boolean).join('\n');
