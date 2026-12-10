import { timingSafeEqual } from 'node:crypto';
import { dailyJobDeps, runDailyJob } from '../../../../server/dailyJob';

export const dynamic = 'force-dynamic';

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false; // never accept "Bearer undefined"
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Daily Vercel Cron call. Supabase pauses a free project after 7 idle days;
 * one cheap RPC with the publishable key keeps it awake. Then trees deleted
 * more than 30 days ago are removed for good with the secret key (server
 * only), the run is recorded as one cron_run Event, and, in Production only,
 * Events older than 400 days are removed (src/server/dailyJob.ts). Those steps log their
 * failures and never change the answer.
 */
export async function GET(request: Request) {
  if (!authorized(request.headers.get('authorization'))) {
    return new Response('Unauthorized', { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return Response.json({ ok: false, error: 'supabase_not_configured' }, { status: 500 });

  const { awake, purge } = await runDailyJob(
    dailyJobDeps({ url, publishableKey: key, secretKey: process.env.SUPABASE_SECRET_KEY }),
  );
  if (!awake) return Response.json({ ok: false, error: 'query_failed', purge }, { status: 502 });
  return Response.json({ ok: true, purge });
}
