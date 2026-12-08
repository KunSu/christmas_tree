/**
 * Who may open /dashboard: only the Supabase users listed in the server-side
 * environment variable DASHBOARD_OWNER_IDS (comma-separated user ids), only
 * on the main domain. Everyone else, signed in or not, gets the same 404 as a
 * page that does not exist. Not set, empty or unreadable means nobody.
 *
 * The same ids mark the site owner's own accounts as internal, so their trees
 * and sign-ups stay out of the numbers (metrics doc: is_internal).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The allowed user ids. Entries that are not a UUID are dropped, never matched loosely. */
export function dashboardOwnerIds(raw: string | undefined = process.env.DASHBOARD_OWNER_IDS): string[] {
  return (raw ?? '')
    .split(',')
    .map((id) => id.trim().toLowerCase())
    .filter((id) => UUID.test(id));
}

/**
 * The decision itself. `userId` must come from a verified session (the JWT's
 * `sub` after getClaims), never from anything the browser says on its own.
 */
export function mayOpenDashboard({
  userId,
  ownerIds,
  onTreeHost,
}: {
  userId: string | null | undefined;
  ownerIds: readonly string[];
  onTreeHost: boolean;
}): boolean {
  if (onTreeHost || !userId) return false;
  return ownerIds.includes(userId.toLowerCase());
}
