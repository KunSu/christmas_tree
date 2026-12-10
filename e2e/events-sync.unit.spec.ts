import { expect, test } from '@playwright/test';
import { handleSync, parseBatch, type SyncDeps } from '../src/events/sync';

/**
 * The endpoint's decisions (src/events/sync.ts), driven directly: what it
 * refuses, what it adds on the server, what it answers, and that outside
 * Production nothing is written. No server, no database.
 */

const body = (value: unknown) => JSON.stringify(value);
const VID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const USER = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const TREE = 'a5f2f3a5-0000-4000-8000-000000000001';

test.describe('parseBatch: the body', () => {
  test('a well-formed batch is kept as sent', () => {
    const parsed = parseBatch(
      body({ events: [{ name: 'page_view', props: { page: 'landing', signed_in: false } }, { name: 'tree_view', slug: 'abc', tree_id: TREE }] }),
    );
    expect(parsed).toEqual({
      ok: true,
      events: [
        { name: 'page_view', props: { page: 'landing', signed_in: false } },
        { name: 'tree_view', slug: 'abc', tree_id: TREE },
      ],
    });
  });

  for (const [why, raw] of [
    ['not JSON', '{"events": ['],
    ['not an object', body([{ name: 'page_view' }])],
    ['no events', body({})],
    ['events not an array', body({ events: { name: 'page_view' } })],
    ['an empty batch', body({ events: [] })],
    ['more than 50 events', body({ events: Array.from({ length: 51 }, () => ({ name: 'page_view' })) })],
    ['an event that is not an object', body({ events: ['page_view'] })],
    ['a name missing', body({ events: [{ props: {} }] })],
    ['a name not a string', body({ events: [{ name: 7 }] })],
    ['a name too long', body({ events: [{ name: 'x'.repeat(41) }] })],
    ['a name with odd characters', body({ events: [{ name: 'page view<script>' }] })],
    ['props not an object', body({ events: [{ name: 'page_view', props: ['landing'] }] })],
    ['a prop value that is an object', body({ events: [{ name: 'page_view', props: { page: { x: 1 } } }] })],
    ['a prop value that is null', body({ events: [{ name: 'page_view', props: { page: null } }] })],
    ['a prop number that is not finite', '{"events":[{"name":"scene_load","props":{"ms":1e999}}]}'],
    ['a slug not a string', body({ events: [{ name: 'tree_view', slug: 12 }] })],
    ['a slug over 100 characters', body({ events: [{ name: 'tree_view', slug: 's'.repeat(101) }] })],
    ['a tree_id that is not a uuid', body({ events: [{ name: 'copy_link', tree_id: 'tree-1' }] })],
    ['a body over 32 KB', body({ events: [{ name: 'page_view', props: { page: 'x'.repeat(33 * 1024) } }] })],
  ] as const) {
    test(`refuses ${why}`, () => {
      expect(parseBatch(raw)).toEqual({ ok: false });
    });
  }

  test('keys other than name, props, slug and tree_id are left out', () => {
    expect(parseBatch(body({ events: [{ name: 'page_view', user_id: USER, visitor_id: VID }] }))).toEqual({
      ok: true,
      events: [{ name: 'page_view' }],
    });
  });

  test('exactly 50 events and a slug of 100 characters are fine', () => {
    const parsed = parseBatch(body({ events: Array.from({ length: 50 }, () => ({ name: 'tree_view', slug: 's'.repeat(100) })) }));
    expect(parsed.ok && parsed.events.length).toBe(50);
  });
});

// ------------------------------------------------------------- handleSync

type Write = { events: unknown[]; context: Record<string, unknown> };

const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const BOT_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

function request(
  init: { method?: string; headers?: Record<string, string>; body?: string; host?: string } = {},
): Request {
  const host = init.host ?? 'minionai-christmas-tree.vercel.app';
  return new Request(`https://${host}/api/sync`, {
    method: init.method ?? 'POST',
    headers: { host, origin: `https://${host}`, 'user-agent': BROWSER_UA, 'content-type': 'application/json', ...init.headers },
    body: init.method === 'GET' || init.method === 'HEAD' ? undefined : (init.body ?? body({ events: [{ name: 'page_view', props: { page: 'landing' } }] })),
  });
}

