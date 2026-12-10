import { loadEnvConfig } from '@next/env';
import { expect, test, type APIResponse } from '@playwright/test';
import { NextRequest } from 'next/server';
import { proxy } from '../src/proxy';
import { OLD_HOST, TEST_SERVER_HOSTS_ENV, TREE_A_HOST } from './support/hosts';

// The Visitor ID cookie (`vid`), set by src/proxy.ts. First against the
// local production server (which acts as Production for Events, see
// playwright.config.ts), then by calling the proxy directly with the
// environment set per test, which is how "not outside Production" is shown.
loadEnvConfig(process.cwd());

const MAIN = 'minionai-christmas-tree.vercel.app';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const OTHER_VID = '0f8fad5b-d9cb-469f-a165-70867728950e';

/** Every `vid` Set-Cookie line of an answer. */
const vidLines = (lines: string[]) => lines.filter((line) => /^vid=/i.test(line));
const httpVidLines = (res: APIResponse) => vidLines(res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value));
const proxyVidLines = (res: Response) => vidLines(res.headers.getSetCookie());

/** Exactly the attributes the contract names: random UUID, HttpOnly, Secure, SameSite=Lax, path /, 400 days, no Domain. */
function expectVisitorCookie(line: string) {
  const [pair, ...attrs] = line.split(';').map((part) => part.trim());
  const value = pair.slice('vid='.length);
  expect(value).toMatch(UUID);
  // Next writes Expires next to Max-Age (for old browsers): the same 400 days.
  const expires = attrs.find((a) => /^expires=/i.test(a));
  if (expires) {
    const days = (Date.parse(expires.slice('expires='.length)) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(399.9);
    expect(days).toBeLessThan(400.1);
  }
  const rest = attrs.filter((a) => a !== expires).map((a) => a.toLowerCase());
  expect(rest.sort()).toEqual(['httponly', 'max-age=34560000', 'path=/', 'samesite=lax', 'secure']);
  return value;
}

test.describe('Visitor ID cookie over HTTP', () => {
  const get = (request: import('@playwright/test').APIRequestContext, path: string, host: string, cookie?: string) =>
    request.get(path, { headers: { host, ...(cookie ? { cookie } : {}) }, maxRedirects: 0 });

  test('the main domain gives a first visit one cookie, then none while it is kept', async ({ request }) => {
    const first = httpVidLines(await get(request, '/', MAIN));
    expect(first).toHaveLength(1);
    const vid = expectVisitorCookie(first[0]);
    expect(httpVidLines(await get(request, '/privacy', MAIN, `vid=${vid}`))).toHaveLength(0);
  });

  test('every first visit gets its own id', async ({ request }) => {
    const a = expectVisitorCookie(httpVidLines(await get(request, '/privacy', MAIN))[0]);
    const b = expectVisitorCookie(httpVidLines(await get(request, '/privacy', MAIN))[0]);
    expect(a).not.toBe(b);
  });

  test('a Dedicated domain gives its own cookie, at its root and on its tree pages', async ({ request }) => {
    expectVisitorCookie(httpVidLines(await get(request, '/', TREE_A_HOST))[0]);
    expectVisitorCookie(httpVidLines(await get(request, '/t/e2edeleted', TREE_A_HOST))[0]);
    expect(httpVidLines(await get(request, '/', TREE_A_HOST, `vid=${OTHER_VID}`))).toHaveLength(0);
  });

  test('a value that is not a Visitor ID is replaced', async ({ request }) => {
    const lines = httpVidLines(await get(request, '/privacy', MAIN, 'vid=not-a-uuid'));
    expect(lines).toHaveLength(1);
    expectVisitorCookie(lines[0]);
  });

  test('files and the endpoint never set it', async ({ request }) => {
    expect(httpVidLines(await get(request, '/favicon.ico', MAIN))).toHaveLength(0);
    expect(httpVidLines(await get(request, '/file.svg', MAIN))).toHaveLength(0);
    const sync = await request.post('/api/sync', {
      headers: { host: MAIN, origin: `https://${MAIN}`, 'content-type': 'application/json' },
      data: { events: [{ name: 'page_view', props: { page: 'landing' } }] },
    });
    expect(httpVidLines(sync)).toHaveLength(0);
  });
});

// ------------------------------------------------- the proxy, called directly

test.describe('Visitor ID cookie from the proxy', () => {
  test.describe.configure({ mode: 'serial' });

  const NAMES = ['VERCEL_ENV', 'E2E_FIXTURES', 'E2E_EVENTS_AS_PRODUCTION', 'TREE_HOSTS', 'LEGACY_HOSTS', 'LEGACY_REDIRECT_TARGET'] as const;
  const saved: Partial<Record<(typeof NAMES)[number], string>> = {};
  test.beforeEach(() => {
    for (const name of NAMES) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    Object.assign(process.env, TEST_SERVER_HOSTS_ENV);
  });
  test.afterEach(() => {
    for (const name of NAMES) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  const run = (host: string, path: string, init: { method?: string; cookie?: string } = {}) =>
    proxy(
      new NextRequest(`https://${host}${path}`, {
        method: init.method ?? 'GET',
        headers: { host, ...(init.cookie ? { cookie: init.cookie } : {}) },
      }),
    );

  test('outside Production no page sets it, on any domain', async () => {
    for (const env of [{}, { VERCEL_ENV: 'preview' }, { VERCEL_ENV: 'development' }, { E2E_EVENTS_AS_PRODUCTION: '1' }]) {
      for (const name of NAMES.slice(0, 3)) delete process.env[name];
      Object.assign(process.env, env);
      for (const [host, path] of [[MAIN, '/'], [MAIN, '/privacy'], [TREE_A_HOST, '/'], [TREE_A_HOST, '/t/x']] as const) {
        expect(proxyVidLines(await run(host, path)), `${JSON.stringify(env)} ${host}${path}`).toHaveLength(0);
      }
    }
  });

  test('in Production pages set it on the main and a Dedicated domain', async () => {
    process.env.VERCEL_ENV = 'production';
    for (const [host, path] of [[MAIN, '/'], [MAIN, '/privacy'], [MAIN, '/t/some-tree'], [MAIN, '/start'], [MAIN, '/dashboard'], [TREE_A_HOST, '/'], [TREE_A_HOST, '/t/x']] as const) {
      const lines = proxyVidLines(await run(host, path));
      expect(lines, `${host}${path}`).toHaveLength(1);
      expectVisitorCookie(lines[0]);
    }
  });

  test('in Production nothing else sets it: files, API calls, redirects away', async () => {
    process.env.VERCEL_ENV = 'production';
    for (const [host, path] of [
      [MAIN, '/_next/static/chunks/app.js'],
      [MAIN, '/assets/photo.webp'],
      [MAIN, '/favicon.ico'],
      [MAIN, '/file.svg'],
      [MAIN, '/api/sync'],
      [MAIN, '/api/cron/keepalive'],
      [MAIN, '/legacy'],
      [TREE_A_HOST, '/_next/static/chunks/app.js'],
      [TREE_A_HOST, '/api/sync'],
      [TREE_A_HOST, '/start'],
      [OLD_HOST, '/'],
    ] as const) {
      expect(proxyVidLines(await run(host, path)), `${host}${path}`).toHaveLength(0);
    }
  });

  test('in Production the page check reads the path as Next does: %xx decoded, any case', async () => {
    process.env.VERCEL_ENV = 'production';
    for (const [host, path] of [
      [MAIN, '/%61pi/sync'],
      [MAIN, '/API/sync'],
      [MAIN, '/Api/Cron/keepalive'],
      [MAIN, '/%5Fnext/static/chunks/app.js'],
      [MAIN, '/_NEXT/static/chunks/app.js'],
      [MAIN, '/%41ssets/photo.webp'],
      [MAIN, '/file%2Esvg'],
      [MAIN, '/FAVICON.ICO'],
      [MAIN, '/%zz'],
      [TREE_A_HOST, '/%61pi/sync'],
    ] as const) {
      expect(proxyVidLines(await run(host, path)), `${host}${path}`).toHaveLength(0);
    }
    for (const [host, path] of [[MAIN, '/%70rivacy'], [MAIN, '/t/%61bc'], [TREE_A_HOST, '/t/%78']] as const) {
      expect(proxyVidLines(await run(host, path)), `${host}${path}`).toHaveLength(1);
    }
  });

  test('in Production a kept Visitor ID is left alone; a bad one is replaced', async () => {
    process.env.VERCEL_ENV = 'production';
    expect(proxyVidLines(await run(MAIN, '/', { cookie: `vid=${OTHER_VID}` }))).toHaveLength(0);
    expect(proxyVidLines(await run(MAIN, '/', { cookie: 'vid=1234' }))).toHaveLength(1);
  });

  test('the routing still answers as before with the cookie on', async () => {
    process.env.VERCEL_ENV = 'production';
    const root = await run(TREE_A_HOST, '/');
    expect(new URL(root.headers.get('x-middleware-rewrite')!).pathname).toBe('/t/slug-a');
    const signIn = await run(TREE_A_HOST, '/start');
    expect(signIn.status).toBe(307);
    expect(signIn.headers.get('location')).toBe(`https://${MAIN}/start`);
  });

  test('the fixture build acts as Production only with its opt-in', async () => {
    process.env.E2E_FIXTURES = '1';
    expect(proxyVidLines(await run(MAIN, '/'))).toHaveLength(0);
    process.env.E2E_EVENTS_AS_PRODUCTION = '1';
    expect(proxyVidLines(await run(MAIN, '/'))).toHaveLength(1);
  });
});
