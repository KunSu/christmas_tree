import { expect, test } from '@playwright/test';
import {
  answerDashboardRequest,
  FIXTURE_MAX_ROWS,
  FIXTURE_MAX_USERS_PER_PAGE,
  DASHBOARD_READS,
  dashboardFixtureFetch,
  EVENTS_SUMMARY,
  headerFrom,
  PHOTOS,
  SITE_PHOTO_COUNT,
  SIZES,
  TREES,
  USERS,
  WISHLIST_NEWEST,
  WISHLIST_OLDEST,
  WISHLIST_ROWS,
} from './fixtures/dashboard';
import { DASHBOARD_FETCH_KEY, dashboardFetch, registerDashboardFetch } from '../src/dashboard/fixtureSeam';

/**
 * The E2E-only fetch hook's request matching and paging
 * (src/instrumentation.e2e.ts + e2e/fixtures/dashboard.ts), driven directly
 * with fake requests: no browser, no server, no real Supabase project.
 */

const BASE = 'https://project.supabase.co';
const url = (path: string, query: Record<string, string> = {}) => {
  const u = new URL(BASE + path);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  return u;
};

/** A table read exactly as the loader sends it (columns, order, filters), plus `extra` params. */
const read = (table: keyof typeof DASHBOARD_READS, extra: Record<string, string> = {}) =>
  url(`/rest/v1/${table}`, { ...DASHBOARD_READS[table], ...extra });

test.describe('answerDashboardRequest: matching', () => {
  test('an unknown path is not answered (the caller passes it through)', () => {
    expect(answerDashboardRequest(url('/rest/v1/some_other_table'), { method: 'GET' })).toBeNull();
  });

  test('the same path answers differently for HEAD (the count) and GET (the rows)', () => {
    const head = answerDashboardRequest(url('/rest/v1/photos'), { method: 'HEAD' });
    expect(head).not.toBeNull();
    expect(head!.headers.get('content-range')).toBe(`*/${SITE_PHOTO_COUNT}`);

    const get = answerDashboardRequest(read('photos'), { method: 'GET' });
    expect(get).not.toBeNull();
  });

  test('wishlist rows come back as JSON matching the fixture, one capped page at a time', async () => {
    const res = answerDashboardRequest(read('wishlist'), { method: 'GET' });
    const body = await res!.json();
    expect(body).toEqual(WISHLIST_ROWS.slice(0, FIXTURE_MAX_ROWS));
  });

  test('trees come back as JSON matching the fixture', async () => {
    const res = answerDashboardRequest(read('trees'), { method: 'GET' });
    const body = await res!.json();
    expect(body).toEqual(TREES);
  });

  test('dashboard_sizes answers a one-row array, like a table-returning RPC', async () => {
    const res = answerDashboardRequest(url('/rest/v1/rpc/dashboard_sizes'), { method: 'POST' });
    const body = await res!.json();
    expect(body).toEqual([SIZES]);
  });

  test('events_summary answers the document itself, not a row array (a scalar jsonb function)', async () => {
    const res = answerDashboardRequest(url('/rest/v1/rpc/events_summary'), { method: 'POST' });
    const body = await res!.json();
    expect(body).toEqual(EVENTS_SUMMARY);
    expect(Array.isArray(body)).toBe(false);
  });

  test('a request with no method defaults to GET', async () => {
    const res = answerDashboardRequest(read('trees'), undefined);
    expect(res).not.toBeNull();
    expect(await res!.json()).toEqual(TREES);
  });
});

test.describe('answerDashboardRequest: only the reads the loader is meant to send', () => {
  test('a photos read that brings back the tree slug is refused', () => {
    expect(() =>
      answerDashboardRequest(read('photos', { select: 'tree_id,created_at,trees!inner(slug)' }), { method: 'GET' }),
    ).toThrow(/select/);
  });

  test('a paged read without a stable order is refused', () => {
    const unordered = read('wishlist');
    unordered.searchParams.delete('order');
    expect(() => answerDashboardRequest(unordered, { method: 'GET' })).toThrow(/order/);
  });

  test('a trees read that does not leave out the imported trees is refused', () => {
    const unfiltered = read('trees');
    unfiltered.searchParams.delete('slug');
    expect(() => answerDashboardRequest(unfiltered, { method: 'GET' })).toThrow(/slug/);
  });
});

