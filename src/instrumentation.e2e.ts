// Test-only, like the fixture route: the `.e2e.ts` extension is picked up only
// when E2E_FIXTURES=1 (see next.config.ts). /t/<slug> calls get_tree on the
// server, out of Playwright's reach, so fixture slugs are answered here and
// every other request goes out untouched.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { getTreeFixtures } = await import('../e2e/fixtures/rpc');
  const realFetch = globalThis.fetch;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (new URL(url).pathname === '/rest/v1/rpc/get_tree' && typeof init?.body === 'string') {
      const { slug } = JSON.parse(init.body) as { slug: string };
      if (Object.hasOwn(getTreeFixtures, slug)) {
        return new Response(JSON.stringify(getTreeFixtures[slug]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
    }
    return realFetch(input, init);
  };
}
