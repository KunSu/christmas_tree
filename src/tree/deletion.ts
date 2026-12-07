import { createClient } from '../lib/supabase/client';
import type { Result } from '../owner/photos';
import { restoreErrorMessage } from '../owner/trees';
import { deleteTreeForever } from './deleteNowAction';

/**
 * Deleting a tree is a soft delete kept for 30 days: `deleted_at` set hides
 * the tree from visitors (get_tree answers only `{ collapsed: true }`) but it
 * still takes one of the owner's 3 places; clearing it restores the tree.
 * After 30 days the daily cron removes the tree for good, and the owner can
 * have it removed at once (deleteTreePermanently). Row-level security lets
 * an owner do this to their own trees only, and the database sets the date
 * itself (see the trees_before_update trigger).
 */
async function setDeletedAt(treeId: string, deletedAt: string | null) {
  return createClient()
    .schema('christmas_tree')
    .from('trees')
    .update({ deleted_at: deletedAt })
    .eq('id', treeId)
    .select('deleted_at');
}

// RLS hides other people's rows instead of raising an error: zero rows means "not yours" or "gone".
const NOT_FOUND = { message: 'tree_not_found' };

/** Deletes the owner's tree. Browser only. Resolves to the delete date the database stored. */
export async function deleteTree(treeId: string): Promise<Result<string>> {
  const { data, error } = await setDeletedAt(treeId, new Date().toISOString());
  if (error || !data?.length || !data[0].deleted_at) {
    if (error) console.error(`could not delete tree ${treeId}`, error);
    return { ok: false, message: 'Couldn’t delete the tree. Please try again.' };
  }
  return { ok: true, value: data[0].deleted_at as string };
}

/**
 * Removes the owner's tree, its files and photos at once, no way back, and
 * frees its place. Runs on the server (it needs the secret key), which first
 * checks the tree is the caller's. Works on a tree that is deleted or not.
 */
export async function deleteTreePermanently(treeId: string): Promise<Result<null>> {
  try {
    return await deleteTreeForever(treeId);
  } catch (e) {
    console.error(`could not delete tree ${treeId} for good`, e);
    return { ok: false, message: 'Couldn’t delete the tree for good. Please try again.' };
  }
}

/** Brings a deleted tree back for its visitors. Browser only. Refused after 30 days, in words. */
export async function restoreTree(treeId: string): Promise<Result<null>> {
  const { data, error } = await setDeletedAt(treeId, null);
  if (error || !data?.length) return { ok: false, message: restoreErrorMessage(error ?? NOT_FOUND) };
  return { ok: true, value: null };
}
