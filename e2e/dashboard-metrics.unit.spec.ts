import { expect, test } from '@playwright/test';
import { computeView, parseWindow } from '../src/dashboard/metrics';
import { errorState } from '../src/dashboard/readings';
import type {
  DashboardSnapshot,
  DeliveredResult,
  DemoResult,
  FunnelPath,
  FunnelResult,
  GrowthMoreResult,
  HealthResult,
  LandingResult,
  PhotoRow,
  Readings,
  SceneAttempts,
  TreeRow,
  UserRow,
  WindowKey,
  WishlistRow,
} from '../src/dashboard/types';

/**
 * The Dashboard's numbers, from in-memory snapshots. Expected values are
 * worked out by hand from the rows each test builds, never recomputed the way
 * the code does.
 */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const KUN = '11111111-2222-4333-8444-555555555555';

/** 2026-12-08 12:00 in Los Angeles (PST, UTC−8). */
const NOON_DEC_8 = new Date('2026-12-08T20:00:00Z');

/** A snapshot; any reading function not given is missing. */
function snapshot(parts: Omit<Partial<DashboardSnapshot>, 'readings'> & { readings?: Partial<Readings> } = {}): DashboardSnapshot {
  const { readings, ...rest } = parts;
  return {
    wishlist: [],
    users: [],
    trees: [],
    photos: [],
    sitePhotoCount: 0,
    sizes: { state: 'ok', dbBytes: 0, storageBytes: 0 },
    eventsSummary: { state: 'ok', byName: [], turnedAway: [], eventsBytes: 0 },
    readings: { landing: { state: 'missing' }, demo: { state: 'missing' }, health: { state: 'missing' }, growth_more: { state: 'missing' }, delivered: { state: 'missing' }, funnel: { state: 'missing' }, ...readings },
    ...rest,
  };
}

let seq = 0;
function wish(createdAt: string, country: string | null = 'GB', email?: string): WishlistRow {
  seq += 1;
  return { firstName: `Fake${seq}`, lastName: 'Person', email: email ?? `fake${seq}@example.org`, country, createdAt };
}
const user = (id: string, email: string | null = `${id}@example.org`): UserRow => ({ id, email });
const tree = (
  id: string,
  ownerId: string,
  createdAt: string,
  deletedAt: string | null = null,
  purgeClaimedAt: string | null = null,
): TreeRow => ({ id, ownerId, createdAt, deletedAt, purgeClaimedAt });
const photo = (treeId: string): PhotoRow => ({ treeId });
const iso = (ms: number) => new Date(ms).toISOString();

function view(snap: DashboardSnapshot, opts: { window?: WindowKey; now?: Date; internalIds?: string[]; projectRef?: string | null } = {}) {
  return computeView(snap, opts.window ?? '7d', opts.now ?? NOON_DEC_8, {
    internalIds: opts.internalIds ?? [KUN],
    projectRef: opts.projectRef === undefined ? 'abcdefghijklmnop' : opts.projectRef,
  });
}

test.describe('Los Angeles days', () => {
  test('today is the LA calendar day, not the UTC one', () => {
    // 2026-12-09 07:59 UTC is still 23:59 on the 8th in LA; 08:00 UTC is the 9th.
    expect(view(snapshot(), { now: new Date('2026-12-09T07:59:59Z') }).today).toBe('2026-12-08');
    expect(view(snapshot(), { now: new Date('2026-12-09T08:00:00Z') }).today).toBe('2026-12-09');
  });

  test('a join at 23:59 LA counts on that day and one a minute later on the next', () => {
    const v = view(snapshot({ wishlist: [wish('2026-12-08T07:59:00Z'), wish('2026-12-08T08:00:00Z')] }));
    const byDay = Object.fromEntries(v.wishlist.daily.map((d) => [d.day, d.count]));
    expect(byDay['2026-12-07']).toBe(1);
    expect(byDay['2026-12-08']).toBe(1);
  });

  test('days follow daylight saving time (midnight is 07:00 UTC in summer)', () => {
    const summerNow = new Date('2027-07-10T19:00:00Z');
    const v = view(snapshot({ wishlist: [wish('2027-07-10T06:59:00Z'), wish('2027-07-10T07:00:00Z')] }), { now: summerNow });
    const byDay = Object.fromEntries(v.wishlist.daily.map((d) => [d.day, d.count]));
    expect(byDay['2027-07-09']).toBe(1);
    expect(byDay['2027-07-10']).toBe(1);
  });

  test('the daily series is the 365 days ending today, oldest first, with the launch day', () => {
    const v = view(snapshot());
    expect(v.wishlist.daily).toHaveLength(365);
    expect(v.wishlist.daily[0].day).toBe('2025-12-09');
    expect(v.wishlist.daily[364].day).toBe('2026-12-08');
    expect(v.wishlist.daily.every((d) => d.count === 0)).toBe(true);
    expect(v.launchDay).toBe('2026-12-06');
    expect(v.wishlist.daily.map((d) => d.day)).toContain('2026-12-06');
  });

  test('the series crosses the spring-forward and fall-back days without gaps or repeats', () => {
    const v = view(snapshot(), { now: new Date('2027-11-20T20:00:00Z') });
    const days = v.wishlist.daily.map((d) => d.day);
    expect(new Set(days).size).toBe(365);
    expect(days).toContain('2027-03-14');
    expect(days).toContain('2027-11-07');
    expect(days[0]).toBe('2026-11-21');
    expect(days[364]).toBe('2027-11-20');
  });
});

test.describe('the time window', () => {
  test('parses the search parameter and falls back to the last 7 days', () => {
    expect(parseWindow('today')).toBe('today');
    expect(parseWindow('launch')).toBe('launch');
    expect(parseWindow(['7d', 'today'])).toBe('7d');
    expect(parseWindow('30d')).toBe('7d');
    expect(parseWindow(undefined)).toBe('7d');
  });

  test('counts Wish list joins inside the window only', () => {
    const wishlist = [
      wish('2026-12-08T09:00:00Z'), // Dec 8 01:00 LA: today
      wish('2026-12-02T09:00:00Z'), // Dec 2: the 7th day back, inside 7 days
      wish('2026-12-02T07:00:00Z'), // Dec 1 23:00 LA: outside 7 days, and before launch
      wish('2026-12-06T09:00:00Z'), // launch day
      wish('2026-11-20T09:00:00Z'), // before launch
    ];
    const snap = snapshot({ wishlist });
    expect(view(snap, { window: 'today' }).wishlist.joinsInWindow).toBe(1);
    expect(view(snap, { window: '7d' }).wishlist.joinsInWindow).toBe(3);
    expect(view(snap, { window: 'launch' }).wishlist.joinsInWindow).toBe(2);
  });
});