function deps(over: Partial<SyncDeps> = {}) {
  const writes: Write[] = [];
  const d: SyncDeps = {
    mode: 'production',
    visitorId: () => VID,
    userId: async () => undefined,
    ownerIds: [],
    treeHosts: { 'tree-a.example.test': 'slug-a' },
    write: async (events, context) => {
      writes.push({ events, context: context as unknown as Record<string, unknown> });
      return { ok: true, accepted: events.length };
    },
    ...over,
  };
  return { deps: d, writes };
}

test.describe('handleSync: who gets in', () => {
  test('a well-formed batch is written and answered 204 with no body', async () => {
    const { deps: d, writes } = deps();
    const res = await handleSync(request(), d);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(writes).toHaveLength(1);
    expect(writes[0].events).toEqual([{ name: 'page_view', props: { page: 'landing' } }]);
  });

  test('a bad body is answered 400 and nothing is written', async () => {
    const { deps: d, writes } = deps();
    const res = await handleSync(request({ body: '{"events":[]}' }), d);
    expect(res.status).toBe(400);
    expect(writes).toHaveLength(0);
  });

  test('outside Production a good batch is answered 204 and nothing is written', async () => {
    const { deps: d, writes } = deps({ mode: 'off' });
    const res = await handleSync(request(), d);
    expect(res.status).toBe(204);
    expect(writes).toHaveLength(0);
  });

  test('outside Production a bad body is still refused, so a client bug shows up before release', async () => {
    const { deps: d, writes } = deps({ mode: 'off' });
    expect((await handleSync(request({ body: 'nope' }), d)).status).toBe(400);
    expect(writes).toHaveLength(0);
  });

  for (const [why, headers] of [
    ['a cross-site Sec-Fetch-Site', { 'sec-fetch-site': 'cross-site' }],
    ['a same-site (other subdomain) Sec-Fetch-Site', { 'sec-fetch-site': 'same-site' }],
    ['an Origin of another site', { origin: 'https://evil.example' }],
    ['an Origin of the same host on another scheme-less form', { origin: 'null' }],
  ] as const) {
    test(`${why} is refused (403) and nothing is written`, async () => {
      const { deps: d, writes } = deps();
      const res = await handleSync(request({ headers }), d);
      expect(res.status).toBe(403);
      expect(writes).toHaveLength(0);
    });
  }

  test('a request with neither Origin nor Sec-Fetch-Site is refused', async () => {
    const { deps: d, writes } = deps();
    const req = request();
    const bare = new Request(req.url, { method: 'POST', headers: { host: 'minionai-christmas-tree.vercel.app' }, body: await req.text() });
    expect((await handleSync(bare, d)).status).toBe(403);
    expect(writes).toHaveLength(0);
  });

  test('same-origin Sec-Fetch-Site alone is enough', async () => {
    const { deps: d, writes } = deps();
    const req = request();
    const sameOrigin = new Request(req.url, {
      method: 'POST',
      headers: { host: 'minionai-christmas-tree.vercel.app', 'sec-fetch-site': 'same-origin' },
      body: await req.text(),
    });
    expect((await handleSync(sameOrigin, d)).status).toBe(204);
    expect(writes).toHaveLength(1);
  });

  for (const headers of [{ purpose: 'prefetch' }, { 'sec-purpose': 'prefetch' }, { 'sec-purpose': 'prefetch;prerender' }] as Record<string, string>[]) {
    test(`a prefetch (${JSON.stringify(headers)}) writes nothing`, async () => {
      const { deps: d, writes } = deps();
      const res = await handleSync(request({ headers }), d);
      expect(res.status).toBe(204);
      expect(writes).toHaveLength(0);
    });
  }

  for (const method of ['GET', 'HEAD', 'PUT']) {
    test(`${method} writes nothing`, async () => {
      const { deps: d, writes } = deps();
      const res = await handleSync(request({ method }), d);
      expect(res.status).toBe(405);
      expect(writes).toHaveLength(0);
    });
  }
});

