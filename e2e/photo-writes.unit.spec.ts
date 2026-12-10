import { expect, test } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addPhoto, deletePhoto, ORPHAN_MIN_AGE_MS, sweepOrphans, type OwnerPhoto } from '../src/owner/photos';

/**
 * addPhoto, deletePhoto and sweepOrphans against a stand-in Supabase client:
 * which files stay in Storage when a write fails or its answer is lost, and
 * which ones a later sweep removes.
 */

type Answer = { data: unknown; error: { code?: string; message: string } | null; status: number };
type StoredFile = { name: string; id: string | null; created_at: string | null };

interface FakeOptions {
  /** The insert's answer, or 'network' for a request that never got one. */
  insert?: Answer | 'network';
  /** Per upload (in order): 'network' throws, a number is a Storage error with that HTTP status (0: no response). */
  uploads?: ('ok' | 'network' | number | { status: number; code: string })[];
  /** How many storage.remove calls fail before one succeeds (Infinity: all fail). */
  removeFailures?: number;
  /** What storage.list returns for the folder, or 'error'. */
  folder?: StoredFile[] | 'error';
  /** The tree's photo rows, or 'error'. */
  rows?: { thumb_path: string; full_path: string }[] | 'error';
}

function storageError(status: number, code?: string) {
  // Mirrors storage-js: an API error carries the HTTP status (and Storage's code when its answer had one), an unknown (network) one does not.
  return status ? { name: 'StorageApiError', message: `HTTP ${status}`, status, code } : { name: 'StorageUnknownError', message: 'fetch failed' };
}

