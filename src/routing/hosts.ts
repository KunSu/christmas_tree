/** The main domain: landing page, sign-in, the owner's pages. */
export const MAIN_HOST = 'minionai-christmas-tree.vercel.app';
export const MAIN_ORIGIN = `https://${MAIN_HOST}`;

/** Host -> tree slug, shown at the root path of that host. */
export const TREE_BY_HOST: Record<string, string> = {
  'minionai-christmas-tree-minnie.vercel.app': 'minnie',
  'minionai-christmas-tree-rose.vercel.app': 'rose',
};

/** Old domain; every path goes to the family tree's domain. */
export const LEGACY_HOST = 'christmastree-rose.vercel.app';
export const LEGACY_TARGET = 'https://minionai-christmas-tree-minnie.vercel.app/';

/** Host header without port, lower-cased. */
export const hostOf = (header: string | null) => (header ?? '').toLowerCase().replace(/:\d+$/, '');

/**
 * Where "Make your own tree" points. A tree's own domain has no landing page
 * (its root is the tree), so it links to the main domain; everywhere else the
 * landing page is this site's root.
 */
export const makeYourOwnTreeHref = (host: string) => (TREE_BY_HOST[host] ? `${MAIN_ORIGIN}/` : '/');