test.describe('the Wish list', () => {
  test('lists rows newest first with the country English name, Unknown for no country', () => {
    const v = view(
      snapshot({
        wishlist: [
          { firstName: 'Ann', lastName: 'Old', email: 'ann@example.org', country: null, createdAt: '2026-11-01T10:00:00Z' },
          { firstName: 'Bo', lastName: 'New', email: 'bo@example.org', country: 'DE', createdAt: '2026-12-08T10:00:00Z' },
          { firstName: 'Cy', lastName: 'Mid', email: 'cy@example.org', country: 'JP', createdAt: '2026-12-01T10:00:00Z' },
        ],
      }),
    );
    expect(v.wishlist.rows).toEqual([
      { firstName: 'Bo', lastName: 'New', email: 'bo@example.org', countryCode: 'DE', countryName: 'Germany', joinedAt: '2026-12-08T10:00:00Z' },
      { firstName: 'Cy', lastName: 'Mid', email: 'cy@example.org', countryCode: 'JP', countryName: 'Japan', joinedAt: '2026-12-01T10:00:00Z' },
      { firstName: 'Ann', lastName: 'Old', email: 'ann@example.org', countryCode: null, countryName: 'Unknown', joinedAt: '2026-11-01T10:00:00Z' },
    ]);
    expect(v.wishlist.total).toBe(3);
  });

  test('counts people per country with share, new in 7 days, US flagged, sorted by count then name', () => {
    const v = view(
      snapshot({
        wishlist: [
          wish('2026-12-08T10:00:00Z', 'US'),
          wish('2026-11-01T10:00:00Z', 'US'),
          wish('2026-12-02T09:00:00Z', 'FR'), // Dec 2 LA: inside the 7 days
          wish('2026-12-02T07:00:00Z', 'FR'), // Dec 1 23:00 LA: outside
          wish('2026-12-05T10:00:00Z', 'CA'),
          wish('2026-10-01T10:00:00Z', null),
          wish('2026-10-02T10:00:00Z', 'AU'),
          wish('2026-10-03T10:00:00Z', 'AU'),
        ],
      }),
    );
    expect(v.wishlist.byCountry).toEqual([
      { code: 'AU', name: 'Australia', count: 2, share: 0.25, new7d: 0, flagged: false },
      { code: 'FR', name: 'France', count: 2, share: 0.25, new7d: 1, flagged: false },
      { code: 'US', name: 'United States', count: 2, share: 0.25, new7d: 1, flagged: true },
      { code: 'CA', name: 'Canada', count: 1, share: 0.125, new7d: 1, flagged: false },
      { code: null, name: 'Unknown', count: 1, share: 0.125, new7d: 0, flagged: false },
    ]);
    expect(v.wishlist.total).toBe(8);
    expect(v.wishlist.usCount).toBe(2);
  });

  test('new in 7 days does not change with the window', () => {
    const snap = snapshot({ wishlist: [wish('2026-12-03T10:00:00Z', 'FR')] });
    expect(view(snap, { window: 'today' }).wishlist.byCountry[0].new7d).toBe(1);
    expect(view(snap, { window: 'launch' }).wishlist.byCountry[0].new7d).toBe(1);
  });

  test("leaves the automated tests' rows out of the list, countries, joins and the daily series", () => {
    const v = view(
      snapshot({
        wishlist: [
          wish('2026-12-08T10:00:00Z', 'GB', 'real@example.org'),
          wish('2026-12-08T10:00:00Z', 'US', 'e2e-wish-0f0e@example.com'),
          wish('2026-12-08T10:00:00Z', 'US', 'E2E-Wish-ABC@Example.COM'),
          wish('2026-12-08T10:00:00Z', 'GB', 'e2e-someone@example.com.au'),
        ],
      }),
    );
    expect(v.wishlist.rows.map((r) => r.email)).toEqual(['real@example.org', 'e2e-someone@example.com.au']);
    expect(v.wishlist.total).toBe(2);
    expect(v.wishlist.byCountry.map((c) => c.code)).toEqual(['GB']);
    expect(v.wishlist.usCount).toBe(0);
    expect(v.wishlist.joinsInWindow).toBe(2);
    expect(v.wishlist.daily.at(-1)).toEqual({ day: '2026-12-08', count: 2 });
  });

  test('US people on the Wish list are flagged yellow and listed for attention', () => {
    const v = view(snapshot({ wishlist: [wish('2026-12-08T10:00:00Z', 'US'), wish('2026-12-07T10:00:00Z', 'US'), wish('2026-12-07T10:00:00Z', 'GB')] }));
    expect(v.statuses.wishlistByCountry).toBe('warn');
    expect(v.attention).toHaveLength(1);
    expect(v.attention[0]).toMatchObject({ metric: 'wishlistByCountry', status: 'warn', reading: '2 人' });
    expect(v.attention[0].what).toContain('2');
  });

  test('an empty Wish list has no countries and no US flag', () => {
    const v = view(snapshot());
    expect(v.wishlist.byCountry).toEqual([]);
    expect(v.wishlist.total).toBe(0);
    expect(v.statuses.wishlistByCountry ?? 'none').toBe('none');
    expect(v.attention).toEqual([]);
  });
});

const GB = 1024 ** 3;
const MB = 1024 ** 2;

