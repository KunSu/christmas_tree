import { randomUUID } from 'node:crypto';
import { loadEnvConfig } from '@next/env';
import type { BrowserContext } from '@playwright/test';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NEW_BASE_URL } from './urls';

loadEnvConfig(process.cwd());
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY!;

const admin = () => {
  if (!SECRET_KEY) throw new Error('SUPABASE_SECRET_KEY must be set (.env.local) for owner E2E tests');
  return createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
};

/**
 * A throwaway owner. The session comes from the admin API (a magic-link token
 * verified on the spot, no email sent), never from Google. `client` acts as
 * this owner through the Data API, the same door the site uses.
 */
export interface TestOwner {
  id: string;
  email: string;
  /** Auth cookies exactly as @supabase/ssr writes them. */
  cookies: { name: string; value: string }[];
  client: SupabaseClient;
}

export async function createTestOwner(): Promise<TestOwner> {
  const email = `e2e-owner-${randomUUID()}@example.com`;
  const { data: created, error: createError } = await admin().auth.admin.createUser({ email, email_confirm: true });
  if (createError) throw new Error(`createUser: ${createError.message}`);

  const { data: link, error: linkError } = await admin().auth.admin.generateLink({ type: 'magiclink', email });
  if (linkError) throw new Error(`generateLink: ${linkError.message}`);

  // Verify the token with the same SSR client the site uses, so the cookies
  // come out in its format (name, base64 encoding, chunking).
  const jar = new Map<string, string>();
  const ssr = createServerClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { data: verified, error: verifyError } = await ssr.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
  if (verifyError || !verified.session) throw new Error(`verifyOtp: ${verifyError?.message ?? 'no session'}`);

  const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${verified.session.access_token}` } },
  });
  return { id: created.user.id, email, cookies: [...jar].map(([name, value]) => ({ name, value })), client };
}

/** Puts the owner's session into the browser, as if they had just signed in. */
export async function signIn(context: BrowserContext, owner: TestOwner) {
  await context.addCookies(owner.cookies.map((c) => ({ ...c, url: NEW_BASE_URL, sameSite: 'Lax' as const })));
}

/** Creates trees as the owner, through create_tree like the site does. Returns their slugs. */
export async function createTrees(owner: TestOwner, names: string[]): Promise<string[]> {
  const slugs: string[] = [];
  for (const name of names) {
    const { data, error } = await owner.client.schema('christmas_tree').rpc('create_tree', { name });
    if (error) throw new Error(`create_tree(${name}): ${error.message}`);
    slugs.push((data as { slug: string }).slug);
  }
  return slugs;
}

/** Collapses one of the owner's trees (the owner's own update, as ticket 08 will do it). */
export async function collapseTree(owner: TestOwner, slug: string) {
  const { error } = await owner.client.schema('christmas_tree').from('trees').update({ deleted_at: new Date().toISOString() }).eq('slug', slug);
  if (error) throw new Error(`collapse ${slug}: ${error.message}`);
}

/** The owner's trees as they are in the database, oldest first. */
export async function ownedTrees(owner: TestOwner): Promise<{ slug: string; name: string }[]> {
  const { data, error } = await owner.client.schema('christmas_tree').from('trees').select('slug, name').order('created_at');
  if (error) throw new Error(`read trees: ${error.message}`);
  return data;
}

/** Removes the owner's trees and then the owner. Safe to call twice. */
export async function deleteTestOwner(owner: TestOwner) {
  const db = admin();
  const { error: treesError } = await db.schema('christmas_tree').from('trees').delete().eq('owner_id', owner.id);
  if (treesError) throw new Error(`delete trees: ${treesError.message}`);
  const { error } = await db.auth.admin.deleteUser(owner.id);
  if (error && error.status !== 404) throw new Error(`deleteUser: ${error.message}`);
}