function fakeClient(opts: FakeOptions) {
  const calls = { uploaded: [] as string[], removed: [] as string[][], deleted: [] as string[], listed: 0 };
  let removeFailures = opts.removeFailures ?? 0;
  const uploads = [...(opts.uploads ?? [])];
  const storage = {
    upload: async (path: string) => {
      const how = uploads.shift() ?? 'ok';
      if (how === 'network') throw new TypeError('fetch failed');
      if (typeof how === 'number') return { data: null, error: storageError(how) };
      if (typeof how === 'object') return { data: null, error: storageError(how.status, how.code) };
      calls.uploaded.push(path);
      return { data: { path }, error: null };
    },
    remove: async (paths: string[]) => {
      calls.removed.push(paths);
      if (removeFailures-- > 0) return { data: null, error: { message: 'fetch failed' } };
      return { data: paths.map((name) => ({ name })), error: null };
    },
    list: async () => {
      calls.listed++;
      if (opts.folder === 'error') return { data: null, error: storageError(500) };
      return { data: opts.folder ?? [], error: null };
    },
  };
  const photos = {
    insert: () => ({
      select: () => ({
        single: async () => {
          if (!opts.insert || opts.insert === 'network') throw new TypeError('fetch failed');
          return opts.insert;
        },
      }),
    }),
    select: () => ({
      eq: () => ({
        order: async () => {
          if (opts.rows === 'error') return { data: null, error: { message: 'fetch failed' }, status: 0 };
          const data = (opts.rows ?? []).map((r, i) => ({ id: `p${i}`, position: i + 1, caption: null, signed_by: null, ...r }));
          return { data, error: null, status: 200 };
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
const AGAIN = 'Something went wrong. Check your connection and try again.';

test.describe('adding a photo when a write fails', () => {
  test('a refusal from the database removes the uploaded files', async () => {
    const { client, calls } = fakeClient({ insert: { data: null, error: { code: 'P0001', message: 'tree_photo_limit' }, status: 400 } });
    const result = await addPhoto('t', prepared, client);
    expect(result).toEqual({ ok: false, message: 'This tree is full: it holds 20 photos. Delete one to add another.', stage: 'insert', code: 'tree_photo_limit' });
    expect(calls.uploaded).toHaveLength(2);
    expect(calls.removed).toEqual([calls.uploaded]);
  });

  test('files swept before the row landed: the owner is asked to add the photo again', async () => {
    const { client, calls } = fakeClient({ insert: { data: null, error: { code: 'P0001', message: 'photo_files_missing' }, status: 400 } });
    const result = await addPhoto('t', prepared, client);
    expect(result).toEqual({ ok: false, message: 'The upload was interrupted. Please add this photo again.', stage: 'insert', code: 'photo_files_missing' });
    expect(calls.removed).toEqual([calls.uploaded]);
  });

  test('after a refusal, a failed removal is tried again', async () => {
    const { client, calls } = fakeClient({
      insert: { data: null, error: { code: '23514', message: 'photos_caption_check' }, status: 400 },
      removeFailures: 1,
    });
    expect(await addPhoto('t', prepared, client)).toMatchObject({ ok: false, stage: 'insert', code: '23514' });
    expect(calls.removed).toEqual([calls.uploaded, calls.uploaded]);
  });

  test('a lost answer to the insert keeps the files, since the row may be there', async () => {
    const { client, calls } = fakeClient({ insert: 'network' });
    // No answer, so no code.
    expect(await addPhoto('t', prepared, client)).toEqual({ ok: false, message: AGAIN, stage: 'insert' });
    expect(calls.uploaded).toHaveLength(2);
    expect(calls.removed).toEqual([]);
  });

  test('a server error on the insert keeps the files', async () => {
    const { client, calls } = fakeClient({ insert: { data: null, error: { message: 'upstream timeout' }, status: 504 } });
    // No code of its own: the HTTP status stands in.
    expect(await addPhoto('t', prepared, client)).toEqual({ ok: false, message: AGAIN, stage: 'insert', code: '504' });
    expect(calls.removed).toEqual([]);
  });

  test('a lost answer to an upload keeps the file already up, and stops before the insert', async () => {
    for (const lost of ['network', 0] as const) {
      const { client, calls } = fakeClient({ uploads: ['ok', lost] });
      expect(await addPhoto('t', prepared, client)).toEqual({ ok: false, message: AGAIN, stage: 'upload' });
      expect(calls.uploaded).toHaveLength(1);
      expect(calls.removed, String(lost)).toEqual([]);
    }
  });

  test('an upload Storage refuses removes the file already up', async () => {
    const { client, calls } = fakeClient({ uploads: ['ok', 403] });
    expect(await addPhoto('t', prepared, client)).toEqual({ ok: false, message: AGAIN, stage: 'upload', code: '403' });
    expect(calls.removed).toEqual([calls.uploaded]);
  });
});

test('Storage\'s own code is kept when its answer has one', async () => {
  const { client } = fakeClient({ uploads: [{ status: 409, code: 'ResourceAlreadyExists' }] });
  expect(await addPhoto('t', prepared, client)).toEqual({ ok: false, message: AGAIN, stage: 'upload', code: 'ResourceAlreadyExists' });
});

test('a code is only ever a short token: free text from the database is left out', async () => {
  const { client } = fakeClient({ insert: { data: null, error: { code: 'not a code', message: 'new row violates row-level security policy' }, status: 0 } });
  expect(await addPhoto('t', prepared, client)).toEqual({ ok: false, message: AGAIN, stage: 'insert' });
});

test.describe('sweeping files no row points at', () => {
  const NOW = Date.parse('2026-12-01T12:00:00Z');
  const ago = (ms: number) => new Date(NOW - ms).toISOString();
  const file = (name: string, ageMs: number): StoredFile => ({ name, id: `id-${name}`, created_at: ago(ageMs) });
  const OLD = ORPHAN_MIN_AGE_MS + 1000;
  const YOUNG = ORPHAN_MIN_AGE_MS - 1000;

  test('removes old files with no row, keeps files a row points at and files still young', async () => {
    const { client, calls } = fakeClient({
      folder: [file('a-thumb.webp', OLD), file('a-full.webp', OLD), file('lost-thumb.webp', OLD), file('new-thumb.webp', YOUNG), { name: 'sub', id: null, created_at: null }],
      rows: [{ thumb_path: 't/a-thumb.webp', full_path: 't/a-full.webp' }],
    });
    expect(await sweepOrphans('t', { now: NOW }, client)).toEqual(['t/lost-thumb.webp']);
    expect(calls.removed).toEqual([['t/lost-thumb.webp']]);
  });

  test('the age limit can be passed in', async () => {
    const { client } = fakeClient({ folder: [file('x.webp', 5000)], rows: [] });
    expect(await sweepOrphans('t', { now: NOW, minAgeMs: 10_000 }, client)).toEqual([]);
    expect(await sweepOrphans('t', { now: NOW, minAgeMs: 1000 }, client)).toEqual(['t/x.webp']);
  });

  test('removes nothing when the rows cannot be read', async () => {
    const { client, calls } = fakeClient({ folder: [file('x.webp', OLD)], rows: 'error' });
    expect(await sweepOrphans('t', { now: NOW }, client)).toEqual([]);
    expect(calls.removed).toEqual([]);
  });

  test('removes nothing when the folder cannot be read', async () => {
    const { client, calls } = fakeClient({ folder: 'error', rows: [] });
    expect(await sweepOrphans('t', { now: NOW }, client)).toEqual([]);
    expect(calls.removed).toEqual([]);
  });

  test('a removal that keeps failing is tried again and reported as not removed', async () => {
    const { client, calls } = fakeClient({ folder: [file('x.webp', OLD)], rows: [], removeFailures: Infinity });
    expect(await sweepOrphans('t', { now: NOW }, client)).toEqual([]);
    expect(calls.removed).toHaveLength(3);
  });
});

test.describe('deleting a photo', () => {
  const photo: OwnerPhoto = { id: 'p1', position: 1, thumbPath: 't/a-thumb.webp', fullPath: 't/a-full.webp', caption: null, signedBy: null };

  test('a failed file removal is tried again until it works', async () => {
    const { client, calls } = fakeClient({ removeFailures: 2 });
    expect(await deletePhoto(photo, client)).toEqual({ ok: true, value: { leftover: [] } });
    expect(calls.deleted).toEqual(['p1']);
    expect(calls.removed).toHaveLength(3);
  });

  test('when the files never go, the result says which are left', async () => {
    const { client, calls } = fakeClient({ removeFailures: Infinity });
    expect(await deletePhoto(photo, client)).toEqual({ ok: true, value: { leftover: ['t/a-thumb.webp', 't/a-full.webp'] } });
    expect(calls.removed).toHaveLength(3);
  });
});
