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
    .select('id, slug, name, deleted_at')
    .order('created_at');
  if (error) throw new Error(`reading own trees failed: ${error.message}`);
  return data.map((t) => ({ id: t.id, slug: t.slug, name: t.name, collapsed: t.deleted_at !== null }));
}

/**
 * The signed-in visitor's own tree with this slug, or null (not signed in,
 * someone else's tree, or no such tree: row-level security cannot tell these
 * apart, and neither can the caller).
 */
export async function ownTreeBySlug(slug: string): Promise<Pick<OwnedTree, 'id' | 'name' | 'collapsed'> | null> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims.sub) return null;
  const { data, error } = await supabase
    .schema('christmas_tree')
    .from('trees')
    .select('id, name, deleted_at')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw new Error(`reading own tree ${slug} failed: ${error.message}`);
  return data && { id: data.id, name: data.name, collapsed: data.deleted_at !== null };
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
