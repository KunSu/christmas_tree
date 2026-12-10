import type { BrowserContext } from '@playwright/test';
import type { CapturedWrite, TurnAwayReason } from '../fixtures/events';
import { NEW_BASE_URL } from './urls';

export type { CapturedWrite, TurnAwayReason };

/**
 * What playwright.config.ts gives the test server: it records Events as in
 * Production (Visitor ID cookie, endpoint writes), honoured only by the
 * fixture build, whose writes go only to the test-only capture
 * (e2e/fixtures/events.ts), never to the database.
 */
export const EVENTS_SERVER_ENV = { E2E_EVENTS_AS_PRODUCTION: '1' };

const captureUrl = (visitorId: string) => `${NEW_BASE_URL}/api/e2e/events?visitor=${encodeURIComponent(visitorId)}`;

async function ok(res: Response, what: string) {
  if (!res.ok) throw new Error(`${what}: ${res.status} (is ${NEW_BASE_URL} a fixture build?)`);
  return res;
}

/** Every write the endpoint made for this Visitor ID, oldest first, including turned-away ones. */
export async function capturedWrites(visitorId: string): Promise<CapturedWrite[]> {
  const res = await ok(await fetch(captureUrl(visitorId), { cache: 'no-store' }), 'reading the Events capture');
  return ((await res.json()) as { writes: CapturedWrite[] }).writes;
}

/** The Events of every write that was accepted for this Visitor ID, each with its write's context. */
export async function capturedEvents(visitorId: string) {
  return (await capturedWrites(visitorId))
    .filter((w) => w.answer.ok)
    .flatMap((w) => w.events.map((event) => ({ ...event, context: w.context })));
}

/**
 * Every captured server write (no Visitor ID) holding an Event of this name,
 * oldest first; each has a server-wide `seq` to tell later ones apart.
 */
export async function capturedServerWrites(name: 'server_error' | 'cron_run'): Promise<CapturedWrite[]> {
  const res = await ok(
    await fetch(`${NEW_BASE_URL}/api/e2e/events?server=${name}`, { cache: 'no-store' }),
    'reading the server Events capture',
  );
  return ((await res.json()) as { writes: CapturedWrite[] }).writes;
}

/** Every captured browser write without a Visitor ID (the endpoint drops such batches). */
export async function capturedAnonymousBrowserWrites(): Promise<CapturedWrite[]> {
  const res = await ok(
    await fetch(`${NEW_BASE_URL}/api/e2e/events?browser=anonymous`, { cache: 'no-store' }),
    'reading the anonymous browser Events capture',
  );
  return ((await res.json()) as { writes: CapturedWrite[] }).writes;
}

export async function clearCaptured(visitorId: string) {
  await ok(await fetch(captureUrl(visitorId), { method: 'DELETE' }), 'clearing the Events capture');
}

/** The next write for this Visitor ID is answered as turned away, as `log_event` would. */
export async function turnAwayNext(visitorId: string, reason: TurnAwayReason, retryAfter: number) {
  await ok(
    await fetch(captureUrl(visitorId), { method: 'POST', body: JSON.stringify({ reason, retry_after: retryAfter }) }),
    'arming the Events capture',
  );
}

/** The `vid` cookie the browser holds (HttpOnly: only the test can read it). */
export async function visitorIdOf(context: BrowserContext): Promise<string | undefined> {
  // Not context.cookies(NEW_BASE_URL): for an http:// address that leaves out
  // Secure cookies, though Chromium keeps and sends them on 127.0.0.1.
  const host = new URL(NEW_BASE_URL).hostname;
  return (await context.cookies()).find((c) => c.name === 'vid' && c.domain === host)?.value;
}

/** Gives the browser a known Visitor ID before its first visit, so a test can arm the capture first. */
export async function giveVisitorId(context: BrowserContext, visitorId: string = crypto.randomUUID()) {
  await context.addCookies([{ name: 'vid', value: visitorId, url: NEW_BASE_URL, httpOnly: true, secure: true, sameSite: 'Lax' }]);
  return visitorId;
}
