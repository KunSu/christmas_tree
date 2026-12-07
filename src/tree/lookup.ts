import type { StylePreset, Tree } from './types';

/** One photo as `christmas_tree.get_tree(slug)` returns it, ordered by position. */
export interface GetTreePhoto {
  thumb_path: string;
  full_path: string;
  caption: string | null;
  signed_by: string | null;
  position: number;
}

/**
 * `christmas_tree.get_tree(slug, pin)`: null when there is no such tree,
 * `{collapsed: true}` when its owner deleted it (the wire name predates
 * "Delete"), `{pin_required: true}` when it has a PIN and none or the wrong one
 * came (`wrong`) or it is locked after too many tries (`locked_until`),
 * otherwise style and photos.
 */
export type GetTreeResponse =
  | null
  | { collapsed: true }
  | { pin_required: true; wrong?: true; locked_until?: string }
  | { style: string; photos: GetTreePhoto[] };

/** What a visitor sees at /t/<slug>. */
export type TreeLookup =
  | { status: 'found'; tree: Tree }
  | { status: 'deleted' }
  | { status: 'not-found' }
  | { status: 'pin-required'; wrong: boolean; lockedUntil: string | null };

const BUCKET = 'christmas-tree';

/** Public URL of an object in the photo bucket (it has no SELECT policy; public URLs are the only way to read). */
export function storagePublicUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/${path}`;
}

const asPreset = (style: string): StylePreset => (style === 'rose' ? 'rose' : 'classic');

export function lookupFromGetTree(slug: string, response: GetTreeResponse, supabaseUrl: string): TreeLookup {
  if (response === null) return { status: 'not-found' };
  if ('collapsed' in response) return { status: 'deleted' };
  if ('pin_required' in response) {
    return { status: 'pin-required', wrong: response.wrong === true, lockedUntil: response.locked_until ?? null };
  }
  return {
    status: 'found',
    tree: {
      slug,
      // get_tree does not expose the recipient; only the owner's UI shows it.
      name: null,
      preset: asPreset(response.style),
      photos: response.photos.map((p) => ({
        // get_tree exposes no row ids; position is unique within a tree.
        id: `${slug}-${p.position}`,
        position: p.position,
        thumbUrl: storagePublicUrl(supabaseUrl, p.thumb_path),
        fullUrl: storagePublicUrl(supabaseUrl, p.full_path),
        message: p.caption ?? '',
        signature: p.signed_by,
        date: null,
      })),
    },
  };
}
