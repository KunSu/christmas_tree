import type { SupabaseClient } from '@supabase/supabase-js';
import { validVisitorId } from '../events/visitorId';

/** What swapping the one-time code gave: ok with the new session's user id, or not. */
export type Exchanged = { ok: true; userId: string | null } | { ok: false };

/** The one Event the callback writes: `recordServerEvent`'s first three arguments. */
export type SignInRecord = [
  name: 'auth_result',
  props: { result: 'ok' | 'failed' },
  who: { visitorId: string | null; userId: string | null },
];

export interface SignInCallbackDeps {
  exchange: (code: string) => Promise<Exchanged>;
  /**
   * Hands the one write off without waiting for it: the route passes it to
   * Next's after(), so it runs once the redirect is out. Never throws
   * (src/events/server.ts).
   */
  record: (...args: SignInRecord) => void;
}

/** Swaps the code for a session, which sets the auth cookies. The user id comes from Supabase's answer, nothing else. */
export async function exchangeCode(supabase: Pick<SupabaseClient, 'auth'>, code: string): Promise<Exchanged> {
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  return error ? { ok: false } : { ok: true, userId: data.user?.id ?? null };
}

/**
 * The sign-in callback's work, apart from Next: swap the code (when there is
 * one), record the result with this browser's Visitor ID (the `vid`
 * cookie), and answer where to go next: /start, or the landing page after a
 * cancelled or failed sign-in. The one write is handed off, not awaited, so
 * it never delays the redirect; an exchange that throws is recorded as
 * failed and still throws, as the route always did.
 */
export async function signInCallback(
  request: { origin: string; code: string | null; visitorCookie: string | undefined },
  deps: SignInCallbackDeps,
): Promise<string> {
  const visitorId = validVisitorId(request.visitorCookie);
  let exchanged: Exchanged = { ok: false };
  try {
    if (request.code) exchanged = await deps.exchange(request.code);
  } finally {
    const userId = exchanged.ok ? exchanged.userId : null;
    deps.record('auth_result', { result: exchanged.ok ? 'ok' : 'failed' }, { visitorId, userId });
  }
  return exchanged.ok ? `${request.origin}/start` : `${request.origin}/?signin=failed`;
}
