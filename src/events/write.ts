import { createClient } from '@supabase/supabase-js';
import type { EventContext, IncomingEvent, LogEventAnswer } from './sync';

export interface WriteConfig {
  url: string | undefined;
  secretKey: string | undefined;
  /** From src/events/writerSeam.ts: `undefined` the normal fetch, `null` write nothing (fixture build without its hook). */
  fetch: typeof fetch | null | undefined;
}

function answerOf(data: unknown): LogEventAnswer {
  const a = data as Record<string, unknown> | null;
  if (a?.ok === true && typeof a.accepted === 'number') return { ok: true, accepted: a.accepted };
  if (
    a?.ok === false &&
    (a.reason === 'server_busy' || a.reason === 'too_frequent') &&
    typeof a.retry_after === 'number' &&
    Number.isFinite(a.retry_after)
  ) {
    return { ok: false, reason: a.reason, retry_after: a.retry_after };
  }
  throw new Error('log_event answered in an unknown shape');
}

/**
 * One `christmas_tree.log_event` call with the secret key (server only: the
 * function is executable by service_role alone). Throws on any failure; the
 * endpoint turns that into a retryable answer.
 */
export async function logEvents(events: IncomingEvent[], context: EventContext, config: WriteConfig): Promise<LogEventAnswer> {
  if (config.fetch === null) throw new Error('fixture build without the test-only events capture: nothing may be written');
  if (!config.url || !config.secretKey) throw new Error('events writer not configured');
  const admin = createClient(config.url, config.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(config.fetch ? { global: { fetch: config.fetch } } : {}),
  });
  const { data, error } = await admin.schema('christmas_tree').rpc('log_event', { p_events: events, p_context: context });
  if (error) throw new Error(`log_event failed: ${error.message}`);
  return answerOf(data);
}
