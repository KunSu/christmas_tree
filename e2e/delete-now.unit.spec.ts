import { expect, test } from '@playwright/test';
import { DELETE_NOW_FAILED, deleteTreeNow, TREE_NOT_FOUND, type DeleteNowStore } from '../src/server/deleteTreeNow';

/**
 * "Delete permanently" for one tree, against a store in memory. Whether the
 * tree is the caller's is the database's call (`claim_own_tree`, tested in
 * supabase/tests/13); here the claim is whatever the store says, and nothing
 * but the claim may run for a tree that was not claimed.
 */

function memoryStore(opts: { owns?: boolean; claimFails?: boolean; filesFail?: boolean; rowFails?: boolean } = {}) {
  const calls: string[] = [];
  const store: DeleteNowStore = {
    async claimOwn(id) {
      calls.push(`claim ${id}`);
      if (opts.claimFails) throw new Error('database unreachable');
      return opts.owns ?? true;
    },
    async removeFolder(id) {
      calls.push(`files ${id}`);
      if (opts.filesFail) throw new Error('storage said no');
    },
    async deleteTree(id) {
      calls.push(`row ${id}`);
      if (opts.rowFails) throw new Error('row delete failed');
    },
  };
  return { store, calls };
}

const silent = () => {};

test('claims first, then removes the files, then the row', async () => {
  const { store, calls } = memoryStore();
  expect(await deleteTreeNow({ treeId: 't1', store, log: silent })).toEqual({ ok: true, value: null });
  expect(calls).toEqual(['claim t1', 'files t1', 'row t1']);
});

test('a tree that is not the caller’s is not touched: no files, no row', async () => {
  const { store, calls } = memoryStore({ owns: false });
  expect(await deleteTreeNow({ treeId: 'theirs', store, log: silent })).toEqual({ ok: false, message: TREE_NOT_FOUND });
  expect(calls).toEqual(['claim theirs']);
});

test('when the claim fails, nothing else runs and the error is not shown', async () => {
  const logged: unknown[][] = [];
  const { store, calls } = memoryStore({ claimFails: true });
  const result = await deleteTreeNow({ treeId: 't1', store, log: (...a) => logged.push(a) });
  expect(result).toEqual({ ok: false, message: DELETE_NOW_FAILED });
  expect(DELETE_NOW_FAILED).not.toContain('database');
  expect(calls).toEqual(['claim t1']);
  expect(logged).toHaveLength(1);
});

test('files that would not go keep the row (still claimed) for another try', async () => {
  const { store, calls } = memoryStore({ filesFail: true });
  expect(await deleteTreeNow({ treeId: 't1', store, log: silent })).toEqual({ ok: false, message: DELETE_NOW_FAILED });
  expect(calls).toEqual(['claim t1', 'files t1']);
});

test('a row that would not go is reported', async () => {
  const { store, calls } = memoryStore({ rowFails: true });
  expect(await deleteTreeNow({ treeId: 't1', store, log: silent })).toEqual({ ok: false, message: DELETE_NOW_FAILED });
  expect(calls).toEqual(['claim t1', 'files t1', 'row t1']);
});

test('trying again after a failure runs the same steps again', async () => {
  const { store, calls } = memoryStore();
  await deleteTreeNow({ treeId: 't1', store, log: silent });
  await deleteTreeNow({ treeId: 't1', store, log: silent });
  expect(calls).toEqual(['claim t1', 'files t1', 'row t1', 'claim t1', 'files t1', 'row t1']);
});
