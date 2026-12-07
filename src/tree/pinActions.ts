'use server';

import { cookies, headers } from 'next/headers';
import { originFrom } from '../owner/load';
import { loadTree } from './loadTree';
import { isPin, PIN_COOKIE_MAX_AGE, pinCookieName } from './pin';

export type PinResult = { ok: true } | { ok: false; wrong: boolean; lockedUntil: string | null };

/** Same rule as the trees.slug check constraint; also keeps the cookie name plain. */
const SLUG = /^[a-z0-9]{1,32}$/;

/**
 * A visitor's PIN try. get_tree checks it (and counts or locks; the rules live
 * in the database). The right one is kept in an httpOnly cookie for 30 days,
 * on whichever host the visitor is on, and the page reads it from there.
 */
export async function submitTreePin(slug: string, pin: string): Promise<PinResult> {
  // Not a PIN at all cannot be the right one; no need to ask (or count).
  if (typeof slug !== 'string' || !SLUG.test(slug) || typeof pin !== 'string' || !isPin(pin)) {
    return { ok: false, wrong: true, lockedUntil: null };
  }
  const lookup = await loadTree(slug, pin);
  if (lookup.status === 'pin-required') return { ok: false, wrong: lookup.wrong, lockedUntil: lookup.lockedUntil };
  if (lookup.status === 'found') {
    (await cookies()).set(pinCookieName(slug), pin, {
      httpOnly: true,
      // Always on the real site; plain http only on a local test server.
      secure: originFrom(await headers()).startsWith('https:'),
      sameSite: 'lax',
      path: '/',
      maxAge: PIN_COOKIE_MAX_AGE,
    });
  }
  // Found, or deleted / gone meanwhile: the page shows what there is now.
  return { ok: true };
}

/** Drops a PIN cookie that no longer opens the tree (the owner changed it), so reloads stop counting as wrong tries. */
export async function forgetTreePin(slug: string): Promise<void> {
  if (typeof slug !== 'string' || !SLUG.test(slug)) return;
  (await cookies()).delete({ name: pinCookieName(slug), path: '/' });
}
