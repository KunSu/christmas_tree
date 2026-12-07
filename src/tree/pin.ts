/** Same rule as set_tree_pin: exactly 4 ASCII digits. */
export const isPin = (value: string): boolean => /^[0-9]{4}$/.test(value);

export const PIN_LENGTH = 4;

/**
 * The visitor's PIN for one tree, kept in an httpOnly cookie for 30 days so
 * the page can ask get_tree for the tree on the server. Per host: a tree's own
 * domain keeps its own.
 */
export const pinCookieName = (slug: string) => `tree_pin_${slug}`;

export const PIN_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/** The line under the PIN boxes: a lock (with minutes left, rounded up) wins over "wrong". */
export function pinNotice(state: { wrong: boolean; lockedUntil: string | null }, now: Date): string | null {
  if (state.lockedUntil) {
    const ms = Date.parse(state.lockedUntil) - now.getTime();
    if (ms > 0) {
      const minutes = Math.ceil(ms / 60_000);
      return `Too many tries. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
    }
  }
  return state.wrong ? 'Wrong PIN' : null;
}
