import { createClient } from '../lib/supabase/server';
import type { StylePreset } from '../tree/types';
import { fromRow, PHOTO_COLUMNS, type OwnerPhoto } from './photos';

/** The tree at /t/<slug> as its owner edits it. */
export interface OwnedTreeForEdit {
  id: string;
  slug: string;
  name: string;
  preset: StylePreset;
  /** When the owner deleted it (ISO), null while it is up. */
  deletedAt: string | null;
  /** Visitors need a PIN to open it. */
  hasPin: boolean;
  /** In hanging order (position 1 first). */
  photos: OwnerPhoto[];
}

/**
 * The tree, if the signed-in user owns it; null for everyone else (visitors
 * and other owners), who get the visitor view. RLS returns own trees only.
 */
export async function loadOwnedTree(slug: string): Promise<OwnedTreeForEdit | null> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims.sub) return null;

  const { data: tree, error } = await supabase
    .schema('christmas_tree')
    .from('trees')
    .select('id, slug, name, style, deleted_at, has_pin')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw new Error(`reading an own tree failed: ${error.message}`); // never the slug: it opens the tree
  if (!tree) return null;

  const { data: photos, error: photosError } = await supabase
    .schema('christmas_tree')
    .from('photos')
    .select(PHOTO_COLUMNS)
    .eq('tree_id', tree.id)
    .order('position');
  if (photosError) throw new Error(`reading photos of tree ${tree.id} failed: ${photosError.message}`);

  return {
    id: tree.id,
    slug: tree.slug,
    name: tree.name,
    preset: tree.style === 'rose' ? 'rose' : 'classic',
    deletedAt: tree.deleted_at,
    hasPin: tree.has_pin,
    photos: photos.map(fromRow),
  };
}
