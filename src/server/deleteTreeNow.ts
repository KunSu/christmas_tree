import type { Result } from '../owner/photos';
import type { PurgeStore } from './purgeDeletedTrees';

/**
 * What "Delete permanently" needs. `claimOwn` runs as the signed-in owner
 * (`claim_own_tree` checks `auth.uid()`); the other two need the secret key
 * and are only reached for a tree the owner has just claimed.
 */
export interface DeleteNowStore extends Pick<PurgeStore, 'removeFolder' | 'deleteTree'> {
  /** Claims the caller's own tree for removal. False when it is not theirs or does not exist. */
  claimOwn(treeId: string): Promise<boolean>;
}

export const TREE_NOT_FOUND = 'We couldn’t find that tree.';
export const DELETE_NOW_FAILED = 'Couldn’t delete the tree for good. Please try again.';

/**
 * The cron's order for one tree, started by its owner: claim it in the
 * database first (nothing can restore it after that, visitors already see it
 * gone), then every file under the tree's folder, then the row, which takes
 * the photos with it. Nothing but the claim runs for a tree that is not the
 * caller's. If the files will not all go, the row stays (claimed) and the
 * owner can try again from Your trees. Never throws.
 */
export async function deleteTreeNow({
  treeId,
  store,
  log = console.error,
}: {
  treeId: string;
  store: DeleteNowStore;
  log?: (...args: unknown[]) => void;
}): Promise<Result<null>> {
  try {
    if (!(await store.claimOwn(treeId))) return { ok: false, message: TREE_NOT_FOUND };
    await store.removeFolder(treeId);
    await store.deleteTree(treeId);
    return { ok: true, value: null };
  } catch (e) {
    log(`permanent delete of tree ${treeId} failed`, e);
    return { ok: false, message: DELETE_NOW_FAILED };
  }
}
