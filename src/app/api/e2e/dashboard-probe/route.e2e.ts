// Test-only: the `.e2e.ts` extension is picked up only when E2E_FIXTURES=1
// (see next.config.ts), so a normal build has no such route. E2E reads how
// many Dashboard reads were refused for one probe id (e2e/fixtures/dashboard.ts).
import { probeReads } from '../../../../../e2e/fixtures/dashboard';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(request: Request) {
  const probe = new URL(request.url).searchParams.get('probe');
  if (process.env.E2E_FIXTURES !== '1' || !probe || !UUID.test(probe)) {
    return new Response('dashfixture: fixture build only, one probe id', { status: 400 });
  }
  return Response.json({ reads: probeReads().get(probe) ?? 0 }, { headers: { 'Cache-Control': 'no-store' } });
}
