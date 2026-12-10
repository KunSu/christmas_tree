import 'server-only';
import { createClient, type PostgrestError, type SupabaseClient } from '@supabase/supabase-js';
import { dashboardFetch } from './fixtureSeam';
import { laDay } from './metrics';
import { pageByNumber, pageByOffset } from './paging';
import { READING_CHECKS, READING_FUNCTIONS, READING_KEYS, readingArgs, type ReadingArgs } from './readings';
import type { DashboardOwner } from './gate';
import type {
  DashboardSnapshot,
  EventsSummaryReading,
  LoadResult,
  PhotoRow,
  Reading,
  Readings,
  SizesReading,
  TreeRow,
  UserRow,
  WishlistRow,
} from './types';

// Imported trees (not made through the product): excluded by slug, a filter
// only, never selected or sent anywhere.
const IMPORTED_SLUGS = ['demo', 'minnie', 'rose'];

/**
 * Pages a PostgREST query (built fresh per page) until an empty page (see
 * ./paging). Every paged read is ordered by its primary key: without a stable
 * order, pages can skip or repeat rows.
 */
function pageAll<Row>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: PostgrestError | null }>,
): Promise<Row[]> {
  return pageByOffset(async (from, to) => {
    const { data, error } = await fetchPage(from, to);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
}

/** Pages `auth.admin.listUsers`, which pages by number, not offset. */
function listAllUsers(admin: SupabaseClient): Promise<UserRow[]> {
  return pageByNumber(async (page, perPage) => {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    return (data.users ?? []).map((u) => ({ id: u.id, email: u.email ?? null, createdAt: u.created_at }));
  });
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

/** `christmas_tree.events_summary()`: distinct states for "not applied yet" vs. a real failure. */
async function readEventsSummary(db: DashboardDb): Promise<EventsSummaryReading> {
  const { data, error } = await db.rpc('events_summary');
  if (error) {
    if (error.code === 'PGRST202' || /does not exist/i.test(error.message)) return { state: 'missing' };
    return { state: 'error' };
  }
  // A scalar jsonb function: PostgREST answers the value itself, not a row array.
  const doc = Array.isArray(data) ? data[0] : data;
  const byNameRaw = doc && typeof doc === 'object' ? (doc as Record<string, unknown>).by_name : null;
  const turnedAwayRaw = doc && typeof doc === 'object' ? (doc as Record<string, unknown>).turned_away : null;
  const eventsBytesRaw = doc && typeof doc === 'object' ? (doc as Record<string, unknown>).events_bytes : null;
  if (!Array.isArray(byNameRaw) || !Array.isArray(turnedAwayRaw)) return { state: 'error' };
  if (typeof eventsBytesRaw !== 'number' && typeof eventsBytesRaw !== 'string') return { state: 'error' };
  return {
    state: 'ok',
    byName: byNameRaw.map((r) => {
      const row = r as Record<string, unknown>;
      return { name: String(row.name), count7d: Number(row.count_7d ?? 0), lastAt: (row.last_at as string | null) ?? null };
    }),
    turnedAway: turnedAwayRaw.map((r) => {
      const row = r as Record<string, unknown>;
      return { day: String(row.day), reason: row.reason as 'server_busy' | 'too_frequent', count: Number(row.count ?? 0) };
    }),
    eventsBytes: Number(eventsBytesRaw),
  };
}

/**
 * One reading function (./readings.ts): its document, checked against its
 * type, in the same three states as the summary read. A document of the
 * wrong shape is an error, never a partial reading.
 */
async function readReading<T>(
  db: DashboardDb,
  fn: string,
  args: ReadingArgs,
  check: (doc: unknown) => doc is T,
): Promise<Reading<T>> {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    if (error.code === 'PGRST202' || /does not exist/i.test(error.message)) return { state: 'missing' };
    console.error(`loadDashboard: ${fn} failed:`, error.code ?? 'no code');
    return { state: 'error' };
  }
  if (!check(data)) {
    console.error(`loadDashboard: ${fn} answered a document of another shape`);
    return { state: 'error' };
  }
  return { state: 'ok', result: data };
}

/** Every reading function, in parallel, each on its own: one failing marks only its own metrics. */
async function readReadings(db: () => DashboardDb, args: ReadingArgs): Promise<Readings> {
  const read = <K extends keyof Readings>(key: K) =>
    readReading(db(), READING_FUNCTIONS[key], args, READING_CHECKS[key]).then((r) => [key, r] as const);
  return Object.fromEntries(await Promise.all(READING_KEYS.map(read))) as Readings;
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
  purge_claimed_at: string | null;
}

interface PhotoRaw {
  tree_id: string;
  created_at: string;
}

/** Reads everything the Dashboard needs, server-side, with the secret key. */
export async function loadDashboard(owner: DashboardOwner): Promise<LoadResult> {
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
    const [wishlistRaw, treesRaw, photosRaw, sitePhotoCountResult, sizes, eventsSummary, readings, users] = await Promise.all([
      pageAll<WishlistRaw>((from, to) =>
        db().from('wishlist').select('first_name,last_name,email,country,created_at').order('id').range(from, to),
      ),
      pageAll<TreeRaw>((from, to) =>
        db()
          .from('trees')
          .select('id,owner_id,created_at,deleted_at,purge_claimed_at')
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
      readEventsSummary(db()),
      readReadings(db, readingArgs(laDay(new Date()), owner.internalIds)),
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
      purgeClaimedAt: r.purge_claimed_at,
    }));
    const photos: PhotoRow[] = photosRaw.map((r) => ({ treeId: r.tree_id, createdAt: r.created_at }));

    const snapshot: DashboardSnapshot = {
      wishlist,
      users,
      trees,
      photos,
      sitePhotoCount: sitePhotoCountResult.count ?? 0,
      sizes,
      eventsSummary,
      readings,
    };
    return { state: 'ok', snapshot };
  } catch (e) {
    // No row data or secrets in logs: a message only.
    console.error('loadDashboard failed:', e instanceof Error ? e.message : String(e));
    return { state: 'error' };
  }
}
