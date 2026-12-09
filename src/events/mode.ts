/**
 * Whether Events are recorded at all: only Production writes them and gives
 * out the Visitor ID cookie.
 *
 *   production  VERCEL_ENV=production: the real writer.
 *   e2e         the fixture build (E2E_FIXTURES=1) acting as Production for
 *               its tests, opted in by E2E_EVENTS_AS_PRODUCTION=1; its writes
 *               go only to the test-only capture (src/events/writerSeam.ts
 *               fails closed without it). The opt-in means nothing elsewhere.
 *   off         everything else (previews, local runs, the fixture build
 *               without the opt-in): no cookie, nothing written.
 *
 * The fixture build is checked first, so a fixture build is never the real
 * Production even if VERCEL_ENV says so.
 */
export type EventsMode = 'production' | 'e2e' | 'off';

export function eventsMode(
  env: { VERCEL_ENV?: string; E2E_FIXTURES?: string; E2E_EVENTS_AS_PRODUCTION?: string } = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    E2E_FIXTURES: process.env.E2E_FIXTURES,
    E2E_EVENTS_AS_PRODUCTION: process.env.E2E_EVENTS_AS_PRODUCTION,
  },
): EventsMode {
  if (env.E2E_FIXTURES === '1') return env.E2E_EVENTS_AS_PRODUCTION === '1' ? 'e2e' : 'off';
  return env.VERCEL_ENV === 'production' ? 'production' : 'off';
}