test.describe('capacity', () => {
  const capacity = (snap: DashboardSnapshot) => Object.fromEntries(view(snap).health.capacity.map((c) => [c.key, c]));

  test('shows used over limit for site photos, Wish list rows, file storage and database', () => {
    const c = capacity(
      snapshot({ sitePhotoCount: 300, wishlist: [wish('2026-12-08T10:00:00Z')], sizes: { state: 'ok', dbBytes: 50 * MB, storageBytes: GB / 4 } }),
    );
    expect(c.sitePhotos).toMatchObject({ used: 300, limit: 1500, unit: 'count', ratio: 0.2, status: 'none' });
    expect(c.wishlistRows).toMatchObject({ used: 1, limit: 10000, unit: 'count', ratio: 0.0001, status: 'none' });
    expect(c.fileStorage).toMatchObject({ used: GB / 4, limit: GB, unit: 'bytes', ratio: 0.25, status: 'none' });
    expect(c.database).toMatchObject({ used: 50 * MB, limit: 500 * MB, unit: 'bytes', ratio: 0.1, status: 'none' });
    expect(view(snapshot()).health.capacity.map((i) => i.key)).toEqual(['sitePhotos', 'wishlistRows', 'fileStorage', 'database']);
  });

  test('turns yellow at 80% and red at 100%, not at 79.9%', () => {
    const at = (sitePhotoCount: number, dbBytes: number, storageBytes: number) =>
      capacity(snapshot({ sitePhotoCount, sizes: { state: 'ok', dbBytes, storageBytes } }));
    const below = at(1199, 419_430_399, 858_993_459);
    expect([below.sitePhotos.status, below.database.status, below.fileStorage.status]).toEqual(['none', 'none', 'none']);
    const eighty = at(1200, 419_430_400, 858_993_460);
    expect([eighty.sitePhotos.status, eighty.database.status, eighty.fileStorage.status]).toEqual(['warn', 'warn', 'warn']);
    const full = at(1500, 500 * MB, GB);
    expect([full.sitePhotos.status, full.database.status, full.fileStorage.status]).toEqual(['alert', 'alert', 'alert']);
    expect(at(1501, 0, 0).sitePhotos.status).toBe('alert');
  });

  test("Wish list rows count every row, the tests' rows too, because the limit sees them all", () => {
    const rows = Array.from({ length: 8000 }, (_, i) =>
      wish('2026-12-01T10:00:00Z', 'GB', i % 2 ? `e2e-wish-${i}@example.com` : undefined),
    );
    const v = view(snapshot({ wishlist: rows }));
    expect(v.health.capacity.find((c) => c.key === 'wishlistRows')).toMatchObject({ used: 8000, status: 'warn' });
    expect(v.wishlist.total).toBe(4000);
    expect(capacity(snapshot({ wishlist: rows.slice(1) })).wishlistRows.status).toBe('none');
  });

  test('the database row carries the Events table size; no other row does', () => {
    const c = capacity(
      snapshot({
        sizes: { state: 'ok', dbBytes: 50 * MB, storageBytes: 0 },
        eventsSummary: { state: 'ok', byName: [], turnedAway: [], eventsBytes: 3 * MB },
      }),
    );
    expect(c.database).toMatchObject({ used: 50 * MB, eventsBytes: 3 * MB });
    for (const key of ['sitePhotos', 'wishlistRows', 'fileStorage'] as const) expect(c[key].eventsBytes).toBeUndefined();
    // The summary missing or failed: the Events part is unknown, the row itself is unchanged.
    for (const state of ['missing', 'error'] as const) {
      const d = capacity(snapshot({ sizes: { state: 'ok', dbBytes: 50 * MB, storageBytes: 0 }, eventsSummary: { state } })).database;
      expect(d).toMatchObject({ used: 50 * MB, status: 'none', eventsBytes: null });
    }
  });

  test('sizes not readable yet: unknown, yellow, and says the migration is not applied', () => {
    const c = capacity(snapshot({ sizes: { state: 'missing' } }));
    for (const key of ['fileStorage', 'database'] as const) {
      expect(c[key]).toMatchObject({ used: null, ratio: null, status: 'warn', unreadableReason: '迁移未应用' });
    }
    expect(c.sitePhotos.unreadableReason).toBeUndefined();
  });

  test('sizes that failed to read: unknown, yellow, read failure', () => {
    const c = capacity(snapshot({ sizes: { state: 'error' } }));
    expect(c.fileStorage).toMatchObject({ used: null, status: 'warn', unreadableReason: '读取失败' });
    expect(c.database).toMatchObject({ used: null, status: 'warn', unreadableReason: '读取失败' });
  });

  test('the capacity status is its worst item, and each flagged item is listed, red first', () => {
    const v = view(
      snapshot({
        sitePhotoCount: 1230,
        wishlist: [wish('2026-12-08T10:00:00Z', 'US')],
        sizes: { state: 'ok', dbBytes: 500 * MB, storageBytes: 0 },
      }),
    );
    expect(v.statuses.capacity).toBe('alert');
    expect(v.attention.map((a) => [a.metric, a.status])).toEqual([
      ['capacity', 'alert'],
      ['capacity', 'warn'],
      ['wishlistByCountry', 'warn'],
    ]);
    expect(v.attention[0].label).toBe('数据库');
    expect(v.attention[0].reading).toBe('500 MB / 500 MB（100%）');
    expect(v.attention[1].label).toBe('照片（全站）');
    expect(v.attention[1].reading).toBe('1 230 / 1 500（82%）');
    expect(v.attention.every((a) => a.what.length > 0)).toBe(true);
  });

  test('unreadable sizes are listed for attention with the reason', () => {
    const v = view(snapshot({ sizes: { state: 'missing' } }));
    expect(v.statuses.capacity).toBe('warn');
    expect(v.attention.map((a) => [a.label, a.status, a.reading])).toEqual([
      ['文件存储', 'warn', '读不到（迁移未应用）'],
      ['数据库', 'warn', '读不到（迁移未应用）'],
    ]);
  });

  test('nothing near a limit: no capacity status and nothing to look at', () => {
    const v = view(snapshot({ sitePhotoCount: 10 }));
    expect(v.statuses.capacity ?? 'none').toBe('none');
    expect(v.attention).toEqual([]);
  });

  test('links the Supabase usage page for download traffic when the project is known', () => {
    expect(view(snapshot()).health.egressUrl).toBe('https://supabase.com/dashboard/project/abcdefghijklmnop/usage');
    expect(view(snapshot(), { projectRef: null }).health.egressUrl).toBeNull();
  });
});

test.describe('events', () => {
  test('lists all 19 catalog names, arriving only with a positive 7-day count', () => {
    const v = view(
      snapshot({
        eventsSummary: {
          state: 'ok',
          byName: [{ name: 'page_view', count7d: 3, lastAt: '2026-12-08T10:00:00Z' }],
          turnedAway: [],
          eventsBytes: 1234,
        },
      }),
    );
    expect(v.events.perName).toHaveLength(19);
    expect(v.events.perName.map((e) => e.key).sort()).toEqual(
      [
        'auth_result', 'click_make_own', 'click_open_demo', 'click_sign_in', 'copy_link', 'cron_run',
        'photo_added', 'photo_upload', 'pin_result', 'scene_load', 'scene_start', 'server_error',
        'tree_created', 'tree_deleted', 'tree_restored', 'tree_view', 'wishlist_open', 'wishlist_result',
        'page_view',
      ].sort(),
    );
    const pageView = v.events.perName.find((e) => e.key === 'page_view')!;
    expect(pageView).toMatchObject({ count7d: 3, lastAt: '2026-12-08T10:00:00Z', arriving: true });
    const clickSignIn = v.events.perName.find((e) => e.key === 'click_sign_in')!;
    expect(clickSignIn).toMatchObject({ count7d: 0, lastAt: null, arriving: false });
    expect(v.events.eventsBytes).toBe(1234);
    expect(v.events.turnedAway).toEqual([]);
  });

  test('passes the turned-away rows through unchanged', () => {
    const turnedAway = [
      { day: '2026-12-08', reason: 'server_busy' as const, count: 5 },
      { day: '2026-12-07', reason: 'too_frequent' as const, count: 2 },
    ];
    const v = view(snapshot({ eventsSummary: { state: 'ok', byName: [], turnedAway, eventsBytes: 0 } }));
    expect(v.events.turnedAway).toEqual(turnedAway);
  });

  test('the migration not applied yet: every name pending, no bytes, reason given', () => {
    const v = view(snapshot({ eventsSummary: { state: 'missing' } }));
    expect(v.events.perName.every((e) => !e.arriving && e.count7d === 0 && e.lastAt === null)).toBe(true);
    expect(v.events.eventsBytes).toBeNull();
    expect(v.events.unreadableReason).toBe('迁移未应用');
    expect(v.events.turnedAway).toEqual([]);
  });

  test('a failed read: no bytes, read-failure reason', () => {
    const v = view(snapshot({ eventsSummary: { state: 'error' } }));
    expect(v.events.eventsBytes).toBeNull();
    expect(v.events.unreadableReason).toBe('读取失败');
  });
});

