import { expect, test } from '@playwright/test';
import { eventsMode } from '../src/events/mode';
import type { EventContext } from '../src/events/sync';
import { logEvents } from '../src/events/write';
import { EVENTS_FETCH_KEY, eventsFetch, registerEventsFetch } from '../src/events/writerSeam';

/**
 * The write call itself (src/events/write.ts): one `christmas_tree.log_event`
 * RPC with the secret key, through the seam that keeps a fixture build off
 * the real database. Driven with a fake fetch; nothing leaves the process.
 */

const CONTEXT: EventContext = {
  source: 'browser',
  visitor_id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  user_id: null,
  env: 'production',
  domain_kind: 'main',
  device: 'desktop',
  is_bot: false,
  is_internal: false,
  is_test: false,
};
const EVENTS = [{ name: 'page_view', props: { page: 'landing', signed_in: false } }];
const CONFIG = { url: 'https://project.supabase.co', secretKey: 'sb_secret_test' };

type Seen = { url: string; method: string; headers: Headers; body: unknown };

function fakeFetch(answer: unknown, status = 200) {
  const seen: Seen[] = [];
  const impl: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    seen.push({ url: request.url, method: request.method, headers: request.headers, body: JSON.parse(await request.text()) });
    return new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } });
  };
  return { impl, seen };
}

test.describe('logEvents', () => {
  test('calls christmas_tree.log_event once with the secret key, the batch and the context', async () => {
    const { impl, seen } = fakeFetch({ ok: true, accepted: 1 });
    const answer = await logEvents(EVENTS, CONTEXT, { ...CONFIG, fetch: impl });
    expect(answer).toEqual({ ok: true, accepted: 1 });
    expect(seen).toHaveLength(1);
    const [call] = seen;
    expect(new URL(call.url).pathname).toBe('/rest/v1/rpc/log_event');
    expect(call.method).toBe('POST');
    expect(call.headers.get('content-profile')).toBe('christmas_tree');
    expect(call.headers.get('apikey')).toBe(CONFIG.secretKey);
    expect(call.body).toEqual({ p_events: EVENTS, p_context: CONTEXT });
  });

  for (const reason of ['server_busy', 'too_frequent'] as const) {
    test(`passes a turned-away answer on: ${reason}`, async () => {
      const { impl } = fakeFetch({ ok: false, reason, retry_after: 42 });
      expect(await logEvents(EVENTS, CONTEXT, { ...CONFIG, fetch: impl })).toEqual({ ok: false, reason, retry_after: 42 });
    });
  }

  test('a database error throws', async () => {
    const { impl } = fakeFetch({ code: 'P0001', message: 'boom' }, 400);
    await expect(logEvents(EVENTS, CONTEXT, { ...CONFIG, fetch: impl })).rejects.toThrow();
  });

  test('an answer of another shape throws', async () => {
    const { impl } = fakeFetch({ ok: false, reason: 'who knows' });
    await expect(logEvents(EVENTS, CONTEXT, { ...CONFIG, fetch: impl })).rejects.toThrow();
  });

  test('without the secret key it throws and sends nothing', async () => {
    const { impl, seen } = fakeFetch({ ok: true, accepted: 1 });
    await expect(logEvents(EVENTS, CONTEXT, { url: CONFIG.url, secretKey: undefined, fetch: impl })).rejects.toThrow();
    expect(seen).toHaveLength(0);
  });
});

test.describe('the writer seam', () => {
  test.afterEach(() => {
    delete (globalThis as Record<symbol, unknown>)[EVENTS_FETCH_KEY];
  });

  test('a normal build uses the normal fetch, whatever is registered', () => {
    registerEventsFetch(fakeFetch({}).impl);
    expect(eventsFetch(false)).toBeUndefined();
  });

  test('a fixture build without the test hook may not write at all', () => {
    expect(eventsFetch(true)).toBeNull();
  });

  test('a fixture build writes only through the registered capture', () => {
    const { impl } = fakeFetch({});
    registerEventsFetch(impl);
    expect(eventsFetch(true)).toBe(impl);
  });

  test('logEvents in a fixture build without the hook throws and sends nothing', async () => {
    let sent = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => (sent++, new Response('{}'));
    try {
      await expect(logEvents(EVENTS, CONTEXT, { ...CONFIG, fetch: eventsFetch(true) })).rejects.toThrow(/fixture build/);
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(sent).toBe(0);
  });
});

test.describe('eventsMode: only Production records', () => {
  for (const [env, mode] of [
    [{ VERCEL_ENV: 'production' }, 'production'],
    [{ VERCEL_ENV: 'preview' }, 'off'],
    [{ VERCEL_ENV: 'development' }, 'off'],
    [{}, 'off'],
    [{ E2E_EVENTS_AS_PRODUCTION: '1' }, 'off'],
    [{ VERCEL_ENV: 'preview', E2E_EVENTS_AS_PRODUCTION: '1' }, 'off'],
    [{ E2E_FIXTURES: '1' }, 'off'],
    [{ E2E_FIXTURES: '1', VERCEL_ENV: 'production' }, 'off'],
    [{ E2E_FIXTURES: '1', E2E_EVENTS_AS_PRODUCTION: '1' }, 'e2e'],
    [{ E2E_FIXTURES: '1', E2E_EVENTS_AS_PRODUCTION: '1', VERCEL_ENV: 'production' }, 'e2e'],
  ] as const) {
    test(`${JSON.stringify(env)} -> ${mode}`, () => {
      expect(eventsMode(env)).toBe(mode);
    });
  }
});
