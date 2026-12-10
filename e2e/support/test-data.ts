// Fixed data the tests rely on.

/** The real association the officer and umpire smoke tests look at. */
export const ORG_NAME = process.env.TEST_ORG_NAME || 'Parramatta';
export const TEST_MOBILE = '0400 123 987';

/** The staging-only test association (supabase/staging-only/test_association.sql). Its PlayHQ is faked (support/fake-playhq.ts),
 *  with fixtures dated from today, so its tests never depend on a real season being on. */
export const TEST_ORG = {
  id: process.env.TEST_ASSOC_ID || 'testassoc',
  name: process.env.TEST_ASSOC_NAME || 'Third Umpire Test Association',
};
export const TEST_SEASON = 'e2e-season';
export const TEST_COMP = { id: 'e2e-comp-senior', name: 'Test Senior Competition' };
export const TEST_GRADES = [
  { id: 'e2e-grade-a', name: 'Test Grade A' },
  { id: 'e2e-grade-b', name: 'Test Grade B' },
];
/** Made-up games: 2 a grade on each of the coming Saturdays. */
export const GAMES_PER_GRADE_PER_ROUND = 2;
export const UPCOMING_ROUNDS = 4;
/** Each grade also has one Two Day game (Saturday and Sunday), in this round (0 = the first coming Saturday). */
export const TWO_DAY_ROUND = 1;
export const TWO_DAY_HOME = 'Home Two Day';

// ---- played rounds (seeded): the umpires on them, and the games ----
export type Umpire = { pid: string; name: string };
export const UMP1: Umpire = { pid: 'p-test-umpire', name: 'Test Umpire' };
// names that do not contain the test umpire's, so the availability checks never mix them up
export const UMP2: Umpire = { pid: 'p-e2e-sam', name: 'Sam Rivers' };
export const UMP3: Umpire = { pid: 'p-e2e-jo', name: 'Jo Carter' };
/** Members added for the played games (no sign-in): person and membership. */
export const EXTRA_UMPIRES = [
  { pid: UMP2.pid, email: 'e2e-sam.rivers@thirdumpire.test', first: 'Sam', last: 'Rivers' },
  { pid: UMP3.pid, email: 'e2e-jo.carter@thirdumpire.test', first: 'Jo', last: 'Carter' },
];

/** The test officer is also a member (an umpire), so one test can have a second person signed in as an umpire. */
export const OFFICER_UMP: Umpire = { pid: 'p-e2e-officer', name: 'Test Officer' };

export type Format = 'One Day' | 'Two Day' | 'T20';
/** A played game: which past round (0 = oldest), format, days (0 = the Saturday, 1 = the Sunday), grade index, umpires on every day. */
export type PastGame = { id: string; round: number; format: Format; days: number[]; grade: number; umpires: Umpire[] };
export const PAST_GAMES: PastGame[] = [
  { id: 'e2e-past-1', round: 0, format: 'One Day', days: [0], grade: 0, umpires: [UMP1] },
  { id: 'e2e-past-2', round: 0, format: 'One Day', days: [0], grade: 1, umpires: [UMP2, UMP3] },       // two umpires
  { id: 'e2e-past-3', round: 0, format: 'T20', days: [0], grade: 0, umpires: [UMP1, UMP2] },            // two umpires
  { id: 'e2e-past-4', round: 1, format: 'Two Day', days: [0, 1], grade: 0, umpires: [UMP1, UMP3] },     // two days, two umpires
  { id: 'e2e-past-5', round: 1, format: 'One Day', days: [0], grade: 1, umpires: [UMP1] },
  { id: 'e2e-past-6', round: 2, format: 'T20', days: [0], grade: 1, umpires: [UMP3] },
  { id: 'e2e-past-7', round: 2, format: 'Two Day', days: [0, 1], grade: 1, umpires: [UMP1] },
  { id: 'e2e-past-8', round: 2, format: 'One Day', days: [0], grade: 0, umpires: [UMP2, UMP1] },        // two umpires
];
/** Match reports the test umpire sends: game, home side won, an incident reported. */
export const SENT_REPORTS = [
  { game: 'e2e-past-1', homeWon: false, incident: false },
  { game: 'e2e-past-3', homeWon: true, incident: true },
  { game: 'e2e-past-4', homeWon: false, incident: false },
  { game: 'e2e-past-7', homeWon: true, incident: false },
];