const NOW = NOON_DEC_8.getTime();
const REAL = 'aaaaaaaa-0000-4000-8000-000000000001';
const REAL_2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const REAL_3 = 'aaaaaaaa-0000-4000-8000-000000000003';
const TESTER = 'bbbbbbbb-0000-4000-8000-000000000001';
const people = [
  user(REAL),
  user(REAL_2),
  user(REAL_3),
  user(TESTER, 'e2e-owner-run1-0f0e@example.com'),
  user(KUN, 'kun@example.org'),
];

test.describe('the empty-tree rate', () => {
  const trees = [
    tree('has-photo', REAL, iso(NOW - 25 * HOUR)),
    tree('exactly-24h', REAL, iso(NOW - 24 * HOUR)),
    tree('too-young', REAL, iso(NOW - 24 * HOUR + 60_000)),
    tree('deleted', REAL_2, iso(NOW - 48 * HOUR), iso(NOW - 2 * HOUR)),
    tree('old-empty', REAL_2, iso(NOW - 10 * DAY)),
    tree('tester-empty', TESTER, iso(NOW - 10 * DAY)),
    tree('kun-empty', KUN, iso(NOW - 10 * DAY)),
  ];
  const photos = [photo('has-photo')];

  test('counts trees at least 24 hours old and not deleted, empty when they have no photo', () => {
    const v = view(snapshot({ users: people, trees, photos }));
    expect(v.health.emptyTrees).toEqual({ eligible: 3, empty: 2, rate: 2 / 3 });
  });

  test('is a current state: the window does not change it', () => {
    const snap = snapshot({ users: people, trees, photos });
    expect(view(snap, { window: 'today' }).health.emptyTrees).toEqual(view(snap, { window: 'launch' }).health.emptyTrees);
  });

  test('has no rate when no tree is old enough, and is never coloured', () => {
    const v = view(snapshot({ users: people, trees: [tree('young', REAL, iso(NOW - HOUR))] }));
    expect(v.health.emptyTrees).toEqual({ eligible: 0, empty: 0, rate: null });
    const allEmpty = view(snapshot({ users: people, trees: [tree('old-empty', REAL, iso(NOW - 10 * DAY))] }));
    expect(allEmpty.health.emptyTrees.rate).toBe(1);
    expect(allEmpty.statuses.emptyTreeRate).toBeUndefined();
    expect(allEmpty.attention).toEqual([]);
  });

  test('internal accounts are recognised whatever the case of the allowlist entry', () => {
    const v = view(snapshot({ users: people, trees: [tree('kun-empty', KUN, iso(NOW - 10 * DAY))] }), { internalIds: [KUN.toUpperCase()] });
    expect(v.health.emptyTrees.eligible).toBe(0);
  });
});

test.describe('ceilings', () => {
  const twenty = (treeId: string) => Array.from({ length: 20 }, () => photo(treeId));
  const old = iso(NOW - 10 * DAY);

  test('counts trees with 20 photos and owners with 3 trees, deleted ones in their 30 days included', () => {
    const v = view(
      snapshot({
        users: people,
        trees: [
          tree('full', REAL, old),
          tree('full-deleted', REAL, old, iso(NOW - DAY)),
          tree('full-tester', TESTER, old),
          tree('three-a', REAL_2, old),
          tree('three-b', REAL_2, old),
          tree('three-c', REAL_2, old),
          tree('two-and-recent-a', REAL_3, old),
          tree('two-and-recent-b', REAL_3, old),
          tree('two-and-recent-c', REAL_3, old, iso(NOW - 5 * DAY)),
          tree('kun-a', KUN, old),
          tree('kun-b', KUN, old),
          tree('kun-c', KUN, old),
          tree('tester-b', TESTER, old),
          tree('tester-c', TESTER, old),
        ],
        photos: [...twenty('full'), ...twenty('full-deleted'), ...twenty('full-tester'), ...twenty('kun-a')],
      }),
    );
    // REAL has 'full' (live) + 'full-deleted' (1 day ago): 2, under the limit.
    expect(v.health.ceilings.treesAtPhotoLimit).toBe(1);
    expect(v.health.ceilings.ownersAtTreeLimit).toBe(2);
  });

  test('a tree deleted more than 30 days ago no longer takes a place', () => {
    const v = view(
      snapshot({
        users: people,
        trees: [tree('a', REAL, old), tree('b', REAL, old), tree('gone', REAL, iso(NOW - 40 * DAY), iso(NOW - 31 * DAY))],
      }),
    );
    expect(v.health.ceilings.ownersAtTreeLimit).toBe(0);
  });

  test('a deleted tree the purge has claimed no longer takes a place, as create_tree counts', () => {
    const v = view(
      snapshot({
        users: people,
        trees: [tree('a', REAL, old), tree('b', REAL, old), tree('claimed', REAL, old, iso(NOW - DAY), iso(NOW - HOUR))],
      }),
    );
    expect(v.health.ceilings.ownersAtTreeLimit).toBe(0);
  });

  test('median photos per tree, over trees that are not deleted, empty ones included', () => {
    const v = view(
      snapshot({
        users: people,
        trees: [tree('none', REAL, old), tree('two', REAL, old), tree('five', REAL_2, old), tree('nine', REAL_2, old), tree('del', REAL_3, old, old)],
        photos: [
          ...Array.from({ length: 2 }, () => photo('two')),
          ...Array.from({ length: 5 }, () => photo('five')),
          ...Array.from({ length: 9 }, () => photo('nine')),
          ...Array.from({ length: 20 }, () => photo('del')),
        ],
      }),
    );
    // Counts 0, 2, 5, 9: the middle two average to 3.5.
    expect(v.health.ceilings.medianPhotosPerTree).toBe(3.5);
    const odd = view(snapshot({ users: people, trees: [tree('one', REAL, old), tree('x', REAL, old), tree('y', REAL, old)], photos: [photo('one')] }));
    expect(odd.health.ceilings.medianPhotosPerTree).toBe(0);
    expect(view(snapshot({ users: people })).health.ceilings.medianPhotosPerTree).toBeNull();
  });
});

