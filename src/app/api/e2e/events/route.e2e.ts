// Test-only: the `.e2e.ts` extension is picked up only when E2E_FIXTURES=1
// (see next.config.ts), so a normal build has no such route. E2E reads,
// clears and arms the Events capture (e2e/fixtures/events.ts) through it,
// always for one Visitor ID (e2e/support/events.ts); server Events, which
// have none, are read by name (`?server=server_error`); browser writes
// without one, which the endpoint drops, by `?browser=anonymous`.
import {
  armTurnAway,
  capturedAnonymousBrowserWrites,
  capturedServerWrites,
  capturedWrites,
  clearCaptured,
  type TurnAwayReason,
} from '../../../../../e2e/fixtures/events';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function visitorOf(request: Request): string | null {
  const visitor = new URL(request.url).searchParams.get('visitor');
  return visitor && UUID.test(visitor) ? visitor : null;
}

const refuse = () => new Response('e2ecapture: fixture build only, one visitor id', { status: 400 });

/** The server Event names, which carry no Visitor ID. */
const SERVER_NAMES = new Set(['server_error', 'cron_run']);

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get('browser') === 'anonymous') {
    if (process.env.E2E_FIXTURES !== '1') return refuse();
    return Response.json({ writes: capturedAnonymousBrowserWrites() }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const server = new URL(request.url).searchParams.get('server');
  if (server !== null) {
    if (process.env.E2E_FIXTURES !== '1' || !SERVER_NAMES.has(server)) return refuse();
    return Response.json({ writes: capturedServerWrites(server) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const visitor = visitorOf(request);
  if (process.env.E2E_FIXTURES !== '1' || !visitor) return refuse();
  return Response.json({ writes: capturedWrites(visitor) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(request: Request) {
  const visitor = visitorOf(request);
  if (process.env.E2E_FIXTURES !== '1' || !visitor) return refuse();
  clearCaptured(visitor);
  return new Response(null, { status: 204 });
}

/** Body `{ reason, retry_after }`: the next write for `?visitor=` is turned away. */
export async function POST(request: Request) {
  const visitor = visitorOf(request);
  if (process.env.E2E_FIXTURES !== '1' || !visitor) return refuse();
  const { reason, retry_after } = (await request.json()) as { reason: TurnAwayReason; retry_after: number };
  if ((reason !== 'server_busy' && reason !== 'too_frequent') || !Number.isFinite(retry_after)) return refuse();
  armTurnAway(visitor, reason, retry_after);
  return new Response(null, { status: 204 });
}
