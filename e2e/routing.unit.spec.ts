import { loadEnvConfig } from '@next/env';
import { expect, test } from '@playwright/test';
import { NextRequest } from 'next/server';
import { proxy } from '../src/proxy';
import { capturedServerWrites } from './support/events';
import { LEGACY_TARGET, OLD_HOST, TEST_SERVER_HOSTS_ENV, TREE_A_HOST, TREE_B_HOST } from './support/hosts';

// HTTP-level checks against the local production server (the custom Host header
// stands in for a domain) and direct calls of the proxy. Named `.unit.spec.ts` so it runs once, in the
// browserless `unit` project.
loadEnvConfig(process.cwd());

const MAIN = 'minionai-christmas-tree.vercel.app';

const get = (request: import('@playwright/test').APIRequestContext, path: string, host: string) =>
  request.get(path, { headers: { host }, maxRedirects: 0 });

// The server under test gets TREE_HOSTS, LEGACY_HOSTS and LEGACY_REDIRECT_TARGET
// from playwright.config.ts (made-up domains, see support/hosts.ts).
test.describe('domain routing', () => {
  for (const [host, slug] of [[TREE_A_HOST, 'slug-a'], [TREE_B_HOST, 'slug-b']] as const) {
    test(`${host} root is rewritten to /t/${slug} without a redirect`, async ({ request }) => {
      const res = await get(request, '/', host);
      expect(res.status()).not.toBe(301);
      expect(res.status()).not.toBe(307);
      expect(res.headers()['location']).toBeUndefined();
      expect(new URL(res.headers()['x-middleware-rewrite']).pathname).toBe(`/t/${slug}`);
    });
  }

  test('rewrite only touches the root path', async ({ request }) => {
    const res = await get(request, '/privacy', TREE_A_HOST);
    expect(res.status()).toBe(200);
    expect(res.headers()['x-middleware-rewrite']).toBeUndefined();
  });

  for (const path of ['/', '/t/slug-a', '/anything/else?x=1']) {
    test(`old domain ${path} gets a 301 to the redirect target`, async ({ request }) => {
      const res = await get(request, path, OLD_HOST);
      expect(res.status()).toBe(301);
      expect(res.headers()['location']).toBe(LEGACY_TARGET);
    });
  }

  test('/legacy (where the GitHub Pages page points) goes to the redirect target, on the main domain too', async ({ request }) => {
    for (const host of [MAIN, 'example.com']) {
      const res = await get(request, '/legacy', host);
      expect([301, 302, 307, 308]).toContain(res.status());
      expect(res.headers()['location']).toBe(LEGACY_TARGET);
    }
  });

  for (const host of [TREE_A_HOST, TREE_B_HOST]) {
    for (const path of ['/start', '/trees', '/auth/callback?code=abc']) {
      test(`signing in happens on the main domain: ${host}${path} redirects there`, async ({ request }) => {
        const res = await get(request, path, host);
        expect(res.status()).toBe(307);
        expect(res.headers()['location']).toBe(`https://${MAIN}${path}`);
      });
    }

    test(`${host} tree links "Make your own tree" to the main domain`, async ({ request }) => {
      const html = await (await get(request, '/t/e2edeleted', host)).text();
      expect(html).toMatch(new RegExp(`href="https://${MAIN.replace(/\./g, '\\.')}/"[^>]*>Make your own tree<`));
    });
  }

  test('on the main domain "Make your own tree" stays on the site', async ({ request }) => {
    const html = await (await get(request, '/t/e2edeleted', MAIN)).text();
    expect(html).toMatch(/href="\/"[^>]*>Make your own tree</);
  });

  test('other hosts are left alone', async ({ request }) => {
    const res = await get(request, '/privacy', 'example.com');
    expect(res.status()).toBe(200);
    expect(res.headers()['x-middleware-rewrite']).toBeUndefined();
    const root = await get(request, '/', 'example.com');
    expect(root.headers()['x-middleware-rewrite']).toBeUndefined();
    expect(root.headers()['location']).toBeUndefined();
  });
});