test.describe('新树主转化, from its reading function', () => {
  const step = (people: number, median_seconds: number | null) => ({ people, median_seconds });
  const path = (arrived: number, c: number, s: number, t: number, p: number, d: number): FunnelPath => ({
    arrived,
    clicked_sign_in: step(c, c ? 180 : null),
    signed_up: step(s, s ? 90 : null),
    first_tree: step(t, t ? 5400 : null),
    first_photo: step(p, p ? 1800 : null),
    delivered: step(d, d ? 0 : null),
  });
  const cohort = (day: string, arrived: number, inProgress: boolean) => ({
    day,
    arrived,
    clicked_sign_in: 2,
    signed_up: 1,
    first_tree: 1,
    first_photo: 0,
    delivered: 0,
    in_progress: inProgress,
  });
  const funnel: FunnelResult = {
    recording_start: '2026-12-06',
    steps: {
      today: { all: path(0, 0, 0, 0, 0, 0), straight: path(0, 0, 0, 0, 0, 0), via_demo: path(0, 0, 0, 0, 0, 0) },
      '7d': { all: path(40, 10, 5, 4, 2, 1), straight: path(30, 6, 3, 2, 1, 0), via_demo: path(10, 4, 2, 2, 1, 1) },
      launch: { all: path(50, 12, 6, 4, 2, 1), straight: path(38, 8, 4, 2, 1, 0), via_demo: path(12, 4, 2, 2, 1, 1) },
    },
    cohorts: { today: [], '7d': [cohort('2026-12-02', 22, false), cohort('2026-12-08', 18, true)], launch: [cohort('2026-12-01', 50, false)] },
    copied_link: { today: { first_trees: 0, copied: 0 }, '7d': { first_trees: 4, copied: 3 }, launch: { first_trees: 4, copied: 3 } },
  };
  const withFunnel = snapshot({ readings: { funnel: { state: 'ok', result: funnel } } });

  test('six steps for the window: people, conversion from the step before, median hours since it', () => {
    const shown = view(withFunnel, { window: '7d' }).funnel;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.recordingStart).toBe('2026-12-06');
    expect(shown.paths.all).toEqual([
      { metric: 'funnelArrived', people: 40, conversion: null, medianHours: null },
      { metric: 'funnelClickedSignIn', people: 10, conversion: 0.25, medianHours: 0.05 },
      { metric: 'funnelSignedUp', people: 5, conversion: 0.5, medianHours: 0.025 },
      { metric: 'funnelFirstTree', people: 4, conversion: 0.8, medianHours: 1.5 },
      { metric: 'funnelFirstPhoto', people: 2, conversion: 0.5, medianHours: 0.5 },
      { metric: 'funnelDelivered', people: 1, conversion: 0.5, medianHours: 0 },
    ]);
  });

  test('the straight path and the one through the Demo tree apart', () => {
    const shown = view(withFunnel, { window: 'launch' }).funnel;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.paths.straight.map((s) => s.people)).toEqual([38, 8, 4, 2, 1, 0]);
    expect(shown.paths.viaDemo.map((s) => s.people)).toEqual([12, 4, 2, 2, 1, 1]);
    // Nobody delivered on the straight path: no median, not 0.
    expect(shown.paths.straight[5]).toEqual({ metric: 'funnelDelivered', people: 0, conversion: 0, medianHours: null });
  });

  test('a step after one nobody reached has no conversion, not 0%', () => {
    const shown = view(withFunnel, { window: 'today' }).funnel;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.paths.all.map((s) => s.conversion)).toEqual([null, null, null, null, null, null]);
    expect(shown.cohorts).toEqual([]);
    expect(shown.copiedLink).toEqual({ firstTrees: 0, copied: 0, rate: null });
  });

  test('the groups by arrival day, oldest first, and the copied-link share beside them', () => {
    const shown = view(withFunnel, { window: '7d' }).funnel;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.cohorts).toEqual([
      { day: '2026-12-02', arrived: 22, clickedSignIn: 2, signedUp: 1, firstTree: 1, firstPhoto: 0, delivered: 0, inProgress: false },
      { day: '2026-12-08', arrived: 18, clickedSignIn: 2, signedUp: 1, firstTree: 1, firstPhoto: 0, delivered: 0, inProgress: true },
    ]);
    expect(shown.copiedLink).toEqual({ firstTrees: 4, copied: 3, rate: 0.75 });
  });

  test('a missing or failed function is unreadable, with the reason, never zero', () => {
    expect(view(snapshot({ readings: { funnel: { state: 'missing' } } })).funnel).toEqual({ state: 'unreadable', reason: '迁移未应用' });
    expect(view(snapshot({ readings: { funnel: { state: 'error' } } })).funnel).toEqual({ state: 'unreadable', reason: '读取失败' });
  });

  test('windows change flow numbers only, never the current states', () => {
    const full = snapshot({
      wishlist: [wish('2026-12-08T18:00:00Z', 'US'), wish('2026-12-04T18:00:00Z', 'FR'), wish('2026-11-10T18:00:00Z', null)],
      sitePhotoCount: 1300,
      readings: { funnel: { state: 'ok', result: funnel } },
    });
    const views = (['today', '7d', 'launch'] as const).map((w) => view(full, { window: w }));
    expect(views.map((v) => v.wishlist.joinsInWindow)).toEqual([1, 2, 1]);
    expect(views.map((v) => (v.funnel.state === 'ok' ? v.funnel.paths.all[0].people : -1))).toEqual([0, 40, 50]);
    for (const v of views.slice(1)) {
      expect(v.health).toEqual(views[0].health);
      expect(v.wishlist.rows).toEqual(views[0].wishlist.rows);
      expect(v.wishlist.byCountry).toEqual(views[0].wishlist.byCountry);
      expect(v.wishlist.daily).toEqual(views[0].wishlist.daily);
      expect(v.attention).toEqual(views[0].attention);
      expect(v.statuses).toEqual(views[0].statuses);
    }
  });
});

