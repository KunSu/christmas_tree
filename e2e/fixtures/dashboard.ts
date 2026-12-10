/**
 * Dashboard fixture data and the matching logic the E2E-only fetch hook
 * (`src/instrumentation.e2e.ts`) uses to answer the loader's reads
 * (`src/dashboard/load.ts`) under E2E_FIXTURES=1, so no real Wish list data
 * reaches a test browser and the Dashboard E2E tests (e2e/dashboard.spec.ts)
 * can assert exact rows.
 *
 * Every name, email and id here is obviously fake; `dashfixture.example` (an
 * address nobody owns) marks every row as fixture data, and is also the
 * production-build marker `scripts/check-prod-build.mjs` checks for.
 */

import { READING_FUNCTIONS, READING_KEYS } from '../../src/dashboard/readings';
import type { ReadingKey } from '../../src/dashboard/types';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// ------------------------------------------------------------ wish list

/** >1000 rows: more than one of the loader's pages, even without FIXTURE_MAX_ROWS. */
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

/** The first and last of >1000 rows: the Wish list E2E test finds both, proving paging reached the end. */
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
  purge_claimed_at: string | null;
}

export const TREE_OLD_EMPTY = 'cccccccc-0000-4000-8000-000000000001';
export const TREE_OLD_WITH_PHOTO = 'cccccccc-0000-4000-8000-000000000002';
export const TREE_RECENT_EMPTY = 'cccccccc-0000-4000-8000-000000000003';
export const TREE_DELETED = 'cccccccc-0000-4000-8000-000000000004';
export const TREE_CLAIMED = 'cccccccc-0000-4000-8000-000000000005';

/**
 * Created and deleted times are relative to `Date.now()` at import time, not
 * frozen, so "24 h old" and "recent" stay true no matter when the suite runs.
 */
