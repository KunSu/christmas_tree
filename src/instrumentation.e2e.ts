// Test-only: the `.e2e.ts` extension is picked up only
// when E2E_FIXTURES=1 (see next.config.ts). /t/<slug> calls get_tree on the
// server, out of Playwright's reach, so fixture slugs are answered here and
// every other request goes out untouched. The Dashboard's reads (identified
// by its secret-key `apikey` header, never by path alone, so an owner page's
// own JWT-authenticated requests to the same paths are never intercepted)
// are answered the same way, from e2e/fixtures/dashboard.ts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { getTreeFixtures } = await import('../e2e/fixtures/rpc');
  const { answerDashboardRequest, headerFrom } = await import('../e2e/fixtures/dashboard');
  const realFetch = globalThis.fetch;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const parsed = new URL(url);

    if (parsed.pathname === '/rest/v1/rpc/get_tree' && typeof init?.body === 'string') {
      const { slug } = JSON.parse(init.body) as { slug: string };
      if (Object.hasOwn(getTreeFixtures, slug)) {
        return new Response(JSON.stringify(getTreeFixtures[slug]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
    }

    const secretKey = process.env.SUPABASE_SECRET_KEY;
    if (secretKey && headerFrom(input, init, 'apikey') === secretKey) {
      const answer = answerDashboardRequest(parsed, init);
      if (answer) return answer;
    }

    return realFetch(input, init);
  };
}