test.describe('dashboardFixtureFetch: fails closed', () => {
  test('answers a Dashboard read from the fixture', async () => {
    const res = await dashboardFixtureFetch(read('trees').href, { method: 'GET' });
    expect(await res.json()).toEqual(TREES);
  });

  test('throws instead of letting a request it cannot answer go out', async () => {
    await expect(dashboardFixtureFetch(`${BASE}/rest/v1/some_other_table`, { method: 'GET' })).rejects.toThrow(/not answered/);
    await expect(dashboardFixtureFetch(new Request(`${BASE}/rest/v1/wishlist`, { method: 'DELETE' }))).rejects.toThrow(/not answered/);
  });
});

test.describe('answerDashboardRequest: paging', () => {
  test('wishlist pages by offset/limit (what .range() sends), at most FIXTURE_MAX_ROWS a request', async () => {
    const rows = [];
    for (const offset of [0, 500, 1000]) {
      const page = await answerDashboardRequest(read('wishlist', { offset: String(offset), limit: '1000' }), { method: 'GET' })!.json();
      expect(page.length).toBeLessThanOrEqual(FIXTURE_MAX_ROWS);
      rows.push(...page);
    }
    expect(rows[0]).toEqual(WISHLIST_OLDEST);
    expect(rows[rows.length - 1]).toEqual(WISHLIST_NEWEST);
    // Together, the pages are every row, in order, with none skipped or repeated.
    expect(rows).toEqual(WISHLIST_ROWS);
  });

  test('an offset past the end answers an empty page (the loader\'s signal to stop)', async () => {
    const res = answerDashboardRequest(read('wishlist', { offset: String(WISHLIST_ROWS.length), limit: '1000' }), { method: 'GET' });
    expect(await res!.json()).toEqual([]);
  });

  test('photos page the same way, over a small fixture', async () => {
    const res = answerDashboardRequest(read('photos', { offset: '0', limit: '1000' }), { method: 'GET' });
    expect(await res!.json()).toEqual(PHOTOS);
  });

  test('auth admin users page by page number, not offset, at most FIXTURE_MAX_USERS_PER_PAGE a page', async () => {
    expect(FIXTURE_MAX_USERS_PER_PAGE).toBe(2);
    const page1 = answerDashboardRequest(url('/auth/v1/admin/users', { page: '1', per_page: '1000' }), { method: 'GET' });
    expect((await page1!.json()).users).toEqual(USERS.slice(0, 2));

    const page2 = answerDashboardRequest(url('/auth/v1/admin/users', { page: '2', per_page: '1000' }), { method: 'GET' });
    expect((await page2!.json()).users).toEqual(USERS.slice(2, 4));
  });
});

test.describe('headerFrom', () => {
  test('reads a header from a plain fetch(url, { headers: {...} }) call, case-insensitively', () => {
    expect(headerFrom(BASE, { headers: { ApiKey: 'secret-123' } }, 'apikey')).toBe('secret-123');
    expect(headerFrom(BASE, { headers: {} }, 'apikey')).toBeNull();
    expect(headerFrom(BASE, undefined, 'apikey')).toBeNull();
  });

  test('reads a header from a Headers instance', () => {
    const headers = new Headers();
    headers.set('apikey', 'secret-456');
    expect(headerFrom(BASE, { headers }, 'apikey')).toBe('secret-456');
  });

  test('reads a header from an array-of-pairs Headers init', () => {
    expect(headerFrom(BASE, { headers: [['apikey', 'secret-789']] }, 'apikey')).toBe('secret-789');
  });

  test('reads a header from a Request object when no init is given', () => {
    const req = new Request(BASE, { headers: { apikey: 'secret-abc' } });
    expect(headerFrom(req, undefined, 'apikey')).toBe('secret-abc');
  });
});

test.describe('dashboardFetch: what the loader reads through', () => {
  const forget = () => delete (globalThis as Record<symbol, unknown>)[DASHBOARD_FETCH_KEY];

  test('a normal build uses the normal fetch', () => {
    expect(dashboardFetch(false)).toBeUndefined();
  });

  test('a fixture build whose hook never ran gets nothing, so it reads nothing', () => {
    forget();
    expect(dashboardFetch(true)).toBeNull();
  });

  test('a fixture build reads through the fetch the hook registered', () => {
    registerDashboardFetch(dashboardFixtureFetch);
    try {
      expect(dashboardFetch(true)).toBe(dashboardFixtureFetch);
    } finally {
      forget();
    }
  });
});
