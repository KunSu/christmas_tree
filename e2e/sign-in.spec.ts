import { randomUUID } from 'node:crypto';
import { loadEnvConfig } from '@next/env';
import { expect, test } from '@playwright/test';
import { createServerClient } from '@supabase/ssr';
import { capturedEvents, capturedWrites } from './support/events';

/**
 * The sign-in callback over HTTP: each result is recorded once, on the
 * server, with the browser's Visitor ID, and the redirect is as before. The
 * test server captures the write instead of sending it
 * (e2e/fixtures/events.ts). A successful Google round trip cannot be driven
 * from a test (Supabase gives a PKCE code only after Google or an e-mail), so
 * success runs in e2e/sign-in-callback.unit.spec.ts with the real Supabase
 * client; here Supabase itself refuses a made-up code.
 */

loadEnvConfig(process.cwd());

/** The PKCE verifier cookie the real sign-in start leaves (no request is made), as the browser would send it back. */
async function verifierCookies(origin: string) {
  const jar = new Map<string, string>();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${origin}/auth/callback`, skipBrowserRedirect: true },
  });
  if (error) throw error;
  return [...jar].map(([name, value]) => `${name}=${value}`);
}

const authResults = async (vid: string) => (await capturedEvents(vid)).filter((e) => e.name === 'auth_result');

test('a code Supabase refuses is recorded once as a failed sign-in and goes back to the landing page', async ({ request, baseURL }) => {
  const vid = randomUUID();
  const res = await request.get('/auth/callback?code=made-up-code', {
    headers: { cookie: [`vid=${vid}`, ...(await verifierCookies(baseURL!))].join('; ') },
    maxRedirects: 0,
  });
  expect(res.status()).toBe(307);
  expect(res.headers().location).toBe(`${baseURL}/?signin=failed`);

  // The write is awaited before the redirect: it is there already.
  expect(await capturedWrites(vid)).toHaveLength(1);
  const results = await authResults(vid);
  expect(results).toHaveLength(1);
  expect(results[0]).toMatchObject({
    name: 'auth_result',
    props: { result: 'failed' },
    context: { source: 'server', visitor_id: vid, user_id: null, is_internal: false, is_test: true, env: 'e2e' },
  });
  expect(Object.keys(results[0].props as object)).toEqual(['result']);
});

test('a sign-in cancelled at Google (no code) is recorded once as failed', async ({ request, baseURL }) => {
  const vid = randomUUID();
  const res = await request.get('/auth/callback?error=access_denied', { headers: { cookie: `vid=${vid}` }, maxRedirects: 0 });
  expect(res.headers().location).toBe(`${baseURL}/?signin=failed`);
  const results = await authResults(vid);
  expect(results).toHaveLength(1);
  expect(results[0]).toMatchObject({ props: { result: 'failed' }, context: { visitor_id: vid, user_id: null } });
});
