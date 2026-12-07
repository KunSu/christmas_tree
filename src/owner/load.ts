import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '../lib/supabase/server';
import type { OwnedTree } from './trees';

/** The signed-in owner's trees, oldest first. Anyone not signed in goes to the landing page. */
export async function requireOwnerTrees(): Promise<OwnedTree[]> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims.sub) redirect('/');

  const { data, error } = await supabase
    .schema('christmas_tree')
    .from('trees')
    .select('id, slug, name, deleted_at, has_pin')
    .order('created_at');
  if (error) throw new Error(`reading own trees failed: ${error.message}`);
  return data.map((t) => ({ id: t.id, slug: t.slug, name: t.name, deletedAt: t.deleted_at, hasPin: t.has_pin }));
}

/** Origin the owner is on, for share links (the main domain in production). */
export async function currentOrigin(): Promise<string> {
  return originFrom(await headers());
}

/**
 * The origin the browser used, from the forwarded or Host header. A request's
 * own URL can name the server's bind address instead (localhost behind a proxy).
 */
export function originFrom(h: Headers): string {
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const proto = h.get('x-forwarded-proto') ?? (host?.startsWith('127.0.0.1') || host?.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
