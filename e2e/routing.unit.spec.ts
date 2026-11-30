import { loadEnvConfig } from '@next/env';
import { expect, test } from '@playwright/test';

// HTTP-level checks against the local production server; the custom Host header
// stands in for the real domains. Named `.unit.spec.ts` so it runs once, in the
// browserless `unit` project.
loadEnvConfig(process.cwd());

const MINNIE = 'minionai-christmas-tree-minnie.vercel.app';
const ROSE = 'minionai-christmas-tree-rose.vercel.app';
const LEGACY = 'christmastree-rose.vercel.app';
const MAIN = 'minionai-christmas-tree.vercel.app';

const get = (request: import('@playwright/test').APIRequestContext, path: string, host: string) =>
  request.get(path, { headers: { host }, maxRedirects: 0 });

test.describe('domain routing', () => {
  for (const [host, slug] of [[MINNIE, 'minnie'], [ROSE, 'rose']] as const) {
    test(`${host} root is rewritten to /t/${slug} without a redirect`, async ({ request }) => {
      const res = await get(request, '/', host);
      expect(res.status()).not.toBe(301);
      expect(res.status()).not.toBe(307);
      expect(res.headers()['location']).toBeUndefined();
      expect(new URL(res.headers()['x-middleware-rewrite']).pathname).toBe(`/t/${slug}`);
    });
  }

  test('rewrite only touches the root path', async ({ request }) => {
    const res = await get(request, '/e2e/tree/minnie', MINNIE);
    expect(res.status()).toBe(200);
    expect(res.headers()['x-middleware-rewrite']).toBeUndefined();
  });

  for (const path of ['/', '/t/minnie', '/anything/else?x=1']) {
    test(`legacy domain ${path} gets a 301 to the family tree domain`, async ({ request }) => {
      const res = await get(request, path, LEGACY);
      expect(res.status()).toBe(301);
      expect(res.headers()['location']).toBe(`https://${MINNIE}/`);
    });
  }

  for (const host of [MINNIE, ROSE]) {
    for (const path of ['/start', '/trees', '/auth/callback?code=abc']) {
      test(`signing in happens on the main domain: ${host}${path} redirects there`, async ({ request }) => {
        const res = await get(request, path, host);
        expect(res.status()).toBe(307);
        expect(res.headers()['location']).toBe(`https://${MAIN}${path}`);
      });
    }

    test(`${host} tree links "Make your own tree" to the main domain`, async ({ request }) => {
      const html = await (await get(request, '/t/e2ecollapsed', host)).text();
      expect(html).toMatch(new RegExp(`href="https://${MAIN.replace(/\./g, '\\.')}/"[^>]*>Make your own tree<`));
    });
  }

  test('on the main domain "Make your own tree" stays on the site', async ({ request }) => {
    const html = await (await get(request, '/t/e2ecollapsed', MAIN)).text();
    expect(html).toMatch(/href="\/"[^>]*>Make your own tree</);
  });

  test('other hosts are left alone', async ({ request }) => {
    const res = await get(request, '/e2e/tree/minnie', 'example.com');
    expect(res.status()).toBe(200);
    expect(res.headers()['x-middleware-rewrite']).toBeUndefined();
    const root = await get(request, '/', 'example.com');
    expect(root.headers()['x-middleware-rewrite']).toBeUndefined();
    expect(root.headers()['location']).toBeUndefined();
  });
});

test.describe('keep-alive endpoint', () => {
  const path = '/api/cron/keepalive';

  test('no secret, wrong secret and a non-Bearer header are all 401', async ({ request }) => {
    expect((await request.get(path)).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: 'Bearer wrong' } })).status()).toBe(401);
    expect((await request.get(path, { headers: { authorization: process.env.CRON_SECRET! } })).status()).toBe(401);
  });

  test('the right secret runs the query and returns 200', async ({ request }) => {
    expect(process.env.CRON_SECRET, 'CRON_SECRET must be set (.env.local)').toBeTruthy();
    const res = await request.get(path, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
