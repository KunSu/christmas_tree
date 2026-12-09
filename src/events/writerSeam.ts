/**
 * How a fixture build (E2E_FIXTURES=1) keeps Events off the real database,
 * in the style of src/dashboard/fixtureSeam.ts. The test-only hook
 * (`src/instrumentation.e2e.ts`) leaves a capturing fetch under this key; the
 * writer (src/events/write.ts) hands it to its client. Passing it in, rather
 * than relying on the hook's patch of the global fetch, also holds under
 * `next dev`, where a recompile silently drops that patch.
 *
 * Nothing test-only here: a normal build carries this file and finds nothing
 * under the key.
 */
export const EVENTS_FETCH_KEY = Symbol.for('christmas-tree.events-fetch');

type GlobalWithEventsFetch = typeof globalThis & { [EVENTS_FETCH_KEY]?: typeof fetch };

export function registerEventsFetch(fetchImpl: typeof fetch) {
  (globalThis as GlobalWithEventsFetch)[EVENTS_FETCH_KEY] = fetchImpl;
}

/**
 * The fetch the writer must use: `undefined` means the normal one; `null`
 * means a fixture build whose hook is not there, so nothing may be written.
 */
export function eventsFetch(fixtureBuild = process.env.E2E_FIXTURES === '1'): typeof fetch | null | undefined {
  if (!fixtureBuild) return undefined;
  return (globalThis as GlobalWithEventsFetch)[EVENTS_FETCH_KEY] ?? null;
}