// The proxy is called directly, with the three variables set (or not) per test.
test.describe('domain routing environment', () => {
  test.describe.configure({ mode: 'serial' });

  const NAMES = ['TREE_HOSTS', 'LEGACY_HOSTS', 'LEGACY_REDIRECT_TARGET'] as const;
  const saved: Partial<Record<(typeof NAMES)[number], string>> = {};
  let logged: string[] = [];
  let realError: typeof console.error;

  test.beforeEach(() => {
    for (const name of NAMES) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    logged = [];
    realError = console.error;
    console.error = (...args: unknown[]) => void logged.push(args.join(' '));
  });
  test.afterEach(() => {
    console.error = realError;
    for (const name of NAMES) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  const run = (host: string, path: string) =>
    proxy(new NextRequest(`https://${host}${path}`, { headers: { host } }));
  const untouched = (res: Response) => {
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    expect(res.headers.get('location')).toBeNull();
  };

  test('with the variables set, the proxy rewrites and redirects', async () => {
    Object.assign(process.env, TEST_SERVER_HOSTS_ENV);
    const rewrite = await run(TREE_A_HOST, '/');
    expect(new URL(rewrite.headers.get('x-middleware-rewrite')!).pathname).toBe('/t/slug-a');
    const legacy = await run(OLD_HOST, '/x');
    expect(legacy.status).toBe(301);
    expect(legacy.headers.get('location')).toBe(LEGACY_TARGET);
    const page = await run(MAIN, '/legacy');
    expect(page.headers.get('location')).toBe(LEGACY_TARGET);
    expect(logged).toEqual([]);
  });

  test('with nothing set, the proxy does nothing for the three hosts', async () => {
    for (const host of [TREE_A_HOST, OLD_HOST]) untouched(await run(host, '/'));
    untouched(await run(TREE_A_HOST, '/start'));
    expect(logged).toEqual([]);
  });

  test('with nothing set, /legacy goes back to the landing page', async () => {
    const res = await run(MAIN, '/legacy');
    expect(res.headers.get('location')).toBe(`https://${MAIN}/`);
    expect(logged).toEqual([]);
  });

  test('a TREE_HOSTS that is not valid JSON is logged and treated as not set', async () => {
    for (const bad of ['{"tree-a.example.test":', 'not json', '["tree-a.example.test"]', '{"tree-a.example.test":5}']) {
      process.env.TREE_HOSTS = bad;
      logged = [];
      untouched(await run(TREE_A_HOST, '/'));
      expect(logged, bad).toHaveLength(1);
      expect(logged[0]).toContain('TREE_HOSTS');
    }
  });

  test('a bad TREE_HOSTS does not stop the old-domain redirect', async () => {
    process.env.TREE_HOSTS = '{bad';
    process.env.LEGACY_HOSTS = OLD_HOST;
    process.env.LEGACY_REDIRECT_TARGET = LEGACY_TARGET;
    expect((await run(OLD_HOST, '/')).status).toBe(301);
  });

  test('a LEGACY_REDIRECT_TARGET that is not a URL is logged and treated as not set', async () => {
    process.env.LEGACY_HOSTS = OLD_HOST;
    process.env.LEGACY_REDIRECT_TARGET = 'not a url';
    untouched(await run(OLD_HOST, '/'));
    expect((await run(MAIN, '/legacy')).headers.get('location')).toBe(`https://${MAIN}/`);
    expect(logged.join('\n')).toContain('LEGACY_REDIRECT_TARGET');
  });
});

test.describe('signing in', () => {
  for (const path of ['/start', '/trees']) {
    test(`${path} sends anyone not signed in back to the landing page`, async ({ request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      expect(res.headers()['location']).toBe('/');
    });
  }

  test('a failed or cancelled Google sign-in comes back to the landing page with a note', async ({ request }) => {
    const res = await request.get('/auth/callback?error=access_denied', { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(new URL(res.headers()['location']).pathname + new URL(res.headers()['location']).search).toBe('/?signin=failed');
    expect(await (await request.get('/?signin=failed')).text()).toContain('Sign-in didn’t finish. Please try again.');
  });
});

test.describe('keep-alive endpoint', () => {
  const path = '/api/cron/keepalive';

  test('no secret, wrong secret and a non-Bearer header are all 401', async ({ request }) => {
    expect((await request.get(path)).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: 'Bearer wrong' } })).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: process.env.CRON_SECRET! } })).status()).toBe(401);
  });

  test('the right secret runs the query, then the purge of old deleted trees, records the run, and returns 200', async ({ request }) => {
    expect(process.env.CRON_SECRET, 'CRON_SECRET must be set (.env.local)').toBeTruthy();
    const before = Math.max(0, ...(await capturedServerWrites('cron_run')).map((w) => w.seq));
    const res = await request.get(path, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    expect(res.status()).toBe(200);
    // The purge's own tests are in purge.unit.spec.ts; here it only has to run cleanly with the server's secret key.
    const answer = await res.json();
    expect(answer).toEqual({ ok: true, purge: { purged: expect.any(Number), failed: 0 } });
    // One cron_run, captured by the fixture build (this is the only test that runs the job).
    const runs = (await capturedServerWrites('cron_run')).filter((w) => w.seq > before);
    expect(runs.map((w) => w.events)).toEqual([
      [{ name: 'cron_run', props: { awake_ok: true, purged: answer.purge.purged, purge_failed: 0 } }],
    ]);
    expect(runs[0].context).toMatchObject({ source: 'server', visitor_id: null, user_id: null, env: 'e2e' });
  });
});
