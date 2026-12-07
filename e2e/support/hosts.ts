/**
 * Made-up domains for the routing tests. The real ones live only in the
 * server's environment (TREE_HOSTS, LEGACY_HOSTS, LEGACY_REDIRECT_TARGET);
 * playwright.config.ts injects these into the test server.
 */
export const TREE_A_HOST = 'tree-a.example.test';
export const TREE_B_HOST = 'tree-b.example.test';
export const OLD_HOST = 'old.example.test';
export const LEGACY_TARGET = `https://${TREE_A_HOST}/`;

export const TEST_SERVER_HOSTS_ENV = {
  TREE_HOSTS: JSON.stringify({ [TREE_A_HOST]: 'slug-a', [TREE_B_HOST]: 'slug-b' }),
  LEGACY_HOSTS: OLD_HOST,
  LEGACY_REDIRECT_TARGET: LEGACY_TARGET,
};
