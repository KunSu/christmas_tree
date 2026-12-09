import { expect, test } from '@playwright/test';
import { createServerClient } from '@supabase/ssr';
import { exchangeCode, signInCallback, type SignInRecord } from '../src/owner/signInCallback';

/**
 * The sign-in callback (src/app/auth/callback/route.ts) records each result.
 * A real Google round trip cannot run in a test, so the success path runs
 * here: the real @supabase/ssr client, its PKCE verifier cookie made by the
 * real sign-in start, and only Supabase's token endpoint answered in place.
 * The failure paths also run over HTTP against the test server
 * (e2e/sign-in.spec.ts).
 */

const SUPABASE_URL = 'https://abcdefghijklmnop.supabase.co';
const USER = '3f2c1d0e-4b5a-4c6d-8e7f-0123456789ab';
const VID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ORIGIN = 'https://tree.example';

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const accessToken = () =>
  `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: USER, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;

/** A Supabase client like the route's, whose token endpoint answers `token`; the PKCE verifier already in its cookies. */
async function signingIn(token: () => Response) {
  const jar = new Map<string, string>();
  const tokenCalls: string[] = [];
  const supabase = createServerClient(SUPABASE_URL, 'sb_publishable_test', {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
    global: {
      fetch: async (input) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.pathname !== '/auth/v1/token') throw new Error(`unexpected request to ${url.pathname}`);
        tokenCalls.push(url.searchParams.get('grant_type') ?? '');
        return token();
      },
    },
  });
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${ORIGIN}/auth/callback`, skipBrowserRedirect: true },
  });
  if (error) throw error;
  return { supabase, jar, tokenCalls };
}

const session = () =>
  Response.json({
    access_token: accessToken(),
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'refresh-token',
    user: { id: USER, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  });

function recorder() {
  const records: SignInRecord[] = [];
  return { records, record: (...args: SignInRecord) => void records.push(args) };
}

test('a successful sign-in records ok with the new session\'s user id and goes on to /start', async () => {
  const { supabase, jar, tokenCalls } = await signingIn(session);
  const { records, record } = recorder();
  const to = await signInCallback(
    { origin: ORIGIN, code: 'one-time-code', visitorCookie: VID.toUpperCase() },
    { exchange: (code) => exchangeCode(supabase, code), record },
  );
  expect(to).toBe(`${ORIGIN}/start`);
  expect(tokenCalls).toEqual(['pkce']);
  expect([...jar.keys()].some((name) => name.includes('auth-token') && !name.includes('code-verifier'))).toBe(true);
  expect(records).toEqual([['auth_result', { result: 'ok' }, { visitorId: VID, userId: USER }]]);
});

test('a code Supabase refuses records failed, with no user, and goes back to the landing page', async () => {
  const { supabase } = await signingIn(() =>
    Response.json({ code: 400, error_code: 'flow_state_not_found', msg: 'invalid flow state' }, { status: 400 }),
  );
  const { records, record } = recorder();
  const to = await signInCallback(
    { origin: ORIGIN, code: 'bad-code', visitorCookie: VID },
    { exchange: (code) => exchangeCode(supabase, code), record },
  );
  expect(to).toBe(`${ORIGIN}/?signin=failed`);
  expect(records).toEqual([['auth_result', { result: 'failed' }, { visitorId: VID, userId: null }]]);
});

test('no code (cancelled at Google) records failed without trying an exchange', async () => {
  const { records, record } = recorder();
  let exchanged = false;
  const to = await signInCallback(
    { origin: ORIGIN, code: null, visitorCookie: undefined },
    {
      exchange: async () => {
        exchanged = true;
        return { ok: true, userId: USER };
      },
      record,
    },
  );
  expect(to).toBe(`${ORIGIN}/?signin=failed`);
  expect(exchanged).toBe(false);
  expect(records).toEqual([['auth_result', { result: 'failed' }, { visitorId: null, userId: null }]]);
});

test('a made-up Visitor ID cookie is not passed on', async () => {
  const { records, record } = recorder();
  await signInCallback({ origin: ORIGIN, code: null, visitorCookie: 'not-a-uuid' }, { exchange: async () => ({ ok: false }), record });
  expect(records[0][2]).toEqual({ visitorId: null, userId: null });
});

test('the redirect does not wait for the write: it is handed off once (to after() in the route)', async () => {
  const handedOff: SignInRecord[] = [];
  const to = await signInCallback(
    { origin: ORIGIN, code: 'c', visitorCookie: VID },
    {
      exchange: async () => ({ ok: true, userId: USER }),
      // A write that never finishes: awaiting it would hang this test.
      record: (...args) => {
        handedOff.push(args);
        return new Promise<void>(() => {});
      },
    },
  );
  expect(to).toBe(`${ORIGIN}/start`);
  expect(handedOff).toEqual([['auth_result', { result: 'ok' }, { visitorId: VID, userId: USER }]]);
});

test('an exchange that throws is recorded as failed and still throws, as before', async () => {
  const { records, record } = recorder();
  await expect(
    signInCallback(
      { origin: ORIGIN, code: 'c', visitorCookie: VID },
      {
        exchange: async () => {
          throw new Error('auth down');
        },
        record,
      },
    ),
  ).rejects.toThrow('auth down');
  expect(records).toEqual([['auth_result', { result: 'failed' }, { visitorId: VID, userId: null }]]);
});
