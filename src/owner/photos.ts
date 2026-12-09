import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '../lib/supabase/client';
import type { PreparedPhoto } from './image';
import { photoErrorCode, photoErrorMessage } from './photoRules';

/** Bucket from supabase/README.md: public, image/webp only, paths '<tree_id>/<random>.webp'. */
export const BUCKET = 'christmas-tree';

/** A photo as its owner edits it (photos row, read through RLS). */
export interface OwnerPhoto {
  id: string;
  position: number;
  thumbPath: string;
  fullPath: string;
  caption: string | null;
  signedBy: string | null;
}

export const PHOTO_COLUMNS = 'id, position, thumb_path, full_path, caption, signed_by';

interface PhotoRow {
  id: string;
  position: number;
  thumb_path: string;
  full_path: string;
  caption: string | null;
  signed_by: string | null;
}

export const fromRow = (r: PhotoRow): OwnerPhoto => ({
  id: r.id,
  position: r.position,
  thumbPath: r.thumb_path,
  fullPath: r.full_path,
  caption: r.caption,
  signedBy: r.signed_by,
});

export type Result<T> = { ok: true; value: T } | { ok: false; message: string };

/** Where adding a photo failed, after the browser prepared it: sending the files, or writing the row. */
export type AddStage = 'upload' | 'insert';
/** A failed add also says where it failed and the raw code, for the photo_upload Event. */
export type AddPhotoResult = { ok: true; value: OwnerPhoto } | { ok: false; message: string; stage: AddStage; code?: string };

const db = (client: SupabaseClient) => client.schema('christmas_tree');

/** Waits between tries of a Storage write: one try now, then one after each delay. */
const RETRY_DELAYS_MS = [400, 1200];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A 4xx answer means the server looked at the write and refused it, so
 * nothing was written. Anything else (no answer, a 5xx, a thrown fetch) leaves
 * it open whether the write went through.
 */
const refused = (status: number | undefined) => status !== undefined && status >= 400 && status < 500;

/**
 * Uploads both files under the tree's folder, then inserts the photo row
 * (the trigger appends it last). Only a clear refusal (4xx) removes the files
 * this call uploaded. When the outcome is unclear (a lost answer, a 5xx, a
 * thrown fetch, for the upload or the insert) the files stay: a row may point
 * at them. `sweepOrphans` removes them later if no row does.
 */
export async function addPhoto(treeId: string, prepared: PreparedPhoto, client: SupabaseClient = createClient()): Promise<AddPhotoResult> {
  const name = crypto.randomUUID();
  const thumbPath = `${treeId}/${name}-thumb.webp`;
  const fullPath = `${treeId}/${name}-full.webp`;
  const storage = client.storage.from(BUCKET);
  const uploaded: string[] = [];
  const options = { contentType: 'image/webp', upsert: false, cacheControl: '31536000' };

  const fail = async (stage: AddStage, error: { code?: string; message?: string }, status: number | undefined): Promise<AddPhotoResult> => {
    if (refused(status) && uploaded.length) {
      const left = await removeFiles(uploaded, client);
      if (left.length) console.error('could not remove uploaded files; the next sweep will', left);
    }
    const code = photoErrorCode(error, status);
    return { ok: false, message: photoErrorMessage(error), stage, ...(code ? { code } : {}) };
  };

  try {
    for (const [path, blob] of [
      [thumbPath, prepared.thumb],
      [fullPath, prepared.full],
    ] as const) {
      const { error } = await storage.upload(path, blob, options);
      if (error) {
        // Storage's own code (e.g. ResourceAlreadyExists) when its answer had one.
        const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined;
        return await fail('upload', { message: error.message, code }, 'status' in error ? (error.status as number) : undefined);
      }
      uploaded.push(path);
    }
  } catch (e) {
    return await fail('upload', { message: e instanceof Error ? e.message : String(e) }, undefined);
  }

  let answer;
  try {
    answer = await db(client)
      .from('photos')
      .insert({ tree_id: treeId, thumb_path: thumbPath, full_path: fullPath })
      .select(PHOTO_COLUMNS)
      .single();
  } catch (e) {
    return await fail('insert', { message: e instanceof Error ? e.message : String(e) }, undefined);
  }
  const { data, error, status } = answer;
  if (data && !error) return { ok: true, value: fromRow(data as PhotoRow) };
  return await fail('insert', error ?? {}, status);
}

/** Saves the note and signature (null when empty). */
export async function savePhotoText(
  photoId: string,
  caption: string | null,
  signedBy: string | null,
  client: SupabaseClient = createClient(),
): Promise<Result<OwnerPhoto>> {
  const { data, error } = await db(client)
    .from('photos')
    .update({ caption, signed_by: signedBy })
    .eq('id', photoId)
    .select(PHOTO_COLUMNS)
    .single();
  if (error || !data) return { ok: false, message: photoErrorMessage(error ?? {}) };
  return { ok: true, value: fromRow(data as PhotoRow) };
}

