import 'server-only';
import { createClient, type PostgrestError, type SupabaseClient } from '@supabase/supabase-js';
import { dashboardFetch } from './fixtureSeam';
import type { DashboardOwner } from './gate';
import type { DashboardSnapshot, LoadResult, PhotoRow, SizesReading, TreeRow, UserRow, WishlistRow } from './types';

// The Data API returns at most this many rows per request; keep paging until
// a page comes back short. Every paged read is ordered by its primary key:
// without a stable order, pages can skip or repeat rows.
const PAGE_SIZE = 1000;

// Imported trees (not made through the product): excluded by slug, a filter
// only, never selected or sent anywhere.
const IMPORTED_SLUGS = ['demo', 'minnie', 'rose'];

/** Pages a PostgREST query (built fresh per page) until a short page ends it. */
async function pageAll<Row>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: PostgrestError | null }>,
): Promise<Row[]> {
  const rows: Row[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
    from += PAGE_SIZE;
  }
}

/** Pages `auth.admin.listUsers`, which pages by number, not offset. */
async function listAllUsers(admin: SupabaseClient): Promise<UserRow[]> {
  const users: UserRow[] = [];
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw new Error(error.message);
    const batch = data.users ?? [];
    for (const u of batch) users.push({ id: u.id, email: u.email ?? null, createdAt: u.created_at });
    if (batch.length < PAGE_SIZE) return users;
    page += 1;
  }
}

type DashboardDb = ReturnType<SupabaseClient['schema']>;

/** `christmas_tree.dashboard_sizes()`: distinct states for "not applied yet" vs. a real failure. */
async function readSizes(db: DashboardDb): Promise<SizesReading> {
  const { data, error } = await db.rpc('dashboard_sizes');
  if (error) {
    if (error.code === 'PGRST202' || /does not exist/i.test(error.message)) return { state: 'missing' };
    return { state: 'error' };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row.db_bytes !== 'number' && typeof row.db_bytes !== 'string') return { state: 'error' };
  return { state: 'ok', dbBytes: Number(row.db_bytes), storageBytes: Number(row.storage_bytes) };
}

interface WishlistRaw {
  first_name: string;
  last_name: string;
  email: string;
  country: string | null;
  created_at: string;
}

interface TreeRaw {
  id: string;
  owner_id: string;
  created_at: string;
  deleted_at: string | null;
}

interface PhotoRaw {
  tree_id: string;
  created_at: string;
}

/** Reads everything the Dashboard needs, server-side, with the secret key. */
export async function loadDashboard(owner: DashboardOwner): Promise<LoadResult> {
  void owner;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) return { state: 'no-secret-key' };

  // A fixture build reads through the test-only hook's fetch, or not at all.
  const fetchImpl = dashboardFetch();
  if (fetchImpl === null) {
    console.error('loadDashboard: fixture build without its fixture fetch; nothing read');
    return { state: 'error' };
  }

  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  });
  const db = () => admin.schema('christmas_tree');
  const importedList = `(${IMPORTED_SLUGS.join(',')})`;

  try {
    const [wishlistRaw, treesRaw, photosRaw, sitePhotoCountResult, sizes, users] = await Promise.all([
      pageAll<WishlistRaw>((from, to) =>
        db().from('wishlist').select('first_name,last_name,email,country,created_at').order('id').range(from, to),
      ),
      pageAll<TreeRaw>((from, to) =>
        db()
          .from('trees')
          .select('id,owner_id,created_at,deleted_at')
          .not('slug', 'in', importedList)
          .order('id')
          .range(from, to),
      ),
      // Inner-joins trees so an imported tree's photos never come back, without
      // a second round trip. The embed is empty: it filters, and no tree column
      // (the slug least of all) comes back.
      pageAll<PhotoRaw>((from, to) =>
        db()
          .from('photos')
          .select('tree_id,created_at,trees!inner()')
          .not('trees.slug', 'in', importedList)
          .order('id')
          .range(from, to) as unknown as PromiseLike<{ data: PhotoRaw[] | null; error: PostgrestError | null }>,
      ),
      // Every photo row on the site, imported trees included: what the 1500 limit counts.
      db().from('photos').select('*', { count: 'exact', head: true }),
      readSizes(db()),
      listAllUsers(admin),
    ]);

    if (sitePhotoCountResult.error) throw new Error(sitePhotoCountResult.error.message);

    const wishlist: WishlistRow[] = wishlistRaw.map((r) => ({
      firstName: r.first_name,
      lastName: r.last_name,
      email: r.email,
      country: r.country,
      createdAt: r.created_at,
    }));
    const trees: TreeRow[] = treesRaw.map((r) => ({
      id: r.id,
      ownerId: r.owner_id,
      createdAt: r.created_at,
      deletedAt: r.deleted_at,
    }));
    const photos: PhotoRow[] = photosRaw.map((r) => ({ treeId: r.tree_id, createdAt: r.created_at }));

    const snapshot: DashboardSnapshot = {
      wishlist,
      users,
      trees,
      photos,
      sitePhotoCount: sitePhotoCountResult.count ?? 0,
      sizes,
    };
    return { state: 'ok', snapshot };
  } catch (e) {
    // No row data or secrets in logs: a message only.
    console.error('loadDashboard failed:', e instanceof Error ? e.message : String(e));
    return { state: 'error' };
  }
}
