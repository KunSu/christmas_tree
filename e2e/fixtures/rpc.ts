import type { GetTreeResponse } from '../../src/tree/lookup';

/**
 * get_tree answers for slugs that do not exist remotely, served by the
 * E2E-only instrumentation hook. Every other slug goes to the real RPC.
 */
export const getTreeFixtures: Record<string, GetTreeResponse> = {
  // A deleted tree, without deleting one in the real project.
  e2edeleted: { collapsed: true },
  // A tree behind a PIN, for its page alone: typing a PIN here gets nowhere.
  e2epin: { pin_required: true },
};

/**
 * Slugs whose get_tree call fails as the database would on an error, so the
 * Tree page throws on the server (the server_error test, e2e/events-server-error.spec.ts).
 */
export const getTreeFailures: ReadonlySet<string> = new Set(['e2ebroken']);
