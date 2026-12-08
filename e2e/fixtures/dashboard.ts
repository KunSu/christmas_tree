/**
 * Dashboard fixture data and the matching logic the E2E-only fetch hook
 * (`src/instrumentation.e2e.ts`) uses to answer the loader's reads
 * (`src/dashboard/load.ts`) under E2E_FIXTURES=1, so no real Wish list data
 * reaches a test browser and T6's assertions are exact.
 *
 * Every name, email and id here is obviously fake; `dashfixture.example` (an
 * address nobody owns) marks every row as fixture data, and is also the
 * production-build marker `scripts/check-prod-build.mjs` checks for.
 */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// ------------------------------------------------------------ wish list

/** >1000 rows: enough to force the loader's paging (1000 rows per request) to run twice. */
export const WISHLIST_COUNT = 1200;

const WISHLIST_START = Date.parse('2026-10-01T00:00:00.000Z');
const WISHLIST_STEP_MS = HOUR;
// A deliberate mix: repeated countries, the US (flagged on the Dashboard) and
// null (rows from before the country column, shown as "Unknown").
const COUNTRY_CYCLE: readonly (string | null)[] = ['US', 'US', 'GB', 'CA', 'DE', 'JP', null, 'FR', 'BR', 'US'];

export interface DashboardFixtureWishlistRow {
  first_name: string;
  last_name: string;
  email: string;
  country: string | null;
  created_at: string;
}

/** Oldest first; `WISHLIST_ROWS[i]` is `i` hours after `WISHLIST_START`. */
export const WISHLIST_ROWS: readonly DashboardFixtureWishlistRow[] = Array.from(
  { length: WISHLIST_COUNT },
  (_, i) => ({
    first_name: `Fixture${i}`,
    last_name: 'Wisher',
    email: `e2e-wish-${i}@dashfixture.example`,
    country: COUNTRY_CYCLE[i % COUNTRY_CYCLE.length],
    created_at: new Date(WISHLIST_START + i * WISHLIST_STEP_MS).toISOString(),
  }),
);

/** The exact numbers T6 asserts against: the first and last of >1000 rows, to prove paging reached them both. */
export const WISHLIST_OLDEST = WISHLIST_ROWS[0];
export const WISHLIST_NEWEST = WISHLIST_ROWS[WISHLIST_ROWS.length - 1];

// ------------------------------------------------------------------ trees

const OWNER_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const OWNER_B = 'bbbbbbbb-0000-4000-8000-000000000002';

export interface DashboardFixtureTree {
  id: string;
  owner_id: string;
  created_at: string;
  deleted_at: string | null;
}

export const TREE_OLD_EMPTY = 'cccccccc-0000-4000-8000-000000000001';
export const TREE_OLD_WITH_PHOTO = 'cccccccc-0000-4000-8000-000000000002';
export const TREE_RECENT_EMPTY = 'cccccccc-0000-4000-8000-000000000003';
export const TREE_DELETED = 'cccccccc-0000-4000-8000-000000000004';

/**
 * Created and deleted times are relative to `Date.now()` at import time, not
 * frozen, so "24 h old" and "recent" stay true no matter when the suite runs.
 */
export const TREES: readonly DashboardFixtureTree[] = [
  // Eligible for the empty-tree rate (>= 24h old, not deleted) and empty.
  { id: TREE_OLD_EMPTY, owner_id: OWNER_A, created_at: new Date(Date.now() - 10 * DAY).toISOString(), deleted_at: null },
  // Eligible, but has a photo: not empty.
  { id: TREE_OLD_WITH_PHOTO, owner_id: OWNER_A, created_at: new Date(Date.now() - 9 * DAY).toISOString(), deleted_at: null },
  // Too new (< 24h) to count toward the empty-tree rate at all.
  { id: TREE_RECENT_EMPTY, owner_id: OWNER_B, created_at: new Date(Date.now() - 2 * HOUR).toISOString(), deleted_at: null },
  // Deleted: excluded from every tree number regardless of age or photos.
  { id: TREE_DELETED, owner_id: OWNER_B, created_at: new Date(Date.now() - 20 * DAY).toISOString(), deleted_at: new Date(Date.now() - 5 * DAY).toISOString() },
];

// ----------------------------------------------------------------- photos

export interface DashboardFixturePhoto {
  tree_id: string;
  created_at: string;
}

export const PHOTOS: readonly DashboardFixturePhoto[] = [
  { tree_id: TREE_OLD_WITH_PHOTO, created_at: new Date(Date.now() - 8 * DAY).toISOString() },
];

