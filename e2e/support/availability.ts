import { expect, type Page } from '@playwright/test';
import { api } from './api';
import { ACCOUNTS } from './env';
import { TEST_ORG } from './test-data';

type AvailRow = { season_id: string; data: unknown };

/** The umpire's saved availability now, and a way to put it back exactly as it was (availability has no delete rule, so rows are written back). */
export async function rememberAvailability(umpire: Page): Promise<() => Promise<void>> {
  const mine = `availability?select=*&association_id=eq.${TEST_ORG.id}&email=eq.${ACCOUNTS.umpire.email}`;
  const before = await api<AvailRow[]>(umpire, 'GET', mine);
  expect(before.status, 'the umpire\'s saved availability can be read').toBe(200);
  const was = new Map((before.body || []).map(r => [r.season_id, r.data]));
  return async () => {
    for (const r of (await api<AvailRow[]>(umpire, 'GET', mine)).body || []) {
      await api(umpire, 'PATCH', `availability?association_id=eq.${TEST_ORG.id}&season_id=eq.${r.season_id}&email=eq.${ACCOUNTS.umpire.email}`, { data: was.get(r.season_id) ?? {} });
    }
    for (const r of (await api<AvailRow[]>(umpire, 'GET', mine)).body || []) expect(r.data, `season ${r.season_id} as it was`).toEqual(was.get(r.season_id) ?? {});
  };
}
