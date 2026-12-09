import type { Route } from '@playwright/test';
import { addDays, comingSaturdays } from './dates';
import { GAMES_PER_GRADE_PER_ROUND, TWO_DAY_ROUND, TEST_COMP, TEST_GRADES, TEST_ORG, TEST_SEASON, UPCOMING_ROUNDS } from './test-data';

const gradeKey = (grade: string) => `${TEST_SEASON}.${grade}`;
const nameOf = (key: string) => TEST_GRADES.find(g => gradeKey(g.id) === key)?.name || '';

function matches(key: string) {
  const grade = key.split('.').pop()!, name = nameOf(key);
  const saturdays = comingSaturdays(UPCOMING_ROUNDS);
  // one Two Day game a grade, on the Saturday and the Sunday of one round
  const twoDay = {
    id: `${grade}-${saturdays[TWO_DAY_ROUND]}-two-day`, matchType: 'Two Day', status: 'UPCOMING',
    round: { name: `Round ${TWO_DAY_ROUND + 1}` },
    matchSchedule: [1, 2].map(d => ({ matchDay: d, startDateTime: `${addDays(saturdays[TWO_DAY_ROUND], d - 1)}T08:30:00.000Z` })),
    teams: [
      { isHome: true, displayName: `${name} Home Two Day`, owningOrganisation: { name: 'Test Club' } },
      { isHome: false, displayName: `${name} Away Two Day`, owningOrganisation: { name: 'Test Club' } },
    ],
    venue: { name: 'Test Oval', line1: '1 Test St', suburb: 'Parramatta', playingSurface: { name: 'Pitch 1', latitude: -33.8, longitude: 151.0 } },
  };
  return [...saturdays.flatMap((day, r) => Array.from({ length: GAMES_PER_GRADE_PER_ROUND }, (_, i) => ({
    id: `${grade}-${day}-${i + 1}`, matchType: 'One Day', status: 'UPCOMING',
    round: { name: `Round ${r + 1}` },
    matchSchedule: [{ matchDay: 1, startDateTime: `${day}T08:30:00.000Z` }],
    teams: [
      { isHome: true, displayName: `${name} Home ${i + 1}`, owningOrganisation: { name: 'Test Club' } },
      { isHome: false, displayName: `${name} Away ${i + 1}`, owningOrganisation: { name: 'Test Club' } },
    ],
    venue: { name: 'Test Oval', line1: '1 Test St', suburb: 'Parramatta', playingSurface: { name: 'Pitch 1', latitude: -33.8, longitude: 151.0 } },
  }))), twoDay];
}

/** Answers the app's PlayHQ requests for the test association, as the playhq Edge Function would, with made-up fixtures for the
 *  coming Saturdays. Every other request, and every other association's, goes on to the real thing. */
export async function fakePlayhq(route: Route): Promise<void> {
  const req = route.request();
  let body: Record<string, any> = {};
  try { body = JSON.parse(req.postData() || '{}'); } catch { /* not JSON: not ours */ }
  if (req.method() !== 'POST' || body.associationId !== TEST_ORG.id) return route.continue();
  let data: unknown;
  switch (body.action) {
    case 'seasons':
      data = { seasons: [{ id: TEST_SEASON, name: 'Test Season', isCurrentSeason: true, startDate: '2026-01-01' }] }; break;
    case 'competitions':
      data = { competitionSeasons: [{ competition: TEST_COMP, grades: TEST_GRADES.map(g => ({ id: gradeKey(g.id), name: g.name })) }] }; break;
    case 'matches':
      data = { matches: matches(body.gradeId || '') }; break;
    case 'matchesMany':
      data = { grades: Object.fromEntries((body.gradeIds || []).map((k: string) => [k, { matches: matches(k) }])) }; break;
    default:
      data = { error: 'Unknown request' };
  }
  await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(data) });
}