/** Every photo row on the site, imported trees included: what the 1500 limit counts. 1200 / 1500 = 80%. */
export const SITE_PHOTO_COUNT = 1200;

// ------------------------------------------------------------------ sizes

/** Near the 80% warn threshold on both the database and file storage ceilings. */
export const SIZES = {
  db_bytes: Math.round(500 * 1024 * 1024 * 0.8),
  storage_bytes: Math.round(1024 ** 3 * 0.82),
};

// ------------------------------------------------------------------ users

export interface DashboardFixtureUser {
  id: string;
  email: string;
  created_at: string;
}

export const USERS: readonly DashboardFixtureUser[] = [
  { id: OWNER_A, email: 'owner-a@dashfixture.example', created_at: new Date(Date.now() - 30 * DAY).toISOString() },
  { id: OWNER_B, email: 'owner-b@dashfixture.example', created_at: new Date(Date.now() - 15 * DAY).toISOString() },
  { id: 'dddddddd-0000-4000-8000-000000000003', email: 'owner-c@dashfixture.example', created_at: new Date(Date.now() - 3 * DAY).toISOString() },
];

/** The exact numbers T6 asserts against. */
export const DASHBOARD_FIXTURE_EXPECTED = {
  wishlistTotal: WISHLIST_COUNT,
  wishlistOldestEmail: WISHLIST_OLDEST.email,
  wishlistNewestEmail: WISHLIST_NEWEST.email,
  sitePhotoCount: SITE_PHOTO_COUNT,
  dbBytes: SIZES.db_bytes,
  storageBytes: SIZES.storage_bytes,
};

// ----------------------------------------------------------- the matcher

/** A page of `rows`, honouring the Data API's `offset`/`limit` search params (what `.range()` sends). */
function pageRows<T>(rows: readonly T[], url: URL): T[] {
  const offset = Number(url.searchParams.get('offset') ?? '0');
  const limitParam = url.searchParams.get('limit');
  const limit = limitParam === null ? rows.length : Number(limitParam);
  return rows.slice(offset, offset + limit);
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    ...init,
    headers: { 'content-type': 'application/json', ...init.headers },
  });
}

/**
 * Answers one of the Dashboard's secret-key requests from the fixtures above,
 * or returns null when the request is not one of them (the caller then lets
 * it pass through untouched).
 */
export function answerDashboardRequest(url: URL, init: { method?: string } | undefined): Response | null {
  const method = (init?.method ?? 'GET').toUpperCase();

  if (url.pathname === '/rest/v1/wishlist' && method === 'GET') {
    return jsonResponse(pageRows(WISHLIST_ROWS, url));
  }

  if (url.pathname === '/rest/v1/trees' && method === 'GET') {
    return jsonResponse(pageRows(TREES, url));
  }

  // The site-wide count (head request, no row body) vs. the trees-joined read (GET).
  if (url.pathname === '/rest/v1/photos' && method === 'HEAD') {
    return new Response(null, { status: 200, headers: { 'content-range': `*/${SITE_PHOTO_COUNT}` } });
  }
  if (url.pathname === '/rest/v1/photos' && method === 'GET') {
    return jsonResponse(pageRows(PHOTOS, url));
  }

  if (url.pathname === '/rest/v1/rpc/dashboard_sizes' && method === 'POST') {
    return jsonResponse([SIZES]);
  }

  if (url.pathname === '/auth/v1/admin/users' && method === 'GET') {
    const page = Number(url.searchParams.get('page') ?? '1');
    const perPage = Number(url.searchParams.get('per_page') ?? String(USERS.length));
    const start = (page - 1) * perPage;
    return jsonResponse({ users: USERS.slice(start, start + perPage) });
  }

  return null;
}

/** Reads one header from either a `Request` or a plain `fetch(url, init)` call, case-insensitively. */
export function headerFrom(input: RequestInfo | URL, init: RequestInit | undefined, name: string): string | null {
  const lower = name.toLowerCase();
  if (init?.headers) {
    const h = init.headers;
    if (h instanceof Headers) return h.get(name);
    if (Array.isArray(h)) return h.find(([k]) => k.toLowerCase() === lower)?.[1] ?? null;
    const rec = h as Record<string, string>;
    const key = Object.keys(rec).find((k) => k.toLowerCase() === lower);
    return key !== undefined ? rec[key] : null;
  }
  if (typeof Request !== 'undefined' && input instanceof Request) return input.headers.get(name);
  return null;
}
