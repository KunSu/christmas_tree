import { timingSafeEqual } from 'node:crypto';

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
 * one cheap RPC with the publishable key keeps it awake.
 */
export async function GET(request: Request) {
  if (!authorized(request.headers.get('authorization'))) {
    return new Response('Unauthorized', { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return Response.json({ ok: false, error: 'supabase_not_configured' }, { status: 500 });

  const res = await fetch(`${url}/rest/v1/rpc/get_tree`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Profile': 'christmas_tree', 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: 'demo' }),
    cache: 'no-store',
  }).catch(() => null);

  if (!res?.ok) return Response.json({ ok: false, error: 'query_failed' }, { status: 502 });
  return Response.json({ ok: true });
}
