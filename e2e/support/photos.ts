import { loadEnvConfig } from '@next/env';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { storagePublicUrl } from '../../src/tree/lookup';
import type { TestOwner } from './auth';
import { muteMedia } from './media';
import { gradientPng } from './png';

loadEnvConfig(process.cwd());
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const BUCKET = 'christmas-tree';

/** Secret-key client: sees every row and file, for setting up and checking from outside the page. */
const admin = () =>
  createClient(SUPABASE_URL, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

/**
 * Placeholder files at these paths: the photo insert trigger refuses a row
 * whose files are not in Storage. A few bytes each; Storage URLs are answered
 * locally anyway. `removeOwnerFiles` takes them away again.
 */
export async function putPlaceholderFiles(paths: string[]) {
  const storage = admin().storage.from(BUCKET);
  await Promise.all(
    paths.map(async (path) => {
      const { error } = await storage.upload(path, new Blob(['placeholder'], { type: 'image/webp' }), { contentType: 'image/webp', upsert: true });
      if (error) throw new Error(`upload ${path}: ${error.message}`);
    }),
  );
}

/**
 * Photo rows straight into the database, after placeholder files for their
 * paths. One insert per row, in order (positions 1, 2…): a single insert of
 * them all would hold the photo trigger's global lock long enough to deadlock
 * with other workers' writes. Captions are `${prefix} 1`, `${prefix} 2`…, or
 * none when `prefix` is null. With `signedBy`, every second photo carries
 * that signature.
 */
export async function insertPhotoRows(treeId: string, count: number, prefix: string | null = 'Row', signedBy?: string) {
  const rows = Array.from({ length: count }, (_, i) => {
    const name = crypto.randomUUID();
    return {
      tree_id: treeId,
      thumb_path: `${treeId}/${name}-thumb.webp`,
      full_path: `${treeId}/${name}-full.webp`,
      caption: prefix === null ? null : `${prefix} ${i + 1}`,
      ...(signedBy && i % 2 === 1 ? { signed_by: signedBy } : {}),
    };
  });
  await putPlaceholderFiles(rows.flatMap((r) => [r.thumb_path, r.full_path]));
  for (const row of rows) {
    const { error } = await admin().schema('christmas_tree').from('photos').insert(row);
    if (error) throw new Error(`insert ${row.caption ?? 'row'}: ${error.message}`);
  }
}

interface PhotoRowInDb {
  id: string;
  position: number;
  thumb_path: string;
  full_path: string;
  caption: string | null;
  signed_by: string | null;
}

export async function photoRows(treeId: string): Promise<PhotoRowInDb[]> {
  const { data, error } = await admin()
    .schema('christmas_tree')
    .from('photos')
    .select('id, position, thumb_path, full_path, caption, signed_by')
    .eq('tree_id', treeId)
    .order('position');
  if (error) throw new Error(`photos: ${error.message}`);
  return data;
}

/** Files in the tree's Storage folder, with the mime type Storage recorded. */
export async function treeFiles(treeId: string): Promise<{ name: string; mimetype: string | undefined; size: number | undefined }[]> {
  const { data, error } = await admin().storage.from(BUCKET).list(treeId, { limit: 100 });
  if (error) throw new Error(`list ${treeId}: ${error.message}`);
  return data.map((f) => ({ name: `${treeId}/${f.name}`, mimetype: f.metadata?.mimetype, size: f.metadata?.size }));
}

export async function download(path: string): Promise<Buffer> {
  const { data, error } = await admin().storage.from(BUCKET).download(path);
  if (error) throw new Error(`download ${path}: ${error.message}`);
  return Buffer.from(await data.arrayBuffer());
}

/** Removes every file of the owner's trees. Call before deleteTestOwner (which drops the rows). */
export async function removeOwnerFiles(owner: TestOwner) {
  const db = admin();
  const { data: trees } = await db.schema('christmas_tree').from('trees').select('id').eq('owner_id', owner.id);
  await Promise.all(
    (trees ?? []).map(async ({ id }) => {
      const files = await treeFiles(id);
      if (files.length) await db.storage.from(BUCKET).remove(files.map((f) => f.name));
    }),
  );
}

/** Answer every Storage public URL with one small local picture: no Supabase egress. */
export async function serveAnyStorageLocally(page: Page) {
  const png = gradientPng(300, 400, [40, 70, 190]);
  await page.route(`${storagePublicUrl(SUPABASE_URL, '')}**`, (route) =>
    route
      .fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png })
      .catch(() => {}),
  );
}

/** A second browser with the same device and nobody signed in: anyone else with the link. */
export async function visitorPage(browser: Browser) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
  await muteMedia(context);
  const page = await context.newPage();
  await serveAnyStorageLocally(page);
  return page;
}

/** Size and chunks of a WebP file, read from its RIFF header. */
export function webpInfo(buf: Buffer): { width: number; height: number; chunks: string[] } {
  expect(buf.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(buf.subarray(8, 12).toString('ascii')).toBe('WEBP');
  const chunks: string[] = [];
  let width = 0;
  let height = 0;
  for (let o = 12; o + 8 <= buf.length; ) {
    const type = buf.subarray(o, o + 4).toString('ascii');
    const size = buf.readUInt32LE(o + 4);
    const d = o + 8;
    chunks.push(type);
    if (type === 'VP8X') {
      width = 1 + buf.readUIntLE(d + 4, 3);
      height = 1 + buf.readUIntLE(d + 7, 3);
    } else if (type === 'VP8 ' && !width) {
      width = buf.readUInt16LE(d + 6) & 0x3fff;
      height = buf.readUInt16LE(d + 8) & 0x3fff;
    } else if (type === 'VP8L' && !width) {
      const bits = buf.readUInt32LE(d + 1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    }
    o = d + size + (size % 2);
  }
  return { width, height, chunks };
}
