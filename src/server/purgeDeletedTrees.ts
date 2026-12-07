import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const BUCKET = 'christmas-tree';

/** What the purge needs from the database and Storage (secret key: it sees every tree). */
export interface PurgeStore {
  /**
   * Claims the trees deleted more than 30 days ago by the database's clock
   * (`claim_expired_trees`) and returns their ids. A claimed tree can no
   * longer be restored; one claimed by an earlier run comes back again.
   */
  claimExpiredTrees(): Promise<string[]>;
  /** Removes every Storage object under `<treeId>/`. Throws when any is left. */
  removeFolder(treeId: string): Promise<void>;
  /** Deletes the tree row (photos cascade), only if it is claimed. */
  deleteTree(treeId: string): Promise<void>;
}

export interface PurgeResult {
  purged: string[];
  /** `treeId` null: the claim itself failed. */
  failed: { treeId: string | null; error: string }[];
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Removes the trees deleted more than 30 days ago: claims them first, so none
 * can be restored meanwhile, then each claimed tree's files, then its row. A
 * tree whose files would not all go keeps its row (still claimed), so the
 * next run finds it again. Never throws; failures come back in `failed`.
 */
export async function purgeDeletedTrees({ store }: { store: PurgeStore }): Promise<PurgeResult> {
  const result: PurgeResult = { purged: [], failed: [] };
  let ids: string[];
  try {
    ids = await store.claimExpiredTrees();
  } catch (e) {
    result.failed.push({ treeId: null, error: messageOf(e) });
    return result;
  }
  for (const treeId of ids) {
    try {
      await store.removeFolder(treeId);
      await store.deleteTree(treeId);
      result.purged.push(treeId);
    } catch (e) {
      result.failed.push({ treeId, error: messageOf(e) });
    }
  }
  return result;
}

/** The store over the Data API and the Storage API, for a client made with the secret key. */
export function supabasePurgeStore(admin: SupabaseClient): PurgeStore {
  const db = () => admin.schema('christmas_tree');
  return {
    async claimExpiredTrees() {
      const { data, error } = await db().rpc('claim_expired_trees');
      if (error) throw new Error(`claiming deleted trees failed: ${error.message}`);
      return data as string[];
    },
    async removeFolder(treeId) {
      const storage = admin.storage.from(BUCKET);
      // A folder holds at most 50 objects (the Storage cap), so one page is
      // normally all of it; keep going until it is empty, a few rounds at most.
      for (let round = 0; round < 5; round++) {
        const { data, error } = await storage.list(treeId, { limit: 100 });
        if (error) throw new Error(`listing files of ${treeId} failed: ${error.message}`);
        if (data.length === 0) return;
        const { error: removeError } = await storage.remove(data.map((o) => `${treeId}/${o.name}`));
        if (removeError) throw new Error(`removing files of ${treeId} failed: ${removeError.message}`);
      }
      throw new Error(`files of ${treeId} are still there after 5 rounds`);
    },
    async deleteTree(treeId) {
      const { error } = await db().from('trees').delete().eq('id', treeId).not('purge_claimed_at', 'is', null);
      if (error) throw new Error(`deleting tree ${treeId} failed: ${error.message}`);
    },
  };
}

/**
 * The cron's purge step: makes the secret-key client, runs the purge and logs
 * every failure. Never throws, so the keep-alive answer does not depend on it.
 */
export async function purgeForCron({
  url,
  secretKey,
  log = console.error,
}: {
  url: string;
  secretKey: string | undefined;
  log?: (...args: unknown[]) => void;
}): Promise<{ purged: number; failed: number }> {
  if (!secretKey) {
    log('purge of deleted trees skipped: SUPABASE_SECRET_KEY is not set');
    return { purged: 0, failed: 1 };
  }
  try {
    const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const result = await purgeDeletedTrees({ store: supabasePurgeStore(admin) });
    for (const f of result.failed) log(`purge of deleted trees: ${f.treeId ?? 'list'}: ${f.error}`);
    return { purged: result.purged.length, failed: result.failed.length };
  } catch (e) {
    log('purge of deleted trees failed', e);
    return { purged: 0, failed: 1 };
  }
}
