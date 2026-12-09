// Test-only: the `.e2e.ts` extension is picked up only
// when E2E_FIXTURES=1 (see next.config.ts). /t/<slug> calls get_tree on the
// server, out of Playwright's reach, so fixture slugs are answered here and
// every other request goes out untouched.
//
// The Dashboard's reads are answered from e2e/fixtures/dashboard.ts, and fail
// closed: they never go out. The loader reads through the fixture fetch
// registered below (src/dashboard/fixtureSeam.ts), which answers or throws;
// under `next dev` a recompile drops the global-fetch patch, so that patch
// alone cannot be trusted. While the patch is in place it also answers or
// refuses any secret-key request shaped like a Dashboard read (identified by
// the `apikey` header, never by path alone, so an owner page's own JWT
// requests to the same paths pass through; secret-key writes such as the
// purge pass through too).
//
// Events writes (`christmas_tree.log_event`) are captured by
// e2e/fixtures/events.ts and fail closed the same way: the writer uses the
// capture registered below (src/events/writerSeam.ts), and while the patch is
// in place any log_event call reaching the global fetch is captured too.
//
// Next loads one instrumentation file, and in the fixture build it is this
// one (`e2e.ts` comes first in pageExtensions): the production hook
// (`src/instrumentation.ts`, server errors) is re-exported so both builds have it.
export { onRequestError } from './instrumentation';

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { getTreeFailures, getTreeFixtures } = await import('../e2e/fixtures/rpc');
  const { dashboardFixtureFetch, headerFrom, isDashboardRead } = await import('../e2e/fixtures/dashboard');
  const { registerDashboardFetch } = await import('./dashboard/fixtureSeam');
  registerDashboardFetch(dashboardFixtureFetch);
  const { eventsCaptureFetch, isEventsWrite } = await import('../e2e/fixtures/events');
  const { registerEventsFetch } = await import('./events/writerSeam');
  registerEventsFetch(eventsCaptureFetch);
  const realFetch = globalThis.fetch;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const parsed = new URL(url);

    if (isEventsWrite(parsed)) return eventsCaptureFetch(input, init);

    if (parsed.pathname === '/rest/v1/rpc/get_tree' && typeof init?.body === 'string') {
      const { slug } = JSON.parse(init.body) as { slug: string };
      if (getTreeFailures.has(slug)) {
        return new Response(JSON.stringify({ code: 'XX000', message: 'e2ebroken: fixture failure', details: null, hint: null }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (Object.hasOwn(getTreeFixtures, slug)) {
        return new Response(JSON.stringify(getTreeFixtures[slug]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
    }

    const secretKey = process.env.SUPABASE_SECRET_KEY;
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (secretKey && headerFrom(input, init, 'apikey') === secretKey && isDashboardRead(parsed, method)) {
      return dashboardFixtureFetch(input, init);
    }

    return realFetch(input, init);
  };
}
