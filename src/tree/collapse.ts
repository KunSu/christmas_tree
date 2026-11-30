import { createClient } from '../lib/supabase/client';

// STUB until ticket 08 (branch feat/0002-collapse) lands: same file, same
// signatures. When merging, take ticket 08's version of this file.

async function setDeletedAt(treeId: string, deletedAt: string | null): Promise<void> {
  const { data, error } = await createClient()
    .schema('christmas_tree')
    .from('trees')
    .update({ deleted_at: deletedAt })
    .eq('id', treeId)
    .select('id');
  if (error) throw new Error(`could not update tree ${treeId}: ${error.message}`);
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
