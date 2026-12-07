import { loadEnvConfig } from '@next/env';
import { expect, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { purgeDeletedTrees, purgeForCron, supabasePurgeStore, type PurgeStore } from '../src/server/purgeDeletedTrees';
import { createTestOwner, createTrees, deleteTestOwner } from './support/auth';
import { photoRows, putPlaceholderFiles, removeOwnerFiles, treeFiles } from './support/photos';

loadEnvConfig(process.cwd());

/**
 * The daily removal of trees deleted more than 30 days ago, against a store
 * in memory. Which trees are past their 30 days is the database's call (the
 * claim, tested in supabase/tests/09); here the claim is whatever the store
 * says, and only claimed trees may lose files or rows.
 */

const DAY = 24 * 60 * 60 * 1000;

interface Row {
  id: string;
  claimed: boolean;
  files: string[];
}

/** An in-memory store that records the calls in order, and can be told to fail. */
function memoryStore(rows: Row[], fail: { removeFolder?: string; deleteTree?: string; claim?: boolean } = {}) {
  const calls: string[] = [];
  const store: PurgeStore = {
    async claimExpiredTrees() {
      calls.push('claim');
      if (fail.claim) throw new Error('database unreachable');
      return rows.filter((r) => r.claimed).map((r) => r.id);
    },
    async removeFolder(treeId) {
      calls.push(`files ${treeId}`);
      if (fail.removeFolder === treeId) throw new Error('storage said no');
      rows.find((r) => r.id === treeId)!.files = [];
    },
    async deleteTree(treeId) {
      calls.push(`row ${treeId}`);
      if (fail.deleteTree === treeId) throw new Error('row delete failed');
      const i = rows.findIndex((r) => r.id === treeId && r.claimed);
      if (i >= 0) rows.splice(i, 1);
    },
  };
  return { store, calls, rows };
}

const row = (id: string, claimed: boolean, files = [`${id}/a.webp`]): Row => ({ id, claimed, files });

test('removes only the trees the claim returns, files first, and touches no other', async () => {
  const { store, calls, rows } = memoryStore([row('old', true), row('recent', false), row('live', false), row('older', true)]);
  const result = await purgeDeletedTrees({ store });

  expect(result).toEqual({ purged: ['old', 'older'], failed: [] });
  expect(rows.map((r) => r.id)).toEqual(['recent', 'live']);
  expect(calls).toEqual(['claim', 'files old', 'row old', 'files older', 'row older']);
  expect(rows.map((r) => r.files)).toEqual([['recent/a.webp'], ['live/a.webp']]);
});

test('a tree whose files would not go keeps its row for the next run, and the others still go', async () => {
  const { store, calls, rows } = memoryStore([row('stuck', true), row('fine', true)], { removeFolder: 'stuck' });
  const result = await purgeDeletedTrees({ store });

  expect(result.purged).toEqual(['fine']);
  expect(result.failed).toEqual([{ treeId: 'stuck', error: 'storage said no' }]);
  // No row without its files' removal: the row is what lets the next run find the files.
  expect(calls).not.toContain('row stuck');
  expect(rows.map((r) => r.id)).toEqual(['stuck']);
});

test('a row that would not go is reported, and the run goes on', async () => {
  const { store } = memoryStore([row('a', true), row('b', true)], { deleteTree: 'a' });
  expect(await purgeDeletedTrees({ store })).toEqual({ purged: ['b'], failed: [{ treeId: 'a', error: 'row delete failed' }] });
});

test('when the claim itself fails, the error comes back instead of a throw, and nothing is touched', async () => {
  const { store, calls } = memoryStore([row('a', true)], { claim: true });
  expect(await purgeDeletedTrees({ store })).toEqual({ purged: [], failed: [{ treeId: null, error: 'database unreachable' }] });
  expect(calls).toEqual(['claim']);
});

test('nothing claimed, nothing to do', async () => {
  const { store, calls } = memoryStore([row('live', false)]);
  expect(await purgeDeletedTrees({ store })).toEqual({ purged: [], failed: [] });
  expect(calls).toEqual(['claim']);
});

test('against Supabase: a tree deleted 31 days ago loses its files, row and photos; one deleted 29 days ago stays', async () => {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const owner = await createTestOwner();
  try {
    const [{ id: oldId }, { id: recentId }] = await createTrees(owner, ['Old', 'Recent']);
    for (const id of [oldId, recentId]) {
      await putPlaceholderFiles([`${id}/t.webp`, `${id}/f.webp`, `${id}/orphan.webp`]);
      const { error } = await owner.client.schema('christmas_tree').from('photos').insert({ tree_id: id, thumb_path: `${id}/t.webp`, full_path: `${id}/f.webp` });
      if (error) throw new Error(`insert photo: ${error.message}`);
    }
    const now = new Date();
    // The secret key may write any delete date (an owner's delete always gets now()).
    for (const [id, days] of [[oldId, 31], [recentId, 29]] as const) {
      const { error } = await admin.schema('christmas_tree').from('trees').update({ deleted_at: new Date(now.getTime() - days * DAY).toISOString() }).eq('id', id);
      if (error) throw new Error(`backdate: ${error.message}`);
    }

    // The real store, but blind to every tree that is not this test's (others the claim takes are past 30 days anyway).
    const real = supabasePurgeStore(admin);
    const mine = [oldId, recentId];
    const store: PurgeStore = { ...real, claimExpiredTrees: async () => (await real.claimExpiredTrees()).filter((id) => mine.includes(id)) };
    expect(await purgeDeletedTrees({ store })).toEqual({ purged: [oldId], failed: [] });

    expect(await treeFiles(oldId)).toEqual([]);
    expect(await photoRows(oldId)).toEqual([]);
    const { data: left } = await admin.schema('christmas_tree').from('trees').select('id').in('id', mine);
    expect(left).toEqual([{ id: recentId }]);
    expect(await treeFiles(recentId)).toHaveLength(3);
    expect(await photoRows(recentId)).toHaveLength(1);

    // The row delete takes only a claimed tree: the one deleted 29 days ago survives a direct call.
    await real.deleteTree(recentId);
    expect((await admin.schema('christmas_tree').from('trees').select('id').eq('id', recentId)).data).toEqual([{ id: recentId }]);
  } finally {
    await removeOwnerFiles(owner);
    await deleteTestOwner(owner);
  }
});

test.describe('the cron step', () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;

  test('without SUPABASE_SECRET_KEY it logs and does nothing', async () => {
    const logged: unknown[][] = [];
    expect(await purgeForCron({ url, secretKey: undefined, log: (...a) => logged.push(a) })).toEqual({ purged: 0, failed: 1 });
    expect(String(logged[0][0])).toContain('SUPABASE_SECRET_KEY');
  });

  test('a key Supabase refuses: the failure is logged, not thrown', async () => {
    const logged: unknown[][] = [];
    const result = await purgeForCron({ url, secretKey: 'sb_secret_not-a-real-key', log: (...a) => logged.push(a) });
    expect(result).toEqual({ purged: 0, failed: 1 });
    expect(logged.map((a) => a.join(' ')).join('\n')).toMatch(/claiming deleted trees failed/);
  });
});
