import { createClient } from '../lib/supabase/client';

/**
 * Collapsing is a soft delete: `deleted_at = now()` hides the tree from
 * visitors (get_tree answers only `{ collapsed: true }`); clearing it restores
 * the tree. Row-level security lets an owner do this to their own trees only,
 * and it is the only column of a tree they may change besides its name.
 */
async function setDeletedAt(treeId: string, deletedAt: string | null): Promise<void> {
  const { data, error } = await createClient()
    .schema('christmas_tree')
    .from('trees')
    .update({ deleted_at: deletedAt })
    .eq('id', treeId)
    .select('id');
  if (error) throw new Error(`could not update tree ${treeId}: ${error.message}`);
  // RLS hides other people's rows instead of raising an error: zero rows means "not yours" or "gone".
  if (!data || data.length === 0) throw new Error(`tree ${treeId} was not found among your trees`);
}

/** Puts the owner's tree away. Browser only; throws if the update did not happen. */
export function collapseTree(treeId: string): Promise<void> {
  return setDeletedAt(treeId, new Date().toISOString());
}

/** Brings a collapsed tree back for its visitors. Browser only; throws if the update did not happen. */
export function restoreTree(treeId: string): Promise<void> {
  return setDeletedAt(treeId, null);
}
