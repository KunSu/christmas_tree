import type { GetTreeResponse } from '../../src/tree/lookup';

/**
 * get_tree answers for slugs that do not exist remotely, served by the
 * E2E-only instrumentation hook. Every other slug goes to the real RPC.
 */
export const getTreeFixtures: Record<string, GetTreeResponse> = {
  // No tree is collapsed in the real project; this stands in for one.
  e2ecollapsed: { collapsed: true },
};