test.describe('首页, from its reading function', () => {
  const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 11, 9 + i)).toISOString().slice(0, 10));
  const landing: LandingResult = {
    recording_start: '2026-12-06',
    visitors: {
      today: { signed_out: 4, signed_in: 1, page_views: 9 },
      '7d': { signed_out: 30, signed_in: 5, page_views: 70 },
      launch: { signed_out: 30, signed_in: 5, page_views: 70 },
    },
    sign_in_clicks: {
      today: { hero: { people: 1, clicks: 2 }, footer: { people: 0, clicks: 0 }, all: { people: 1, clicks: 2 } },
      '7d': { hero: { people: 5, clicks: 6 }, footer: { people: 2, clicks: 2 }, all: { people: 6, clicks: 8 } },
      launch: { hero: { people: 5, clicks: 6 }, footer: { people: 2, clicks: 2 }, all: { people: 6, clicks: 8 } },
    },
    sign_in_rate: {
      today: { clicked: 1, visitors: 4 },
      '7d': { clicked: 6, visitors: 30 },
      launch: { clicked: 6, visitors: 30 },
    },
    visitors_daily: days.map((day) => ({ day, count: day < '2026-12-06' ? null : 2 })),
  };
  const withLanding = snapshot({ readings: { landing: { state: 'ok', result: landing } } });

  test('shows the window\'s numbers and the click-through rate', () => {
    const today = view(withLanding, { window: 'today' }).landing;
    expect(today).toMatchObject({
      state: 'ok',
      recordingStart: '2026-12-06',
      visitors: { signedOut: 4, signedIn: 1, pageViews: 9 },
      signInClicks: { hero: { people: 1, clicks: 2 }, footer: { people: 0, clicks: 0 }, all: { people: 1, clicks: 2 } },
      signInRate: { clicked: 1, visitors: 4, rate: 0.25 },
    });
    expect(view(withLanding, { window: '7d' }).landing).toMatchObject({ signInRate: { clicked: 6, visitors: 30, rate: 0.2 } });
  });

  test('the trend is the whole series whatever the window, not-recorded days kept as null', () => {
    const shown = view(withLanding, { window: 'today' }).landing;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.visitorsDaily).toHaveLength(365);
    expect(shown.visitorsDaily[0]).toEqual({ day: '2025-12-09', count: null });
    expect(shown.visitorsDaily.at(-1)).toEqual({ day: '2026-12-08', count: 2 });
  });

  test('no visitors: the rate is no number, not 0%', () => {
    const empty = { ...landing, sign_in_rate: { ...landing.sign_in_rate, today: { clicked: 0, visitors: 0 } } };
    const shown = view(snapshot({ readings: { landing: { state: 'ok', result: empty } } }), { window: 'today' }).landing;
    expect(shown).toMatchObject({ signInRate: { clicked: 0, visitors: 0, rate: null } });
  });

  test('a missing or failed function is unreadable, with the reason, never zero', () => {
    expect(view(snapshot({ readings: { landing: { state: 'missing' } } })).landing).toEqual({ state: 'unreadable', reason: '迁移未应用' });
    expect(view(snapshot({ readings: { landing: { state: 'error' } } })).landing).toEqual({ state: 'unreadable', reason: '读取失败' });
  });
});

test.describe('示例树, from its reading function', () => {
  const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 11, 9 + i)).toISOString().slice(0, 10));
  const demo: DemoResult = {
    recording_start: '2026-12-06',
    visitors: {
      today: { from_landing: 3, other: 5, all: 8 },
      '7d': { from_landing: 12, other: 28, all: 40 },
      launch: { from_landing: 12, other: 28, all: 40 },
    },
    make_own_clicks: {
      today: { demo: { people: 2, clicks: 3 }, not_found: { people: 1, clicks: 1 }, deleted: { people: 0, clicks: 0 } },
      '7d': { demo: { people: 10, clicks: 14 }, not_found: { people: 2, clicks: 2 }, deleted: { people: 1, clicks: 1 } },
      launch: { demo: { people: 10, clicks: 14 }, not_found: { people: 2, clicks: 2 }, deleted: { people: 1, clicks: 1 } },
    },
    make_own_rate: {
      today: { clicked: 2, visitors: 8 },
      '7d': { clicked: 10, visitors: 40 },
      launch: { clicked: 10, visitors: 40 },
    },
    landing_to_demo_rate: {
      today: { clicked: 0, visitors: 0 },
      '7d': { clicked: 9, visitors: 60 },
      launch: { clicked: 9, visitors: 60 },
    },
    visitors_daily: days.map((day) => ({ day, count: day < '2026-12-06' ? null : 5 })),
  };
  const withDemo = snapshot({ readings: { demo: { state: 'ok', result: demo } } });

  test('shows the window\'s visitors, clicks and both click-through rates', () => {
    expect(view(withDemo, { window: 'today' }).demo).toMatchObject({
      state: 'ok',
      recordingStart: '2026-12-06',
      visitors: { fromLanding: 3, other: 5, all: 8 },
      makeOwnClicks: { demo: { people: 2, clicks: 3 }, notFound: { people: 1, clicks: 1 }, deleted: { people: 0, clicks: 0 } },
      makeOwnRate: { clicked: 2, visitors: 8, rate: 0.25 },
      // Nobody on the landing page: no number, not 0%.
      landingToDemoRate: { clicked: 0, visitors: 0, rate: null },
    });
    expect(view(withDemo, { window: '7d' }).demo).toMatchObject({
      makeOwnRate: { clicked: 10, visitors: 40, rate: 0.25 },
      landingToDemoRate: { clicked: 9, visitors: 60, rate: 0.15 },
    });
  });

  test('the trend is the whole series whatever the window, not-recorded days kept as null', () => {
    const shown = view(withDemo, { window: 'today' }).demo;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.visitorsDaily).toHaveLength(365);
    expect(shown.visitorsDaily[0]).toEqual({ day: '2025-12-09', count: null });
    expect(shown.visitorsDaily.at(-1)).toEqual({ day: '2026-12-08', count: 5 });
  });

  test('a missing or failed function is unreadable, with the reason, never zero, and only its own group', () => {
    expect(view(snapshot({ readings: { demo: { state: 'missing' } } })).demo).toEqual({ state: 'unreadable', reason: '迁移未应用' });
    const failed = view(snapshot({ readings: { demo: { state: 'error' } } }));
    expect(failed.demo).toEqual({ state: 'unreadable', reason: '读取失败' });
    expect(failed.landing).toEqual({ state: 'unreadable', reason: '迁移未应用' });
  });
});

