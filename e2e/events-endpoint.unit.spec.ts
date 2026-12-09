import { loadEnvConfig } from '@next/env';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { DASHBOARD_OWNER_ID, assertFixtureServer, cookieHeader, dashboardOwnerSession } from './support/dashboard';
import { capturedAnonymousBrowserWrites, capturedWrites, turnAwayNext, type CapturedWrite } from './support/events';
import { TREE_A_HOST } from './support/hosts';

// `POST /api/sync` over HTTP against the local fixture build, which acts as
// Production for Events and captures every write instead of sending it
// (e2e/fixtures/events.ts). Each test uses its own Visitor ID and reads only
// the writes made for it. ("Outside Production writes nothing" is shown on
// the decision module itself: e2e/events-sync.unit.spec.ts.)
loadEnvConfig(process.cwd());

const MAIN = 'minionai-christmas-tree.vercel.app';
const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const BOT_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
const LANDING = { events: [{ name: 'page_view', props: { page: 'landing', signed_in: false } }] };

test.beforeAll(assertFixtureServer);

function post(
  request: APIRequestContext,
  vid: string,
  data: unknown,
  { host = MAIN, headers = {}, cookies = '' }: { host?: string; headers?: Record<string, string>; cookies?: string } = {},
) {
  return request.post('/api/sync', {
    headers: {
      host,
      origin: `https://${host}`,
      'sec-fetch-site': 'same-origin',
      'user-agent': DESKTOP_UA,
      'content-type': 'application/json',
      cookie: [`vid=${vid}`, cookies].filter(Boolean).join('; '),
      ...headers,
    },
    data: typeof data === 'string' ? data : JSON.stringify(data),
    maxRedirects: 0,
  });
}

test('a well-formed batch is answered 204 and written once with the server-side tags', async ({ request }) => {
  const vid = crypto.randomUUID();
  const res = await post(request, vid, LANDING);
  expect(res.status()).toBe(204);
  expect(await res.text()).toBe('');
  const writes = await capturedWrites(vid);
  expect(writes).toHaveLength(1);
  expect(writes[0].events).toEqual(LANDING.events);
  expect(writes[0].context).toEqual({
    source: 'browser',
    visitor_id: vid,
    user_id: null,
    env: 'e2e',
    domain_kind: 'main',
    device: 'desktop',
    is_bot: false,
    is_internal: false,
    is_test: true,
  });
  // christmas_tree.log_event with the secret key.
  expect(writes[0].schema).toBe('christmas_tree');
  expect(writes[0].secretKey).toBe(true);
});

test('a Dedicated domain, a phone and a bot are tagged', async ({ request }) => {
  const dedicated = crypto.randomUUID();
  expect((await post(request, dedicated, LANDING, { host: TREE_A_HOST })).status()).toBe(204);
  expect((await capturedWrites(dedicated))[0].context).toMatchObject({ domain_kind: 'dedicated' });

  const phone = crypto.randomUUID();
  await post(request, phone, LANDING, { headers: { 'user-agent': PHONE_UA } });
  expect((await capturedWrites(phone))[0].context).toMatchObject({ device: 'mobile', is_bot: false });

  const bot = crypto.randomUUID();
  await post(request, bot, LANDING, { headers: { 'user-agent': BOT_UA } });
  expect((await capturedWrites(bot))[0].context).toMatchObject({ is_bot: true });
});

test('the signed-in Internal account comes from the verified session and is tagged internal', async ({ request }) => {
  const vid = crypto.randomUUID();
  const session = cookieHeader(await dashboardOwnerSession());
  expect((await post(request, vid, LANDING, { cookies: session })).status()).toBe(204);
  expect((await capturedWrites(vid))[0].context).toMatchObject({ user_id: DASHBOARD_OWNER_ID, is_internal: true });
});

test('a batch without a valid Visitor ID cookie is answered 204 and dropped', async ({ request }) => {
  const marker = crypto.randomUUID();
  const data = { events: [{ name: 'page_view', props: { page: 'landing', marker } }] };
  const hasMarker = (w: CapturedWrite) => w.events.some((e) => e.props?.marker === marker);
  for (const cookie of ['', 'vid=not-a-uuid']) {
    const res = await request.post('/api/sync', {
      headers: {
        host: MAIN,
        origin: `https://${MAIN}`,
        'sec-fetch-site': 'same-origin',
        'user-agent': DESKTOP_UA,
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      data: JSON.stringify(data),
      maxRedirects: 0,
    });
    expect(res.status()).toBe(204);
    expect(await res.text()).toBe('');
  }
  expect((await capturedAnonymousBrowserWrites()).filter(hasMarker)).toEqual([]);
});

test('a user id in the body is never taken', async ({ request }) => {
  const vid = crypto.randomUUID();
  await post(request, vid, { user_id: DASHBOARD_OWNER_ID, events: [{ name: 'page_view', user_id: DASHBOARD_OWNER_ID }] });
  const [write] = await capturedWrites(vid);
  expect(write.context).toMatchObject({ user_id: null, is_internal: false });
  expect(write.events).toEqual([{ name: 'page_view' }]);
});

for (const [why, data] of [
  ['not JSON', '{"events":'],
  ['an empty batch', { events: [] }],
  ['51 Events', { events: Array.from({ length: 51 }, () => ({ name: 'page_view' })) }],
  ['a prop that is an object', { events: [{ name: 'page_view', props: { page: { a: 1 } } }] }],
  ['a body over 32 KB', { events: [{ name: 'page_view', props: { page: 'x'.repeat(33 * 1024) } }] }],
] as const) {
  test(`${why} is refused with 400 and nothing is written`, async ({ request }) => {
    const vid = crypto.randomUUID();
    expect((await post(request, vid, data)).status()).toBe(400);
    expect(await capturedWrites(vid)).toEqual([]);
  });
}

test('another site, a prefetch, GET and HEAD write nothing', async ({ request }) => {
  const vid = crypto.randomUUID();
  expect((await post(request, vid, LANDING, { headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } })).status()).toBe(403);
  expect((await post(request, vid, LANDING, { headers: { 'sec-purpose': 'prefetch' } })).status()).toBe(204);
  for (const method of ['GET', 'HEAD'] as const) {
    const res = await request.fetch('/api/sync', { method, headers: { host: MAIN, cookie: `vid=${vid}` }, maxRedirects: 0 });
    expect(res.status()).toBe(405);
  }
  expect(await capturedWrites(vid)).toEqual([]);
});

for (const reason of ['too_frequent', 'server_busy'] as const) {
  test(`a turned-away batch (${reason}) is answered 429 with its reason and retry hint, and nothing about Trees`, async ({ request }) => {
    const vid = crypto.randomUUID();
    await turnAwayNext(vid, reason, 17);
    const res = await post(request, vid, { events: [{ name: 'tree_view', slug: 'e2e-secret-slug' }] });
    expect(res.status()).toBe(429);
    expect(res.headers()['retry-after']).toBe('17');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ reason, retry_after: 17 });
    expect(text).not.toContain('e2e-secret-slug');
    // Only that one write was turned away.
    expect((await post(request, vid, LANDING)).status()).toBe(204);
  });
}
