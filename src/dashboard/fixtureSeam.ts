/**
 * How a fixture build (E2E_FIXTURES=1) keeps the Dashboard's reads off the
 * real project. The test-only hook (`src/instrumentation.e2e.ts`) leaves its
 * fetch under this key; the loader hands it to its client. Passing the fetch
 * in, rather than relying on the hook's patch of the global fetch, matters
 * under `next dev`: every server recompile puts back the global fetch Next
 * captured before the hook ran, and the patch is silently gone.
 *
 * No fixture data here: a normal build carries this file and finds nothing
 * under the key.
 */
export const DASHBOARD_FETCH_KEY = Symbol.for('christmas-tree.dashboard-fetch');

type GlobalWithDashboardFetch = typeof globalThis & { [DASHBOARD_FETCH_KEY]?: typeof fetch };

export function registerDashboardFetch(fetchImpl: typeof fetch) {
  (globalThis as GlobalWithDashboardFetch)[DASHBOARD_FETCH_KEY] = fetchImpl;
}

/**
 * The fetch the Dashboard's client must use: `undefined` means the normal
 * one; `null` means a fixture build whose hook is not there, so nothing may
 * be read at all.
 */
export function dashboardFetch(fixtureBuild = process.env.E2E_FIXTURES === '1'): typeof fetch | null | undefined {
  if (!fixtureBuild) return undefined;
  return (globalThis as GlobalWithDashboardFetch)[DASHBOARD_FETCH_KEY] ?? null;
}