export const TREES: readonly DashboardFixtureTree[] = [
  // Eligible for the empty-tree rate (>= 24h old, not deleted) and empty.
  { id: TREE_OLD_EMPTY, owner_id: OWNER_A, created_at: new Date(Date.now() - 10 * DAY).toISOString(), deleted_at: null, purge_claimed_at: null },
  // Eligible, but has a photo: not empty.
  { id: TREE_OLD_WITH_PHOTO, owner_id: OWNER_A, created_at: new Date(Date.now() - 9 * DAY).toISOString(), deleted_at: null, purge_claimed_at: null },
  // Too new (< 24h) to count toward the empty-tree rate at all.
  { id: TREE_RECENT_EMPTY, owner_id: OWNER_B, created_at: new Date(Date.now() - 2 * HOUR).toISOString(), deleted_at: null, purge_claimed_at: null },
  // Deleted: excluded from every tree number regardless of age or photos.
  { id: TREE_DELETED, owner_id: OWNER_B, created_at: new Date(Date.now() - 20 * DAY).toISOString(), deleted_at: new Date(Date.now() - 5 * DAY).toISOString(), purge_claimed_at: null },
  // Deleted for good on the spot ("delete now"): claimed by the purge, so it holds no place either.
  { id: TREE_CLAIMED, owner_id: OWNER_B, created_at: new Date(Date.now() - 4 * DAY).toISOString(), deleted_at: new Date(Date.now() - HOUR).toISOString(), purge_claimed_at: new Date(Date.now() - HOUR).toISOString() },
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

// --------------------------------------------------------- events summary

/** The 19 names `christmas_tree.events_summary()` always answers, even with no rows. */
const ALL_EVENT_NAMES = [
  'page_view', 'click_sign_in', 'click_open_demo', 'click_make_own', 'wishlist_open',
  'wishlist_result', 'photo_upload', 'copy_link', 'scene_start', 'scene_load', 'tree_view',
  'pin_result', 'auth_result', 'cron_run', 'server_error', 'tree_created', 'photo_added',
  'tree_deleted', 'tree_restored',
] as const;

/** 已接入 in the fixture; every other name has no rows (待接入). */
export const EVENTS_ARRIVING_NAME = 'page_view';
export const EVENTS_ARRIVING_LAST_AT = new Date(Date.now() - HOUR).toISOString();
export const EVENTS_PENDING_NAME = 'click_sign_in';

export const EVENTS_TURNED_AWAY = [
  { day: new Date(Date.now()).toISOString().slice(0, 10), reason: 'server_busy', count: 7 },
  { day: new Date(Date.now() - DAY).toISOString().slice(0, 10), reason: 'too_frequent', count: 3 },
];

/** 2.2 MB: readable at a glance on the capacity row. */
export const EVENTS_BYTES = 2_306_867;

export const EVENTS_SUMMARY = {
  by_name: ALL_EVENT_NAMES.map((name) => ({
    name,
    count_7d: name === EVENTS_ARRIVING_NAME ? 42 : 0,
    last_at: name === EVENTS_ARRIVING_NAME ? EVENTS_ARRIVING_LAST_AT : null,
  })),
  turned_away: EVENTS_TURNED_AWAY,
  events_bytes: EVENTS_BYTES,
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

/** The exact fixture numbers, for tests that assert them. */
export const DASHBOARD_FIXTURE_EXPECTED = {
  wishlistTotal: WISHLIST_COUNT,
  wishlistOldestEmail: WISHLIST_OLDEST.email,
  wishlistNewestEmail: WISHLIST_NEWEST.email,
  sitePhotoCount: SITE_PHOTO_COUNT,
  dbBytes: SIZES.db_bytes,
  storageBytes: SIZES.storage_bytes,
};

// ----------------------------------------------------------- the matcher

/**
 * The most rows the fixture answers per request, below the loader's 1000:
 * like a project whose Data API "max rows" is set lower, every page comes
 * back short, and only an empty page means the end. The Wish list's 1200
 * rows take three requests.
 */
export const FIXTURE_MAX_ROWS = 500;
/** The same for the auth users list, which pages by number. */
export const FIXTURE_MAX_USERS_PER_PAGE = 2;

/** A page of `rows`, honouring the Data API's `offset`/`limit` search params (what `.range()` sends), at most FIXTURE_MAX_ROWS. */
function pageRows<T>(rows: readonly T[], url: URL): T[] {
  const offset = Number(url.searchParams.get('offset') ?? '0');
  const limitParam = url.searchParams.get('limit');
  const limit = Math.min(limitParam === null ? rows.length : Number(limitParam), FIXTURE_MAX_ROWS);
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
 * The table reads the loader is meant to send, parameter for parameter: only
 * these columns, a stable order for paging (by primary key), and the imported
 * trees left out by a filter, never selected. A read that differs (an extra
 * column such as a tree slug, no order) is refused, so the E2E run catches it.
 */
export const DASHBOARD_READS = {
  wishlist: { select: 'first_name,last_name,email,country,created_at', order: 'id.asc' },
  trees: { select: 'id,owner_id,created_at,deleted_at,purge_claimed_at', slug: 'not.in.(demo,minnie,rose)', order: 'id.asc' },
  photos: { select: 'tree_id,created_at,trees!inner()', 'trees.slug': 'not.in.(demo,minnie,rose)', order: 'id.asc' },
} as const;

/** Paging parameters `.range()` adds on top of a read. */
const PAGING_PARAMS = new Set(['offset', 'limit']);

function checkRead(table: keyof typeof DASHBOARD_READS, url: URL) {
  const expected: Record<string, string> = DASHBOARD_READS[table];
  for (const [name, value] of Object.entries(expected)) {
    const sent = url.searchParams.get(name);
    if (sent !== value) throw new Error(`fixture: ${table} read has ${name}=${sent ?? '(none)'}, expected ${value}`);
  }
  for (const name of url.searchParams.keys()) {
    if (!(name in expected) && !PAGING_PARAMS.has(name)) throw new Error(`fixture: ${table} read has an unexpected ${name}`);
  }
}

/**
 * Answers one of the Dashboard's secret-key requests from the fixtures above,
 * or returns null when the request is not one of them. A table read that
 * strays from DASHBOARD_READS throws.
 */
export function answerDashboardRequest(url: URL, init: { method?: string } | undefined): Response | null {
  const method = (init?.method ?? 'GET').toUpperCase();

  if (url.pathname === '/rest/v1/wishlist' && method === 'GET') {
    checkRead('wishlist', url);
    return jsonResponse(pageRows(WISHLIST_ROWS, url));
  }

  if (url.pathname === '/rest/v1/trees' && method === 'GET') {
    checkRead('trees', url);
    return jsonResponse(pageRows(TREES, url));
  }

  // The site-wide count (head request, no row body) vs. the trees-joined read (GET).
  if (url.pathname === '/rest/v1/photos' && method === 'HEAD') {
    return new Response(null, { status: 200, headers: { 'content-range': `*/${SITE_PHOTO_COUNT}` } });
  }
  if (url.pathname === '/rest/v1/photos' && method === 'GET') {
    checkRead('photos', url);
    return jsonResponse(pageRows(PHOTOS, url));
  }

  if (url.pathname === '/rest/v1/rpc/dashboard_sizes' && method === 'POST') {
    return jsonResponse([SIZES]);
  }

  // A scalar jsonb function, unlike dashboard_sizes (`returns table`): PostgREST
  // answers the document itself, not a row array.
  if (url.pathname === '/rest/v1/rpc/events_summary' && method === 'POST') {
    return jsonResponse(EVENTS_SUMMARY);
  }

  if (url.pathname === '/auth/v1/admin/users' && method === 'GET') {
    const page = Number(url.searchParams.get('page') ?? '1');
    const perPage = Math.min(Number(url.searchParams.get('per_page') ?? String(USERS.length)), FIXTURE_MAX_USERS_PER_PAGE);
    const start = (page - 1) * perPage;
    return jsonResponse({ users: USERS.slice(start, start + perPage) });
  }

  return null;
}

/**
 * Whether a request has the shape of a Dashboard read. In a fixture build a
 * secret-key request of that shape never goes out. Writes to the same tables
 * (the purge and the permanent delete use the secret key too) are not reads
 * and pass through.
 */
export function isDashboardRead(url: URL, method: string | undefined): boolean {
  const m = (method ?? 'GET').toUpperCase();
  if (/^\/rest\/v1\/(wishlist|trees|photos)$/.test(url.pathname)) return m === 'GET' || m === 'HEAD';
  if (url.pathname === '/rest/v1/rpc/dashboard_sizes') return true;
  if (url.pathname === '/rest/v1/rpc/events_summary') return true;
  if (READING_BY_PATH.has(url.pathname)) return true;
  if (url.pathname === '/auth/v1/admin/users') return m === 'GET';
  return false;
}

// ------------------------------------------------- the unreachable database

/**
 * A browser carrying this cookie (a random probe id) has no database: every
 * Dashboard read made while serving one of its requests is refused, and
 * counted under its id, so a test can show that a page reads nothing at all
 * (e2e/support/dashboard.ts `unreachableDatabase`, read through
 * src/app/api/e2e/dashboard-probe/route.e2e.ts).
 */
export const DASHBOARD_PROBE_COOKIE = 'e2e-dashboard-probe';

const PROBE_KEY = Symbol.for('christmas-tree.dashfixture-probe');

/** Refused reads per probe id, for the whole server. */
export function probeReads(): Map<string, number> {
  const g = globalThis as typeof globalThis & { [PROBE_KEY]?: Map<string, number> };
  g[PROBE_KEY] ??= new Map();
  return g[PROBE_KEY];
}

/** The probe cookie of the request being served, or null (outside a request, such as in unit tests). */
async function probeOfCurrentRequest(): Promise<string | null> {
  try {
    const { cookies } = await import('next/headers');
    return (await cookies()).get(DASHBOARD_PROBE_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

// ------------------------------------------------- the reading functions

/** `/rest/v1/rpc/<function>` → its Dashboard group. */
const READING_BY_PATH = new Map<string, ReadingKey>(READING_KEYS.map((key) => [`/rest/v1/rpc/${READING_FUNCTIONS[key]}`, key]));

/**
 * A browser carrying this cookie sees the named reading functions fail:
 * `landing:missing` (not applied yet) or `landing:error`, comma-separated
 * for several (e2e/support/dashboard.ts `failingReadings`).
 */
export const DASHBOARD_READING_FAILURE_COOKIE = 'e2e-dashboard-reading';

async function readingFailuresOfCurrentRequest(): Promise<Map<string, 'missing' | 'error'>> {
  try {
    const { cookies } = await import('next/headers');
    const raw = (await cookies()).get(DASHBOARD_READING_FAILURE_COOKIE)?.value ?? '';
    const pairs = raw.split(',').map((p) => p.split(':') as [string, string]);
    return new Map(pairs.filter(([, s]) => s === 'missing' || s === 'error') as [string, 'missing' | 'error'][]);
  } catch {
    return new Map();
  }
}

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Answers a reading function as the database would, with Debug mode's
 * generator output for the day the loader asks about, so the real reading
 * path (the loader, its three states, the shared shapes) shows the same
 * Event-based numbers as Debug mode. Anything but the two arguments the
 * loader must send, with the allowlist as the Internal account ids, is refused.
 */
async function answerReadingRequest(url: URL, method: string, body: unknown): Promise<Response | null> {
  const key = READING_BY_PATH.get(url.pathname);
  if (!key) return null;
  if (method.toUpperCase() !== 'POST' || typeof body !== 'string') throw new Error(`fixture: ${url.pathname} must be a POST with a body`);
  const args = JSON.parse(body) as Record<string, unknown>;
  const ids = process.env.DASHBOARD_OWNER_IDS?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
  if (Object.keys(args).sort().join(',') !== 'p_internal_ids,p_today' || typeof args.p_today !== 'string' || !DAY_SHAPE.test(args.p_today)) {
    throw new Error(`fixture: ${url.pathname} called with other arguments`);
  }
  if (JSON.stringify(args.p_internal_ids) !== JSON.stringify(ids)) throw new Error(`fixture: ${url.pathname} without the allowlist as internal ids`);

  const failure = (await readingFailuresOfCurrentRequest()).get(key);
  if (failure === 'missing') {
    return jsonResponse({ code: 'PGRST202', message: 'Could not find the function (fixture)', details: null, hint: null }, { status: 404 });
  }
  if (failure === 'error') {
    return jsonResponse({ code: 'XX000', message: 'fixture failure', details: null, hint: null }, { status: 500 });
  }
  // Server-only, and made up: loaded only when a reading function is answered.
  const { debugReadings } = await import('../../src/dashboard/debug');
  return jsonResponse(debugReadings(args.p_today)[key]);
}

const requestUrl = (input: RequestInfo | URL) =>
  new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/**
 * The fetch the Dashboard's client uses in a fixture build: every request is
 * answered from the fixtures, and one they cannot answer throws, so nothing
 * the loader sends ever reaches a real project.
 */
export async function dashboardFixtureFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = requestUrl(input);
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  const probe = await probeOfCurrentRequest();
  if (probe) {
    const reads = probeReads();
    reads.set(probe, (reads.get(probe) ?? 0) + 1);
    throw new Error('fixture: the database is unreachable for this probe');
  }
  const answer = (await answerReadingRequest(url, method, init?.body)) ?? answerDashboardRequest(url, { method });
  if (!answer) throw new Error(`fixture: Dashboard request not answered (${method} ${url.pathname}); refusing to send it`);
  return answer;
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
