import { expect, test } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addPhoto, deletePhoto, type OwnerPhoto } from '../src/owner/photos';

/**
 * addPhoto and deletePhoto against a stand-in Supabase client: what happens to
 * the uploaded files when the photo row's write fails or its answer is lost.
 */

type Answer = { data: unknown; error: { code?: string; message: string } | null; status: number };

interface FakeOptions {
  /** The insert's answer, or 'network' for a request that never got one. */
  insert: Answer | 'network';
  /** The lookup by full_path after an unclear insert. */
  lookup?: Answer;
  /** How many storage.remove calls fail before one succeeds (Infinity: all fail). */
  removeFailures?: number;
}

const ROW = { id: 'p1', position: 4, thumb_path: 't/x-thumb.webp', full_path: 't/x-full.webp', caption: null, signed_by: null };

function fakeClient(opts: FakeOptions) {
  const calls = { uploaded: [] as string[], removed: [] as string[][], lookups: [] as string[], deleted: [] as string[] };
  let removeFailures = opts.removeFailures ?? 0;
  const storage = {
    upload: async (path: string) => {
      calls.uploaded.push(path);
      return { data: { path }, error: null };
    },
    remove: async (paths: string[]) => {
      calls.removed.push(paths);
      if (removeFailures-- > 0) return { data: null, error: { message: 'fetch failed' } };
      return { data: paths.map((name) => ({ name })), error: null };
    },
  };
  const photos = {
    insert: () => ({
      select: () => ({
        single: async () => {
          if (opts.insert === 'network') throw new TypeError('fetch failed');
          return opts.insert;
        },
      }),
    }),
    select: () => ({
      eq: (_col: string, value: string) => ({
        maybeSingle: async () => {
          calls.lookups.push(value);
          return opts.lookup ?? { data: null, error: null, status: 200 };
        },
      }),
    }),
    delete: () => ({
      eq: async (_col: string, id: string) => {
        calls.deleted.push(id);
        return { error: null };
      },
    }),
  };
  const client = {
    storage: { from: () => storage },
    schema: () => ({ from: () => photos }),
  } as unknown as SupabaseClient;
  return { client, calls };
}

const prepared = { full: new Blob(['f']), thumb: new Blob(['t']), width: 1, height: 1 };

test.describe('adding a photo when the row write fails', () => {
  test('a refusal from the database removes the uploaded files', async () => {
    const { client, calls } = fakeClient({ insert: { data: null, error: { code: 'P0001', message: 'tree_photo_limit' }, status: 400 } });
    const result = await addPhoto('t', prepared, client);
    expect(result).toEqual({ ok: false, message: 'This tree is full: it holds 20 photos. Delete one to add another.' });
    expect(calls.lookups).toEqual([]);
    expect(calls.removed).toEqual([calls.uploaded]);
  });

  test('a lost answer, and the row is there after all: the photo counts as added and keeps its files', async () => {
    const { client, calls } = fakeClient({ insert: 'network', lookup: { data: ROW, error: null, status: 200 } });
    const result = await addPhoto('t', prepared, client);
    expect(result).toEqual({
      ok: true,
      value: { id: 'p1', position: 4, thumbPath: 't/x-thumb.webp', fullPath: 't/x-full.webp', caption: null, signedBy: null },
    });
    expect(calls.lookups).toEqual([calls.uploaded[1]]);
    expect(calls.removed).toEqual([]);
  });

  test('a server error, and the row is not there: the files are removed', async () => {
    const { client, calls } = fakeClient({ insert: { data: null, error: { message: 'upstream timeout' }, status: 504 } });
    const result = await addPhoto('t', prepared, client);
    expect(result.ok).toBe(false);
    expect(calls.lookups).toHaveLength(1);
    expect(calls.removed).toEqual([calls.uploaded]);
  });

  test('a lost answer and the lookup fails too: the files stay, since a row may point at them', async () => {
    const { client, calls } = fakeClient({ insert: 'network', lookup: { data: null, error: { message: 'fetch failed' }, status: 0 } });
    const result = await addPhoto('t', prepared, client);
    expect(result).toEqual({ ok: false, message: 'Something went wrong. Check your connection and try again.' });
    expect(calls.lookups.length).toBeGreaterThan(0);
    expect(calls.removed).toEqual([]);
  });
});

test.describe('deleting a photo', () => {
  const photo: OwnerPhoto = { id: 'p1', position: 1, thumbPath: 't/a-thumb.webp', fullPath: 't/a-full.webp', caption: null, signedBy: null };

  test('a failed file removal is tried again until it works', async () => {
    const { client, calls } = fakeClient({ insert: 'network', removeFailures: 2 });
    expect(await deletePhoto(photo, client)).toEqual({ ok: true, value: { leftover: [] } });
    expect(calls.deleted).toEqual(['p1']);
    expect(calls.removed).toHaveLength(3);
  });

  test('when the files never go, the result says which are left', async () => {
    const { client, calls } = fakeClient({ insert: 'network', removeFailures: Infinity });
    expect(await deletePhoto(photo, client)).toEqual({ ok: true, value: { leftover: ['t/a-thumb.webp', 't/a-full.webp'] } });
    expect(calls.removed).toHaveLength(3);
  });
});