test.describe('handleSync: what the server adds', () => {
  const contextOf = async (over: Partial<SyncDeps>, init: Parameters<typeof request>[0] = {}) => {
    const { deps: d, writes } = deps(over);
    await handleSync(request(init), d);
    expect(writes).toHaveLength(1);
    return writes[0].context;
  };

  test('an anonymous desktop visitor on the main domain in Production', async () => {
    expect(await contextOf({})).toEqual({
      source: 'browser',
      visitor_id: VID,
      user_id: null,
      env: 'production',
      domain_kind: 'main',
      device: 'desktop',
      is_bot: false,
      is_internal: false,
      is_test: false,
    });
  });

  test('the E2E server acting as Production tags its Events as tests', async () => {
    expect(await contextOf({ mode: 'e2e' })).toMatchObject({ env: 'e2e', is_test: true });
  });

  test('a Dedicated domain is tagged dedicated', async () => {
    expect(await contextOf({}, { host: 'tree-a.example.test' })).toMatchObject({ domain_kind: 'dedicated' });
  });

  test('a phone is mobile', async () => {
    expect(await contextOf({}, { headers: { 'user-agent': PHONE_UA } })).toMatchObject({ device: 'mobile', is_bot: false });
  });

  for (const ua of [BOT_UA, 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'WhatsApp/2.23.20.0', 'Googlebot/2.1', 'curl/8.4.0']) {
    test(`a bot is tagged: ${ua.slice(0, 24)}`, async () => {
      expect(await contextOf({}, { headers: { 'user-agent': ua } })).toMatchObject({ is_bot: true });
    });
  }

  test('no user agent: tagged bot, device unknown', async () => {
    const { deps: d, writes } = deps();
    const req = request();
    const headers = new Headers(req.headers);
    headers.delete('user-agent');
    await handleSync(new Request(req.url, { method: 'POST', headers, body: await req.text() }), d);
    expect(writes[0].context).toMatchObject({ is_bot: true, device: null });
  });

  test('no valid Visitor ID cookie: answered 204, nothing written, the session not read', async () => {
    let read = 0;
    const { deps: d, writes } = deps({ visitorId: () => null, userId: async () => (read++, USER) });
    const res = await handleSync(request(), d);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(writes).toEqual([]);
    expect(read).toBe(0);
  });

  test('no valid Visitor ID cookie and a bad body: still 400', async () => {
    const { deps: d, writes } = deps({ visitorId: () => null });
    expect((await handleSync(request({ body: 'nope' }), d)).status).toBe(400);
    expect(writes).toEqual([]);
  });

  test('a signed-in owner: user_id from the verified session, not internal', async () => {
    expect(await contextOf({ userId: async () => USER, ownerIds: ['00000000-0000-4000-8000-00000000da5b'] })).toMatchObject({
      user_id: USER,
      is_internal: false,
    });
  });

  test('an Internal account (on the Dashboard allowlist) is tagged internal', async () => {
    expect(await contextOf({ userId: async () => USER, ownerIds: [USER] })).toMatchObject({ user_id: USER, is_internal: true });
  });

  test('a user_id or visitor_id in the body is never taken', async () => {
    const { deps: d, writes } = deps();
    const other = '11111111-2222-4333-8444-555555555555';
    await handleSync(request({ body: body({ user_id: USER, visitor_id: other, events: [{ name: 'page_view' }] }) }), d);
    expect(writes[0].context).toMatchObject({ user_id: null, visitor_id: VID });
  });

  test('the session is not read for a bad body', async () => {
    let read = 0;
    const { deps: d } = deps({ userId: async () => (read++, USER) });
    await handleSync(request({ body: 'nope' }), d);
    expect(read).toBe(0);
  });
});

test.describe('handleSync: turned-away answers', () => {
  for (const reason of ['too_frequent', 'server_busy'] as const) {
    test(`${reason}: 429 with the reason, the retry hint and a Retry-After header`, async () => {
      const { deps: d } = deps({ write: async () => ({ ok: false, reason, retry_after: 17 }) });
      const res = await handleSync(request({ body: body({ events: [{ name: 'tree_view', slug: 'secret-slug' }] }) }), d);
      expect(res.status).toBe(429);
      expect(res.headers.get('retry-after')).toBe('17');
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ reason, retry_after: 17 });
      expect(text).not.toContain('secret-slug');
    });
  }

  test('a write that fails is answered 503 so the browser tries again, with nothing about the batch', async () => {
    const { deps: d } = deps({
      write: async () => {
        throw new Error('db down');
      },
    });
    const res = await handleSync(request(), d);
    expect(res.status).toBe(503);
    expect(await res.text()).toBe('');
  });
});
