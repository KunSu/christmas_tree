import { dashboardOwnerIds } from '../dashboard/access';
import { eventsMode, type EventsMode } from './mode';
import type { EventContext, EventsWrite } from './sync';
import { logEvents } from './write';
import { eventsFetch } from './writerSeam';

/** The Event names only the server writes (the database refuses them from a browser). */
export type ServerEventName = 'auth_result' | 'cron_run' | 'server_error';

export interface ServerEventDeps {
  mode: EventsMode;
  /** The Dashboard allowlist (src/dashboard/access.ts): these accounts are internal. */
  ownerIds: readonly string[];
  write: EventsWrite;
}

const defaultDeps = (): ServerEventDeps => ({
  mode: eventsMode(),
  ownerIds: dashboardOwnerIds(),
  write: (events, context) =>
    logEvents(events, context, {
      url: process.env.NEXT_PUBLIC_SUPABASE_URL,
      secretKey: process.env.SUPABASE_SECRET_KEY,
      fetch: eventsFetch(),
    }),
});

/**
 * Records one Event the server itself saw: a sign-in result, a daily job
 * run, a server error. Goes through the same `log_event` as the browser's
 * Events (source `server`: only the site-wide limit applies). Outside
 * Production it writes nothing. It never throws: a failed or turned-away
 * write is logged by name only and the caller carries on.
 */
export async function recordServerEvent(
  name: ServerEventName,
  props: Record<string, string | number | boolean>,
  who: { visitorId?: string | null; userId?: string | null } = {},
  deps: ServerEventDeps = defaultDeps(),
): Promise<void> {
  if (deps.mode === 'off') return;
  const userId = who.userId?.toLowerCase() ?? null;
  const context: EventContext = {
    source: 'server',
    visitor_id: who.visitorId ?? null,
    user_id: userId,
    env: deps.mode,
    domain_kind: null,
    device: null,
    is_bot: false,
    is_internal: userId !== null && deps.ownerIds.includes(userId),
    is_test: deps.mode === 'e2e',
  };
  try {
    const answer = await deps.write([{ name, props }], context);
    if (!answer.ok) console.error(`[events] ${name} turned away: ${answer.reason}`);
  } catch (error) {
    console.error(`[events] ${name} not recorded: ${error instanceof Error ? error.message : String(error)}`);
  }
}
