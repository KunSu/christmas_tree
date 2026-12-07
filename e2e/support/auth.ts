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

/**
 * Every owner of one `playwright test` run has this in their e-mail, so the
 * run's teardown removes exactly its own and not another worktree's.
 */
const RUN_ID = process.env.E2E_RUN_ID ?? 'local';

/**
 * Supabase allows only a few magic-link verifications per 5 minutes per IP, and
 * a parallel run would use them all up. So an owner is verified once, and a
 * worker hands the same owner (its trees already removed) to its next test.
 * Tests of one worker run one after another, so no two tests share an owner at
 * the same time. The users themselves go in teardown (e2e/support/teardown.ts).
 */
const idle: TestOwner[] = [];
const handedOut = new Set<string>();

export async function createTestOwner(): Promise<TestOwner> {
  const owner = idle.pop() ?? (await newOwner());
  handedOut.add(owner.id);
  return owner;
}

async function newOwner(): Promise<TestOwner> {
  const email = `e2e-owner-${RUN_ID}-${randomUUID()}@example.com`;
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

/** Creates trees as the owner, one after another (so in this order), through create_tree like the site does. */
export async function createTrees(owner: TestOwner, names: string[]): Promise<{ slug: string; id: string }[]> {
  const trees: { slug: string; id: string }[] = [];
  for (const name of names) {
    const { data, error } = await owner.client.schema('christmas_tree').rpc('create_tree', { name });
    if (error) throw new Error(`create_tree(${name}): ${error.message}`);
    const { slug, id } = data as { slug: string; id: string };
    trees.push({ slug, id });
  }
  return trees;
}

/** Sets a tree's style preset. Owners cannot (only the secret key can), so tests that need a rose tree do it here. */
export async function setTreeStyle(slug: string, style: 'classic' | 'rose') {
  const { error } = await admin().schema('christmas_tree').from('trees').update({ style }).eq('slug', slug);
  if (error) throw new Error(`set style of ${slug}: ${error.message}`);
}

/** Deletes one of the owner's trees with the owner's own update, as the site does. */
export async function deleteTreeAs(owner: TestOwner, slug: string) {
  const { error } = await owner.client.schema('christmas_tree').from('trees').update({ deleted_at: new Date().toISOString() }).eq('slug', slug);
  if (error) throw new Error(`delete ${slug}: ${error.message}`);
}

/** Moves a tree's delete date `days` back (only the secret key can; an owner's delete always gets now()). */
export async function backdateDeletion(slug: string, days: number) {
  const deletedAt = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await admin().schema('christmas_tree').from('trees').update({ deleted_at: deletedAt }).eq('slug', slug);
  if (error) throw new Error(`backdate ${slug}: ${error.message}`);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The last day a deleted tree can be restored, worked out from its delete
 * date in the database by hand (30 days on, UTC, "5 January 2027"), to check
 * the page's wording against.
 */
export async function lastRestoreDay(owner: TestOwner, slug: string): Promise<string> {
  const { data, error } = await owner.client.schema('christmas_tree').from('trees').select('deleted_at').eq('slug', slug).single();
  if (error || !data.deleted_at) throw new Error(`tree ${slug} is not deleted: ${error?.message ?? 'deleted_at is null'}`);
  const end = new Date(new Date(data.deleted_at).getTime() + 30 * 86_400_000);
  return `${end.getUTCDate()} ${MONTHS[end.getUTCMonth()]} ${end.getUTCFullYear()}`;
}

/** The owner's trees as they are in the database, oldest first. */
export async function ownedTrees(owner: TestOwner): Promise<{ slug: string; name: string }[]> {
  const { data, error } = await owner.client.schema('christmas_tree').from('trees').select('slug, name').order('created_at');
  if (error) throw new Error(`read trees: ${error.message}`);
  return data;
}

/** Removes the owner's trees and hands the owner back for this worker's next test. Safe to call twice. */
export async function deleteTestOwner(owner: TestOwner) {
  if (!handedOut.delete(owner.id)) return;
  await removeOwnerTrees(owner.id);
  idle.push(owner);
}

async function removeOwnerTrees(ownerId: string) {
  const { error } = await admin().schema('christmas_tree').from('trees').delete().eq('owner_id', ownerId);
  if (error) throw new Error(`delete trees: ${error.message}`);
}

/** Removes every owner (and their trees) this run made. Run once, after all tests. */
export async function deleteRunOwners() {
  const db = admin();
  const prefix = `e2e-owner-${RUN_ID}-`;
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    for (const user of data.users.filter((u) => u.email?.startsWith(prefix))) {
      await removeOwnerTrees(user.id);
      const { error: deleteError } = await db.auth.admin.deleteUser(user.id);
      if (deleteError && deleteError.status !== 404) throw new Error(`deleteUser: ${deleteError.message}`);
    }
    if (data.users.length < 200) return;
  }
}
