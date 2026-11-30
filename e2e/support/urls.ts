/**
 * Local production build with the test-only fixture routes (npm run start:e2e).
 * E2E_BASE_URL points at another port when several worktrees test at once.
 */
export const NEW_BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4200';

export const fixtureTreeUrl = (fixture: string) => `${NEW_BASE_URL}/e2e/tree/${fixture}`;

/** A tree page as visitors open it. */
export const treeUrl = (slug: string) => `${NEW_BASE_URL}/t/${slug}`;
