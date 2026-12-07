/**
 * Local production build with the test-only fixture hook (scripts/start-e2e.mjs).
 * E2E_BASE_URL points at another port when several worktrees test at once.
 */
export const NEW_BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4200';

/** A tree page as visitors open it. */
export const treeUrl = (slug: string) => `${NEW_BASE_URL}/t/${slug}`;