test.describe('健康, from its reading function', () => {
  const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 11, 9 + i)).toISOString().slice(0, 10));
  const windows = <T>(today: T, week: T, launch: T) => ({ today, '7d': week, launch });
  const health: HealthResult = {
    recording_start: '2026-12-06',
    sign_in: windows(
      { clicked: 5, succeeded: 3, in_progress: 1, failed: 2 },
      { clicked: 20, succeeded: 15, in_progress: 1, failed: 4 },
      { clicked: 20, succeeded: 15, in_progress: 1, failed: 4 },
    ),
    daily_job: {
      last_run_at: '2026-12-07T06:00:05Z',
      last_awake_at: '2026-12-06T06:00:04Z',
      last_purged: 0,
      last_purge_failed: 2,
      awake_late: true,
      purge_failing: true,
    },
    wishlist: windows(
      { opens: 9, ok: 3, busy: 2, full: 1, failed: 1 },
      { opens: 30, ok: 12, busy: 2, full: 1, failed: 1 },
      { opens: 30, ok: 12, busy: 2, full: 1, failed: 1 },
    ),
    photo_uploads: windows(
      { attempts: 8, failed: 2, failures: [{ stage: 'prepare', error: 'unsupported', count: 2 }] },
      { attempts: 40, failed: 0, failures: [] },
      { attempts: 0, failed: 0, failures: [] },
    ),
    server_errors: windows(
      { '/': 1, '/auth/callback': 0, '/start': 0, '/t/[slug]': 2, other: 1, all: 4 },
      { '/': 1, '/auth/callback': 3, '/start': 0, '/t/[slug]': 2, other: 1, all: 7 },
      { '/': 1, '/auth/callback': 3, '/start': 0, '/t/[slug]': 2, other: 1, all: 7 },
    ),
    server_errors_daily: days.map((day) => ({ day, count: day < '2026-12-06' ? null : 1 })),
  };
  const withHealth = (result: HealthResult = health) => snapshot({ readings: { health: { state: 'ok', result } } });

  test('shows the window\'s numbers: sign-in success over settled clicks, refusals, upload failure rate, errors per route', () => {
    expect(view(withHealth(), { window: 'today' }).healthEvents).toMatchObject({
      state: 'ok',
      recordingStart: '2026-12-06',
      // 4 of the 5 people settled (one in progress), 3 of them signed in.
      signIn: { clicked: 5, succeeded: 3, inProgress: 1, notSucceeded: 1, failed: 2, rate: 0.75 },
      wishlist: { opens: 9, ok: 3, busy: 2, full: 1, failed: 1, turnedAway: 3 },
      uploads: { attempts: 8, failed: 2, rate: 0.25, failures: [{ stage: 'prepare', error: 'unsupported', count: 2 }] },
      serverErrors: {
        byRoute: [
          { route: '/', count: 1 },
          { route: '/auth/callback', count: 0 },
          { route: '/start', count: 0 },
          { route: '/t/[slug]', count: 2 },
          { route: 'other', count: 1 },
        ],
        all: 4,
      },
    });
    expect(view(withHealth(), { window: '7d' }).healthEvents).toMatchObject({ uploads: { attempts: 40, failed: 0, rate: 0 }, serverErrors: { all: 7 } });
    expect(view(withHealth(), { window: 'launch' }).healthEvents).toMatchObject({ uploads: { attempts: 0, rate: null } });
  });

  test('the server errors trend is the whole series whatever the window', () => {
    const shown = view(withHealth(), { window: 'today' }).healthEvents;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.serverErrors.daily).toHaveLength(365);
    expect(shown.serverErrors.daily[0]).toEqual({ day: '2025-12-09', count: null });
  });

  test('the daily job\'s two parts are judged apart: red for the wake-up, yellow for the clean-up', () => {
    const shown = view(withHealth(), { window: 'today' });
    expect(shown.healthEvents).toMatchObject({
      dailyJob: { lastRunAt: '2026-12-07T06:00:05Z', lastAwakeAt: '2026-12-06T06:00:04Z', lastPurged: 0, lastPurgeFailed: 2, awake: 'alert', purge: 'warn' },
    });
    expect(shown.statuses.cronHealth).toBe('alert');
    expect(shown.attention.filter((a) => a.metric === 'cronHealth').map((a) => a.status)).toEqual(['alert', 'warn']);
    expect(shown.attention[0].metric).toBe('cronHealth');

    const purgeOnly = view(withHealth({ ...health, daily_job: { ...health.daily_job, awake_late: false } }));
    expect(purgeOnly.statuses.cronHealth).toBe('warn');
    expect(purgeOnly.attention.filter((a) => a.metric === 'cronHealth').map((a) => a.status)).toEqual(['warn']);

    const fine = view(withHealth({ ...health, daily_job: { ...health.daily_job, awake_late: false, purge_failing: false } }));
    expect(fine.statuses.cronHealth).toBeUndefined();
    expect(fine.attention.filter((a) => a.metric === 'cronHealth')).toEqual([]);
  });

  test('no settled click: the success rate is no number, not 0%', () => {
    const young = { ...health, sign_in: { ...health.sign_in, today: { clicked: 1, succeeded: 0, in_progress: 1, failed: 0 } } };
    expect(view(withHealth(young), { window: 'today' }).healthEvents).toMatchObject({ signIn: { notSucceeded: 0, rate: null } });
  });

  test('a missing or failed function is unreadable, never zero, and flags nothing', () => {
    for (const [state, reason] of [['missing', '迁移未应用'], ['error', '读取失败']] as const) {
      const shown = view(snapshot({ readings: { health: { state } } }));
      expect(shown.healthEvents).toEqual({ state: 'unreadable', reason });
      expect(shown.statuses.cronHealth).toBeUndefined();
    }
  });
});

