import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '../lib/supabase/client';
import type { PreparedPhoto } from './image';
import { photoErrorMessage } from './photoRules';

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

const db = (client: SupabaseClient) => client.schema('christmas_tree');

/**
 * Uploads both files under the tree's folder, then inserts the photo row
 * (the trigger appends it last). If anything fails after an upload, the
 * uploaded files are removed again so Storage keeps no file without a row.
 */
export async function addPhoto(treeId: string, prepared: PreparedPhoto, client: SupabaseClient = createClient()): Promise<Result<OwnerPhoto>> {
  const name = crypto.randomUUID();
  const thumbPath = `${treeId}/${name}-thumb.webp`;
  const fullPath = `${treeId}/${name}-full.webp`;
  const storage = client.storage.from(BUCKET);
  const uploaded: string[] = [];
  const options = { contentType: 'image/webp', upsert: false, cacheControl: '31536000' };

  const fail = async (error: { code?: string; message?: string }): Promise<Result<OwnerPhoto>> => {
    if (uploaded.length) {
      const { error: removeError } = await storage.remove(uploaded);
      if (removeError) console.error('could not remove uploaded files', uploaded, removeError.message);
    }
    return { ok: false, message: photoErrorMessage(error) };
  };

  try {
    for (const [path, blob] of [
      [thumbPath, prepared.thumb],
      [fullPath, prepared.full],
    ] as const) {
      const { error } = await storage.upload(path, blob, options);
      if (error) return await fail({ message: error.message });
      uploaded.push(path);
    }
    const { data, error } = await db(client)
      .from('photos')
      .insert({ tree_id: treeId, thumb_path: thumbPath, full_path: fullPath })
      .select(PHOTO_COLUMNS)
      .single();
    if (error || !data) return await fail(error ?? {});
    return { ok: true, value: fromRow(data as PhotoRow) };
  } catch (e) {
    return await fail({ message: e instanceof Error ? e.message : String(e) });
  }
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

/** Deletes the row, then both files, so nothing on the tree points at a missing file. */
export async function deletePhoto(photo: OwnerPhoto, client: SupabaseClient = createClient()): Promise<Result<null>> {
  const { error } = await db(client).from('photos').delete().eq('id', photo.id);
  if (error) return { ok: false, message: photoErrorMessage(error) };
  const paths = [photo.thumbPath, photo.fullPath];
  let { error: removeError } = await client.storage.from(BUCKET).remove(paths);
  // One retry for a dropped connection; the photo itself is already gone.
  if (removeError) ({ error: removeError } = await client.storage.from(BUCKET).remove(paths));
  if (removeError) console.error('could not remove files', paths, removeError.message);
  return { ok: true, value: null };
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
