import { randomUUID } from 'node:crypto';
import { loadEnvConfig } from '@next/env';
import { createClient } from '@supabase/supabase-js';

loadEnvConfig(process.cwd());

const db = () => {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('SUPABASE_SECRET_KEY must be set (.env.local) for the wish list E2E tests');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } })
    .schema('christmas_tree');
};

/** An address no one owns, unique per test; `wishlistRows` and `removeWishlistRows` find it again. */
export const testWishEmail = () => `e2e-wish-${randomUUID()}@example.com`;

/** The rows stored for an email (read with the secret key: nobody else can). */
export async function wishlistRows(email: string) {
  const { data, error } = await db().from('wishlist').select('first_name, last_name, email, country').ilike('email', email);
  if (error) throw new Error(`read wishlist: ${error.message}`);
  return data;
}

export async function removeWishlistRows(email: string) {
  const { error } = await db().from('wishlist').delete().ilike('email', email);
  if (error) throw new Error(`delete wishlist rows: ${error.message}`);
}
