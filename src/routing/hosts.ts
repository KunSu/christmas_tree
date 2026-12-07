/** The main domain: landing page, sign-in, the owner's pages. */
export const MAIN_HOST = 'minionai-christmas-tree.vercel.app';
export const MAIN_ORIGIN = `https://${MAIN_HOST}`;

/**
 * The dedicated domains and the old domain are not in the repo: they come from
 * server-side environment variables, read on every request. A variable that is
 * not set, or cannot be read, means "no such domain": the proxy then does nothing
 * for it. A bad value is logged once, not on every request.
 *
 *   TREE_HOSTS             JSON, host -> tree slug, e.g. {"host-a.example":"slugA"}
 *   LEGACY_HOSTS           comma-separated old hosts, redirected with a 301
 *   LEGACY_REDIRECT_TARGET absolute URL the old hosts and /legacy go to
 */
const loggedBad = new Set<string>();
function logBadOnce(name: string, raw: string, why: string) {
  if (loggedBad.has(`${name}=${raw}`)) return;
  loggedBad.add(`${name}=${raw}`);
  console.error(`[routing] ${name} ignored: ${why}`);
}

/** Host -> tree slug, shown at the root path of that host. */
export function treeHosts(): Record<string, string> {
  const raw = process.env.TREE_HOSTS;
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a JSON object');
    const hosts: Record<string, string> = {};
    for (const [host, slug] of Object.entries(parsed)) {
      if (typeof slug !== 'string' || !slug) throw new Error(`the slug of "${host}" is not a non-empty string`);
      hosts[host.toLowerCase()] = slug;
    }
    return hosts;
  } catch (error) {
    logBadOnce('TREE_HOSTS', raw, error instanceof Error ? error.message : String(error));
    return {};
  }
}

/** Old hosts; every path on them goes to the legacy redirect target. */
export function legacyHosts(): string[] {
  return (process.env.LEGACY_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

/** Where the old hosts and /legacy lead, or null when not set (or not a URL). */
export function legacyRedirectTarget(): string | null {
  const raw = process.env.LEGACY_REDIRECT_TARGET?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).href;
  } catch {
    logBadOnce('LEGACY_REDIRECT_TARGET', raw, 'not an absolute URL');
    return null;
  }
}

/** Host header without port, lower-cased. */
export const hostOf = (header: string | null) => (header ?? '').toLowerCase().replace(/:\d+$/, '');

/**
 * Where "Make your own tree" points. A tree's own domain has no landing page
 * (its root is the tree), so it links to the main domain; everywhere else the
 * landing page is this site's root.
 */
export const makeYourOwnTreeHref = (host: string) => (treeHosts()[host] ? `${MAIN_ORIGIN}/` : '/');
