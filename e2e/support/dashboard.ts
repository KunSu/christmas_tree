import { loadEnvConfig } from '@next/env';
import type { BrowserContext } from '@playwright/test';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import type { DashboardSnapshot, ReadingKey } from '../../src/dashboard/types';
import { DASHBOARD_PROBE_COOKIE, DASHBOARD_READING_FAILURE_COOKIE } from '../fixtures/dashboard';
import { NEW_BASE_URL } from './urls';

loadEnvConfig(process.cwd());
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY!;

/**
 * The one long-lived test account the test server's Dashboard allowlist
 * names. Fixed id and an e-mail without a run id, so the run teardown (which
 * removes `e2e-owner-<run>-…` users only) never deletes it; the test shape
 * (`e2e-…@example.com`) keeps it out of the numbers.
 */
export const DASHBOARD_OWNER_ID = '00000000-0000-4000-8000-00000000da5b';
export const DASHBOARD_OWNER_EMAIL = 'e2e-dashboard-owner@example.com';

/** What playwright.config.ts gives the test server. */
export const DASHBOARD_SERVER_ENV = { DASHBOARD_OWNER_IDS: DASHBOARD_OWNER_ID };

export type SessionCookies = { name: string; value: string }[];

const admin = () => {
  if (!SECRET_KEY) throw new Error('SUPABASE_SECRET_KEY must be set (.env.local) for Dashboard E2E tests');
  return createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
};

/** Creates the account on first use; refuses to sign in as anyone else holding that id. */
async function ensureDashboardOwner() {
  const { data, error } = await admin().auth.admin.getUserById(DASHBOARD_OWNER_ID);
  if (data.user) {
    if (data.user.email !== DASHBOARD_OWNER_EMAIL) throw new Error('the Dashboard test id belongs to another account');
    return;
  }
  if (error && error.status !== 404) throw new Error(`getUserById: ${error.message}`);
  const { error: createError } = await admin().auth.admin.createUser({
    id: DASHBOARD_OWNER_ID,
    email: DASHBOARD_OWNER_EMAIL,
    email_confirm: true,
  });
  if (createError) throw new Error(`createUser: ${createError.message}`);
}

/** A session as @supabase/ssr writes it, from a magic-link token verified on the spot (no e-mail sent). */
async function signInDashboardOwner(): Promise<SessionCookies> {
  await ensureDashboardOwner();
  const { data: link, error: linkError } = await admin().auth.admin.generateLink({ type: 'magiclink', email: DASHBOARD_OWNER_EMAIL });
  if (linkError) throw new Error(`generateLink: ${linkError.message}`);
  const jar = new Map<string, string>();
  const ssr = createServerClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { data, error } = await ssr.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
  if (error || !data.session) throw new Error(`verifyOtp: ${error?.message ?? 'no session'}`);
  return [...jar].map(([name, value]) => ({ name, value }));
}

// One verification per worker: Supabase allows only a few per 5 minutes per IP.
let session: Promise<SessionCookies> | undefined;
export function dashboardOwnerSession(): Promise<SessionCookies> {
  session ??= signInDashboardOwner();
  return session;
}

/**
 * Throws unless the server under test is a fixture build (E2E_FIXTURES=1).
 * Playwright may reuse a server it finds on the port, and an ordinary build's
 * Dashboard reads the real Wish list: no Dashboard request may go out before
 * this passes. Only the fixture hook answers this slug, with the deleted
 * state; any other build has no such tree.
 */
export async function assertFixtureServer() {
  const res = await fetch(`${NEW_BASE_URL}/t/e2edeleted`, { redirect: 'manual' });
  const html = await res.text();
  if (res.status !== 200 || !html.includes('<title>No longer here')) {
    throw new Error(`${NEW_BASE_URL} is not a fixture build (E2E_FIXTURES=1); refusing to open the Dashboard on it`);
  }
}

/** Puts a session into the browser, as if its owner had just signed in. */
export async function signInAs(context: BrowserContext, cookies: SessionCookies) {
  await context.addCookies(cookies.map((c) => ({ ...c, url: NEW_BASE_URL, sameSite: 'Lax' as const })));
}

/** The same session as a `Cookie` request header, for HTTP-level checks. */
export const cookieHeader = (cookies: SessionCookies) => cookies.map((c) => `${c.name}=${c.value}`).join('; ');

/**
 * Words only the Dashboard shows. A refused request's 404 must contain none
 * of them (nor any fixture name).
 */
export const DASHBOARD_WORDS = ['运营看板', '看板导航', '等候名单', '指标定义', '记录接入', '需要你看一眼', '仅本人', 'dashfixture', 'Fixture0', 'Wisher', 'Debug mode', 'debug.example', '示例数据'];

/**
 * A 404 body with the requested address taken out: Next writes the address
 * into the page payload (its canonical URL segments), which is the one part
 * that differs between two unknown addresses.
 */
export function withoutAddress(body: string, path: string): string {
  let out = body;
  for (const segment of path.split('/').filter(Boolean)) out = out.split(segment).join('<segment>');
  return out;
}

/**
 * Debug mode's sample data for one LA day, as the generator makes it
 * (src/dashboard/debug.ts, server-only): the fixture build answers it through
 * a test-only route.
 */
export async function debugSnapshotFor(day: string): Promise<DashboardSnapshot> {
  const res = await fetch(`${NEW_BASE_URL}/api/e2e/debug-snapshot?day=${encodeURIComponent(day)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`reading the Debug mode sample data: ${res.status} (is ${NEW_BASE_URL} a fixture build?)`);
  return (await res.json()) as DashboardSnapshot;
}

/**
 * Makes the database unreachable for one browser's Dashboard requests: the
 * fixture build refuses every Dashboard read made while serving a request
 * that carries this probe's cookie, and counts them (e2e/fixtures/dashboard.ts).
 */
export async function unreachableDatabase(context: BrowserContext) {
  const probe = crypto.randomUUID();
  await context.addCookies([{ name: DASHBOARD_PROBE_COOKIE, value: probe, url: NEW_BASE_URL, sameSite: 'Lax' }]);
  return {
    /** How many Dashboard reads were tried (and refused) for this browser so far. */
    async reads(): Promise<number> {
      const res = await fetch(`${NEW_BASE_URL}/api/e2e/dashboard-probe?probe=${probe}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`reading the Dashboard probe: ${res.status} (is ${NEW_BASE_URL} a fixture build?)`);
      return ((await res.json()) as { reads: number }).reads;
    },
  };
}

/**
 * Makes some reading functions fail for one browser's Dashboard requests, as
 * if not applied yet (`missing`) or broken (`error`); the others still answer.
 */
export async function failingReadings(context: BrowserContext, failures: Partial<Record<ReadingKey, 'missing' | 'error'>>) {
  const value = Object.entries(failures).map(([key, state]) => `${key}:${state}`).join(',');
  await context.addCookies([{ name: DASHBOARD_READING_FAILURE_COOKIE, value, url: NEW_BASE_URL, sameSite: 'Lax' }]);
}