test.describe('增长 beside the Delivered trees, from its reading function', () => {
  const none: SceneAttempts = { starts: 0, unsupported: 0, not_ready: 0, no_result: 0, p50_ms: null, p90_ms: null };
  const byPage = (rows: Partial<Record<'landing' | 'demo' | 'tree' | 'owner', Partial<Record<'mobile' | 'desktop', SceneAttempts>>>>) =>
    Object.fromEntries(
      (['landing', 'demo', 'tree', 'owner'] as const).map((p) => [p, { mobile: rows[p]?.mobile ?? none, desktop: rows[p]?.desktop ?? none }]),
    ) as GrowthMoreResult['scene']['today']['by_page'];
  const landingDesktop: SceneAttempts = { starts: 8, unsupported: 1, not_ready: 1, no_result: 2, p50_ms: 900, p90_ms: 2400 };
  const treeMobile: SceneAttempts = { starts: 2, unsupported: 0, not_ready: 1, no_result: 0, p50_ms: 3000, p90_ms: 3000 };
  const all: SceneAttempts = { starts: 10, unsupported: 1, not_ready: 2, no_result: 2, p50_ms: 1000, p90_ms: 2800 };
  const week = { all, by_page: byPage({ landing: { desktop: landingDesktop }, tree: { mobile: treeMobile } }) };
  const result: GrowthMoreResult = {
    recording_start: '2026-12-10',
    scene: { today: { all: none, by_page: byPage({}) }, '7d': week, launch: week },
    pin: { today: { shown: 0, ok: 0, locked: 0 }, '7d': { shown: 8, ok: 6, locked: 1 }, launch: { shown: 8, ok: 6, locked: 1 } },
    pin_locked_now: 2,
    deletions: {
      today: { soft: 1, permanent: 0, purge: 0, restored: 0 },
      '7d': { soft: 4, permanent: 2, purge: 1, restored: 1 },
      launch: { soft: 4, permanent: 2, purge: 1, restored: 1 },
    },
    returning_owners: {
      today: { eligible: 20, returned: 1 },
      '7d': { eligible: 20, returned: 5 },
      launch: { eligible: 20, returned: 9 },
    },
  };
  const withResult = snapshot({ readings: { growth_more: { state: 'ok', result } } });

  test('the window’s numbers, with the failure rate over every start and the PIN and return rates', () => {
    expect(view(withResult, { window: '7d' }).growthMore).toMatchObject({
      state: 'ok',
      recordingStart: '2026-12-10',
      scene: { all: { starts: 10, unsupported: 1, notReady: 2, noResult: 2, failureRate: 0.3, p50Ms: 1000, p90Ms: 2800 } },
      pin: { shown: 8, ok: 6, locked: 1, okRate: 0.75 },
      pinLockedNow: 2,
      deletions: { soft: 4, permanent: 2, purge: 1, restored: 1 },
      returningOwners: { eligible: 20, returned: 5, rate: 0.25 },
    });
    expect(view(withResult, { window: 'launch' }).growthMore).toMatchObject({ returningOwners: { returned: 9, rate: 0.45 } });
  });

  test('the scene rows: only page and device pairs that started, in page order, desktop first', () => {
    const shown = view(withResult, { window: '7d' }).growthMore;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.scene.rows).toEqual([
      { page: 'landing', device: 'desktop', starts: 8, unsupported: 1, notReady: 1, noResult: 2, failureRate: 0.25, p50Ms: 900, p90Ms: 2400 },
      { page: 'tree', device: 'mobile', starts: 2, unsupported: 0, notReady: 1, noResult: 0, failureRate: 0.5, p50Ms: 3000, p90Ms: 3000 },
    ]);
  });

  test('nothing in the window: no rates, not 0%, and the current locks still shown', () => {
    expect(view(withResult, { window: 'today' }).growthMore).toMatchObject({
      scene: { all: { starts: 0, failureRate: null, p50Ms: null }, rows: [] },
      pin: { shown: 0, okRate: null },
      pinLockedNow: 2,
    });
    const young = { ...result, returning_owners: { ...result.returning_owners, today: { eligible: 0, returned: 0 } } };
    expect(view(snapshot({ readings: { growth_more: { state: 'ok', result: young } } }), { window: 'today' }).growthMore).toMatchObject({
      returningOwners: { eligible: 0, returned: 0, rate: null },
    });
  });

  test('a missing or failed function is unreadable, with the reason, never zero', () => {
    expect(view(snapshot({ readings: { growth_more: { state: 'missing' } } })).growthMore).toEqual({ state: 'unreadable', reason: '迁移未应用' });
    expect(view(snapshot({ readings: { growth_more: { state: 'error' } } })).growthMore).toEqual({ state: 'unreadable', reason: '读取失败' });
    // The other function is unaffected.
    expect(view(withResult).landing).toEqual({ state: 'unreadable', reason: '迁移未应用' });
  });
});

test.describe('被送达的树, from its reading function', () => {
  const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 11, 9 + i)).toISOString().slice(0, 10));
  const delivered: DeliveredResult = {
    recording_start: '2026-12-06',
    delivered: { today: 2, '7d': 9, launch: 12 },
    within_72h: { today: { trees: 0, delivered: 0 }, '7d': { trees: 8, delivered: 6 }, launch: { trees: 10, delivered: 7 } },
    visitors_per_tree: { today: { trees: 2, median: 1.5 }, '7d': { trees: 9, median: 2 }, launch: { trees: 12, median: 3 } },
    unseen_after_copy: { copied: 6, unseen: 2 },
    delivered_daily: days.map((day) => ({ day, count: day < '2026-12-06' ? null : 1 })),
  };
  const withDelivered = snapshot({ readings: { delivered: { state: 'ok', result: delivered } } });

  test('the window\'s newly Delivered trees, with today and the total beside them', () => {
    expect(view(withDelivered, { window: '7d' }).delivered).toMatchObject({
      state: 'ok',
      recordingStart: '2026-12-06',
      delivered: 9,
      today: 2,
      total: 12,
      within72h: { trees: 8, delivered: 6, rate: 0.75 },
      visitorsPerTree: { trees: 9, median: 2 },
      unseenAfterCopy: { copied: 6, unseen: 2 },
    });
    expect(view(withDelivered, { window: 'launch' }).delivered).toMatchObject({ delivered: 12, total: 12, within72h: { rate: 0.7 } });
  });

  test('no Tree 72 hours old in the window: the rate is no number, not 0%', () => {
    expect(view(withDelivered, { window: 'today' }).delivered).toMatchObject({ within72h: { trees: 0, delivered: 0, rate: null } });
  });

  test('the trend is the whole series whatever the window', () => {
    const shown = view(withDelivered, { window: 'today' }).delivered;
    if (shown.state !== 'ok') throw new Error('expected ok');
    expect(shown.deliveredDaily).toHaveLength(365);
    expect(shown.deliveredDaily[0]).toEqual({ day: '2025-12-09', count: null });
  });

  test('a missing or failed function is unreadable, with the reason, never zero', () => {
    expect(view(snapshot({ readings: { delivered: { state: 'missing' } } })).delivered).toEqual({ state: 'unreadable', reason: '迁移未应用' });
    expect(view(snapshot({ readings: { delivered: { state: 'error' } } })).delivered).toEqual({ state: 'unreadable', reason: '读取失败' });
  });
});

test.describe('a database function that answers with an error', () => {
  test('only "no such function" is missing (not applied yet); any other error is a failed read', () => {
    // PostgREST's "not in its schema cache", and Postgres's own undefined_function.
    expect(errorState({ code: 'PGRST202', message: 'Could not find the function christmas_tree.dashboard_funnel' })).toBe('missing');
    expect(errorState({ code: '42883', message: 'function christmas_tree.dashboard_funnel(date, uuid[]) does not exist' })).toBe('missing');
    // A function that is there but breaks inside, even with "does not exist" in its message.
    expect(errorState({ code: '42703', message: 'column e.page does not exist' })).toBe('error');
    expect(errorState({ code: '42P01', message: 'relation "christmas_tree.events" does not exist' })).toBe('error');
    expect(errorState({ code: '57014', message: 'canceling statement due to statement timeout' })).toBe('error');
    expect(errorState({ code: '', message: 'TypeError: fetch failed' })).toBe('error');
  });
});
