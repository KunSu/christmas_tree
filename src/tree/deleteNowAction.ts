'use server';

import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient } from '../lib/supabase/server';
import type { Result } from '../owner/photos';
import { DELETE_NOW_FAILED, deleteTreeNow, TREE_NOT_FOUND } from '../server/deleteTreeNow';
import { supabasePurgeStore } from '../server/purgeDeletedTrees';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * "Delete permanently": removes the signed-in owner's tree, its files and its
 * photos at once. The secret key is used here, on the server, and only after
 * `claim_own_tree` has confirmed, with the owner's own session, that the tree
 * is theirs; for anyone else's tree (or none) nothing is touched.
 */
export async function deleteTreeForever(treeId: string): Promise<Result<null>> {
  if (typeof treeId !== 'string' || !UUID.test(treeId)) return { ok: false, message: TREE_NOT_FOUND };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    console.error('permanent delete skipped: SUPABASE_SECRET_KEY is not set');
    return { ok: false, message: DELETE_NOW_FAILED };
  }

  const session = await createClient();
  const purge = supabasePurgeStore(createAdminClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } }));
  return deleteTreeNow({
    treeId,
    store: {
      async claimOwn(id) {
        const { data, error } = await session.schema('christmas_tree').rpc('claim_own_tree', { tree_id: id });
        if (error) throw new Error(`claiming tree ${id} failed: ${error.message}`);
        return data === id;
      },
      removeFolder: purge.removeFolder,
      deleteTree: purge.deleteTree,
    },
  });
}
