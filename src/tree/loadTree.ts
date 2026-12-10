import { createClient } from '../lib/supabase/server';
import { lookupFromGetTree, type GetTreeResponse, type TreeLookup } from './lookup';

/** Same rule as the trees.slug check constraint. */
const SLUG = /^[a-z0-9]{1,32}$/;

/**
 * Reads a tree for a visitor through the `get_tree` RPC, the only door anon
 * has. `pin` only matters for a tree that has one; a wrong one counts as a try.
 */
export async function loadTree(slug: string, pin?: string): Promise<TreeLookup> {
  // Cannot exist; skip the round trip.
  if (!SLUG.test(slug)) return { status: 'not-found' };
  const supabase = await createClient();
  const { data, error } = await supabase.schema('christmas_tree').rpc('get_tree', pin === undefined ? { slug } : { slug, pin });
  if (error) throw new Error(`get_tree failed: ${error.message}`); // never the slug: it opens the tree
  return lookupFromGetTree(slug, data as GetTreeResponse, process.env.NEXT_PUBLIC_SUPABASE_URL!);
}
