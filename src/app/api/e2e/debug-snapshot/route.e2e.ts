// Test-only: the `.e2e.ts` extension is picked up only when E2E_FIXTURES=1
// (see next.config.ts), so a normal build has no such route. E2E reads
// Debug mode's sample data for any LA day through it (e2e/support/dashboard.ts),
// since the generator is server-only. The data is made up: nothing is read.
import { debugSnapshot } from '../../../../dashboard/debug';

export const dynamic = 'force-dynamic';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const day = new URL(request.url).searchParams.get('day');
  if (process.env.E2E_FIXTURES !== '1' || !day || !DAY.test(day)) {
    return new Response('e2edebug: fixture build only, one day (YYYY-MM-DD)', { status: 400 });
  }
  return Response.json(debugSnapshot(day), { headers: { 'Cache-Control': 'no-store' } });
}