/** Removes files, trying again after a short wait. Returns the paths still there (empty when all went). */
export async function removeFiles(paths: string[], client: SupabaseClient = createClient()): Promise<string[]> {
  for (const delay of [0, ...RETRY_DELAYS_MS]) {
    if (delay) await sleep(delay);
    try {
      const { error } = await client.storage.from(BUCKET).remove(paths);
      if (!error) return [];
      console.error('could not remove files', paths, error.message);
    } catch (e) {
      console.error('could not remove files', paths, e);
    }
  }
  return paths;
}

/** How old a file with no row must be before a sweep removes it: well past any upload still waiting for its row. */
export const ORPHAN_MIN_AGE_MS = 10 * 60 * 1000;
const LIST_PAGE = 100;

/**
 * Removes files in the tree's folder that no photo row points at and that
 * were created more than `minAgeMs` before `now`: files of a lost or refused
 * insert, of an upload whose answer was lost, or of a delete whose file
 * removal failed. Younger files are left alone, since their row may still be
 * on its way. Removes nothing if the folder or the rows cannot be read.
 * Returns the paths it removed.
 */
export async function sweepOrphans(
  treeId: string,
  { now = Date.now(), minAgeMs = ORPHAN_MIN_AGE_MS }: { now?: number; minAgeMs?: number } = {},
  client: SupabaseClient = createClient(),
): Promise<string[]> {
  const storage = client.storage.from(BUCKET);
  const files: { path: string; createdAt: number }[] = [];
  try {
    for (let offset = 0; ; offset += LIST_PAGE) {
      const { data, error } = await storage.list(treeId, { limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
      if (error || !data) return [];
      // Folders come back with no id; the site never makes any.
      for (const f of data) if (f.id && f.created_at) files.push({ path: `${treeId}/${f.name}`, createdAt: Date.parse(f.created_at) });
      if (data.length < LIST_PAGE) break;
    }
  } catch {
    return [];
  }
  const old = files.filter((f) => now - f.createdAt > minAgeMs);
  if (!old.length) return [];

  const rows = await listPhotos(treeId, client).catch(() => null);
  if (!rows?.ok) return [];
  const used = new Set(rows.value.flatMap((p) => [p.thumbPath, p.fullPath]));
  const orphans = old.map((f) => f.path).filter((p) => !used.has(p));
  if (!orphans.length) return [];
  const left = await removeFiles(orphans, client);
  return orphans.filter((p) => !left.includes(p));
}

/**
 * Deletes the row, then both files, so nothing on the tree points at a
 * missing file. The photo is gone once the row is; `leftover` lists files
 * that could not be removed, for the owner to try again.
 */
export async function deletePhoto(photo: OwnerPhoto, client: SupabaseClient = createClient()): Promise<Result<{ leftover: string[] }>> {
  const { error } = await db(client).from('photos').delete().eq('id', photo.id);
  if (error) return { ok: false, message: photoErrorMessage(error) };
  return { ok: true, value: { leftover: await removeFiles([photo.thumbPath, photo.fullPath], client) } };
}

/** The tree's photos as the database has them now, in hanging order. */
export async function listPhotos(treeId: string, client: SupabaseClient = createClient()): Promise<Result<OwnerPhoto[]>> {
  const { data, error } = await db(client).from('photos').select(PHOTO_COLUMNS).eq('tree_id', treeId).order('position');
  if (error || !data) return { ok: false, message: photoErrorMessage(error ?? {}) };
  return { ok: true, value: (data as PhotoRow[]).map(fromRow) };
}

/** Writes the whole order in one call: ids[0] hangs at the top. */
export async function reorderPhotos(treeId: string, ids: string[], client: SupabaseClient = createClient()): Promise<Result<null>> {
  const { error } = await db(client).rpc('reorder_photos', { tree_id: treeId, photo_ids: ids });
  if (error) return { ok: false, message: photoErrorMessage(error) };
  return { ok: true, value: null };
}

/** Renames the tree ("For <name>"). */
export async function renameTree(treeId: string, name: string, client: SupabaseClient = createClient()): Promise<Result<null>> {
  const { data, error } = await db(client).from('trees').update({ name }).eq('id', treeId).select('id');
  if (error || !data?.length) {
    const tooLong = error?.code === '23514';
    return { ok: false, message: tooLong ? 'Keep the name to 30 characters or fewer.' : 'Something went wrong. Check your connection and try again.' };
  }
  return { ok: true, value: null };
}
