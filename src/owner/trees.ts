/** An owner's tree as their own pages need it (read through RLS: own trees only). */
export interface OwnedTree {
  id: string;
  slug: string;
  /** The recipient, shown as "For <name>". */
  name: string;
  /** When the Owner deleted it (ISO timestamp from the database); null while it is up. */
  deletedAt: string | null;
  /** Visitors need a PIN to open it. */
  hasPin: boolean;
}

/** Same rule as trees_name_check: 1-30 characters (code points), no control characters. */
export const MAX_TREE_NAME = 30;

/** create_tree's limit: 3 trees in all, deleted ones in their 30 days included (a tree past its 30 days, or removed for good, does not count). */
export const MAX_TREES = 3;

/** A deleted tree can be restored for this long; then the daily cron removes it for good. */
export const KEEP_DELETED_DAYS = 30;

export type SignInDestination = { kind: 'name-first-tree' } | { kind: 'redirect'; path: string };

/**
 * Where a signed-in owner goes: no trees, name the first one; one tree that
 * is up, straight into it; otherwise the list. A single deleted tree goes to
 * the list too, where it can be restored.
 */
export function destinationAfterSignIn(trees: Pick<OwnedTree, 'slug' | 'deletedAt'>[]): SignInDestination {
  if (trees.length === 0) return { kind: 'name-first-tree' };
  if (trees.length === 1 && !trees[0].deletedAt) return { kind: 'redirect', path: `/t/${trees[0].slug}` };
  return { kind: 'redirect', path: '/trees' };
}

const KEEP_DELETED_MS = KEEP_DELETED_DAYS * 24 * 60 * 60 * 1000;

/**
 * No room for another tree: 3 that still take a place, that is not deleted or
 * deleted within the last 30 days (same count as create_tree; a tree past its
 * 30 days is waiting for the daily removal and does not count).
 */
export const treesFull = (trees: Pick<OwnedTree, 'deletedAt'>[], now: Date = new Date()): boolean =>
  trees.filter((t) => !t.deletedAt || now.getTime() - Date.parse(t.deletedAt) <= KEEP_DELETED_MS).length >= MAX_TREES;

/** What a delete box says about the two ways to delete, in one sentence. */
export const DELETE_CHOICES = `Delete keeps the tree for ${KEEP_DELETED_DAYS} days, so you can restore it until then; Delete permanently deletes it right now, photos and all, and it can’t be restored.`;

/** And what a deleted tree still costs. */
export const DELETED_TAKES_A_PLACE = `A deleted tree still takes one of your ${MAX_TREES} places for ${KEEP_DELETED_DAYS} days.`;

/** The words under a disabled New tree button, and what create_tree's tree_limit means. */
export const TREE_LIMIT_NOTE = `You can have up to ${MAX_TREES} trees, and a deleted tree still takes a place for ${KEEP_DELETED_DAYS} days.`;

/**
 * Whether a deleted tree can still be restored at `now`, and the last day it
 * can, in words ("5 January 2027"). The day is taken in UTC so the server and
 * the browser draw the same text.
 */
export function restoreState(deletedAt: string, now: Date): { restorable: boolean; until: string } {
  const end = new Date(Date.parse(deletedAt) + KEEP_DELETED_MS);
  const until = end.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { restorable: now.getTime() <= end.getTime(), until };
}

/** Restore failures (supabase/README.md) in words an owner can act on; never the raw error. */
export function restoreErrorMessage(error: { code?: string; message?: string }): string {
  if (error.message === 'tree_expired') return 'This tree was deleted more than 30 days ago, so it can’t be restored.';
  // tree_purging: being removed for good, by the daily removal or by its owner's Delete permanently.
  if (error.message === 'tree_purging') return 'This tree is being deleted for good, so it can’t be restored.';
  return 'Couldn’t restore the tree. Please try again.';
}

const TOO_LONG = 'Keep the name to 30 characters or fewer.';

export function validateTreeName(input: string): { ok: true; name: string } | { ok: false; message: string } {
  const name = input.trim();
  if (name.length === 0) return { ok: false, message: 'Write who the tree is for.' };
  if ([...name].length > MAX_TREE_NAME) return { ok: false, message: TOO_LONG };
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) return { ok: false, message: 'The name has a character we can’t use.' };
  return { ok: true, name };
}

/** create_tree failures (see supabase/README.md) in words an owner can act on; never the raw error. */
export function createTreeErrorMessage(error: { code?: string; message?: string }): string {
  if (error.message === 'tree_limit') return TREE_LIMIT_NOTE;
  if (error.code === '23514' && error.message?.includes('trees_name_check')) return TOO_LONG;
  return 'Something went wrong. Please try again.';
}
