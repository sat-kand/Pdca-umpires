// Where the tests run and who they sign in as. Passwords come from the environment only (GitHub Actions secrets in CI).
export const BASE_URL = (process.env.STAGING_URL || 'https://third-umpire-staging.pages.dev').replace(/\/$/, '') + '/';

export type Who = 'officer' | 'umpire' | 'applicant';

export const ACCOUNTS: Record<Who, { email: string; password: string }> = {
  officer: { email: process.env.TEST_OFFICER_EMAIL || 'test-officer@thirdumpire.test', password: process.env.TEST_OFFICER_PASSWORD || '' },
  umpire: { email: process.env.TEST_UMPIRE_EMAIL || 'test-umpire@thirdumpire.test', password: process.env.TEST_UMPIRE_PASSWORD || '' },
  applicant: { email: process.env.TEST_APPLICANT_EMAIL || 'test-applicant@thirdumpire.test', password: process.env.TEST_APPLICANT_PASSWORD || '' },
};

export const authFile = (who: Who) => `.auth/${who}.json`;
