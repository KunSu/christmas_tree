/** An owner's tree as their own pages need it (read through RLS: own trees only). */
export interface OwnedTree {
  id: string;
  slug: string;
  /** The recipient, shown as "For <name>". */
  name: string;
  collapsed: boolean;
}

/** Same rule as trees_name_check: 1-30 characters (code points), no control characters. */
export const MAX_TREE_NAME = 30;

/** Same as create_tree's limit (collapsed trees count). */
export const MAX_TREES = 3;

export type SignInDestination = { kind: 'name-first-tree' } | { kind: 'redirect'; path: string };

/**
 * Where a signed-in owner goes: no trees, name the first one; one visible
 * tree, straight into it; otherwise the list. A single collapsed tree goes to
 * the list too, since its own page only says it has been put away.
 */
export function destinationAfterSignIn(trees: Pick<OwnedTree, 'slug' | 'collapsed'>[]): SignInDestination {
  if (trees.length === 0) return { kind: 'name-first-tree' };
  if (trees.length === 1 && !trees[0].collapsed) return { kind: 'redirect', path: `/t/${trees[0].slug}` };
  return { kind: 'redirect', path: '/trees' };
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
  if (error.message === 'tree_limit') return 'You already have 3 trees, and that’s the limit.';
  if (error.code === '23514' && error.message?.includes('trees_name_check')) return TOO_LONG;
  return 'Something went wrong. Please try again.';
}
