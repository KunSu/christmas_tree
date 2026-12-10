import type { NextRequest } from 'next/server';
import { dashboardOwnerIds } from '../../../dashboard/access';
import { eventsMode } from '../../../events/mode';
import { handleSync } from '../../../events/sync';
import { VISITOR_COOKIE, validVisitorId } from '../../../events/visitorId';
import { logEvents } from '../../../events/write';
import { eventsFetch } from '../../../events/writerSeam';
import { createClient } from '../../../lib/supabase/server';
import { treeHosts } from '../../../routing/hosts';

export const dynamic = 'force-dynamic';

/**
 * The browser's Events (src/events/client.ts). A neutral name on purpose:
 * ad blockers drop requests to paths that sound like tracking. All the
 * decisions are in src/events/sync.ts; this wires in the cookie, the verified
 * session, the allowlist and the writer (secret key, server only; in the
 * fixture build only the test-only capture, see src/events/writerSeam.ts).
 * Other methods get Next's 405.
 */
export async function POST(request: NextRequest) {
  return handleSync(request, {
    mode: eventsMode(),
    visitorId: () => validVisitorId(request.cookies.get(VISITOR_COOKIE)?.value),
    userId: async () => {
      const { data } = await (await createClient()).auth.getClaims();
      return data?.claims.sub;
    },
    ownerIds: dashboardOwnerIds(),
    treeHosts: treeHosts(),
    write: (events, context) =>
      logEvents(events, context, {
        url: process.env.NEXT_PUBLIC_SUPABASE_URL,
        secretKey: process.env.SUPABASE_SECRET_KEY,
        fetch: eventsFetch(),
      }),
  });
}
