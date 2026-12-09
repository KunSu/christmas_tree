/**
 * Test-only capture of Events writes (marker: e2ecapture, which
 * scripts/check-prod-build.mjs looks for). In the fixture build the
 * endpoint's `christmas_tree.log_event` call is answered here and never
 * reaches the database: `src/instrumentation.e2e.ts` registers
 * `eventsCaptureFetch` as the writer's fetch (src/events/writerSeam.ts) and
 * also routes any such call through the patched global fetch here.
 *
 * E2E reads, clears and arms it through the test-only route
 * `src/app/api/e2e/events/route.e2e.ts` (e2e/support/events.ts). Writes are
 * kept per Visitor ID so parallel tests on one server never see each other's.
 * Nothing secret is kept: of the key only whether it was the secret one.
 */

export interface CapturedWrite {
  /** What `log_event` got: `p_events` and `p_context`. */
  events: { name: string; props?: Record<string, unknown>; slug?: string; tree_id?: string }[];
  context: Record<string, unknown>;
  /** What the capture answered in the database's place. */
  answer: { ok: true; accepted: number } | { ok: false; reason: TurnAwayReason; retry_after: number };
  schema: string | null;
  secretKey: boolean;
  /** Order of capture across the whole server, so a test can ask for what came after a point. */
  seq: number;
}

export type TurnAwayReason = 'server_busy' | 'too_frequent';

interface CaptureStore {
  seq: number;
  writes: CapturedWrite[];
  turnAway: Map<string, { reason: TurnAwayReason; retry_after: number }>;
}

const STORE_KEY = Symbol.for('christmas-tree.e2ecapture');
/** Enough for a whole run; the oldest go first. */
const MAX_WRITES = 5000;

function store(): CaptureStore {
  const g = globalThis as typeof globalThis & { [STORE_KEY]?: CaptureStore };
  g[STORE_KEY] ??= { seq: 0, writes: [], turnAway: new Map() };
  return g[STORE_KEY];
}

export const isEventsWrite = (url: URL) => url.pathname === '/rest/v1/rpc/log_event';

/** The writer's fetch in the fixture build: answers `log_event` itself; refuses anything else, never sends it. */
export const eventsCaptureFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  if (request.method !== 'POST' || !isEventsWrite(new URL(request.url))) {
    return Response.json({ message: 'e2ecapture: only log_event is captured' }, { status: 500 });
  }
  const { p_events, p_context } = (await request.json()) as { p_events: CapturedWrite['events']; p_context: CapturedWrite['context'] };
  const s = store();
  const visitor = typeof p_context?.visitor_id === 'string' ? p_context.visitor_id : null;
  const armed = visitor ? s.turnAway.get(visitor) : undefined;
  if (visitor && armed) s.turnAway.delete(visitor);
  const answer: CapturedWrite['answer'] = armed ? { ok: false, ...armed } : { ok: true, accepted: p_events.length };
  s.writes.push({
    events: p_events,
    context: p_context,
    answer,
    schema: request.headers.get('content-profile'),
    secretKey: Boolean(process.env.SUPABASE_SECRET_KEY) && request.headers.get('apikey') === process.env.SUPABASE_SECRET_KEY,
    seq: ++s.seq,
  });
  if (s.writes.length > MAX_WRITES) s.writes.splice(0, s.writes.length - MAX_WRITES);
  return Response.json(answer);
};

export const capturedWrites = (visitorId: string) => store().writes.filter((w) => w.context?.visitor_id === visitorId);

/**
 * Server Events carry no Visitor ID (server_error, cron_run), so they cannot
 * be kept per visitor: every server write without one that holds an Event
 * of this name. A test tells its own apart by `seq` (what came after it
 * started) and by what it asserts.
 */
export const capturedServerWrites = (name: string) =>
  store().writes.filter(
    (w) => w.context?.source === 'server' && w.context?.visitor_id == null && w.events.some((e) => e.name === name),
  );

/** Browser writes without a Visitor ID: the endpoint drops such batches, so there should be none. */
export const capturedAnonymousBrowserWrites = () =>
  store().writes.filter((w) => w.context?.source === 'browser' && w.context?.visitor_id == null);

export function clearCaptured(visitorId: string) {
  const s = store();
  s.writes = s.writes.filter((w) => w.context?.visitor_id !== visitorId);
  s.turnAway.delete(visitorId);
}

/** The next write for this Visitor ID is turned away with `reason`. */
export function armTurnAway(visitorId: string, reason: TurnAwayReason, retryAfter: number) {
  store().turnAway.set(visitorId, { reason, retry_after: retryAfter });
}
