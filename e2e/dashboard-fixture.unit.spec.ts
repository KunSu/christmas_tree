import { expect, test } from '@playwright/test';
import {
  answerDashboardRequest,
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

test.describe('answerDashboardRequest: matching', () => {
  test('an unknown path is not answered (the caller passes it through)', () => {
    expect(answerDashboardRequest(url('/rest/v1/some_other_table'), { method: 'GET' })).toBeNull();
  });

  test('the same path answers differently for HEAD (the count) and GET (the rows)', () => {
    const head = answerDashboardRequest(url('/rest/v1/photos'), { method: 'HEAD' });
    expect(head).not.toBeNull();
    expect(head!.headers.get('content-range')).toBe(`*/${SITE_PHOTO_COUNT}`);

    const get = answerDashboardRequest(url('/rest/v1/photos'), { method: 'GET' });
    expect(get).not.toBeNull();
  });

  test('wishlist rows come back as JSON matching the fixture', async () => {
    const res = answerDashboardRequest(url('/rest/v1/wishlist'), { method: 'GET' });
    const body = await res!.json();
    expect(body).toEqual(WISHLIST_ROWS.slice(0, WISHLIST_ROWS.length));
  });

  test('trees come back as JSON matching the fixture', async () => {
    const res = answerDashboardRequest(url('/rest/v1/trees'), { method: 'GET' });
    const body = await res!.json();
    expect(body).toEqual(TREES);
  });

  test('dashboard_sizes answers a one-row array, like a table-returning RPC', async () => {
    const res = answerDashboardRequest(url('/rest/v1/rpc/dashboard_sizes'), { method: 'POST' });
    const body = await res!.json();
    expect(body).toEqual([SIZES]);
  });

  test('a request with no method defaults to GET', async () => {
    const res = answerDashboardRequest(url('/rest/v1/trees'), undefined);
    expect(res).not.toBeNull();
    expect(await res!.json()).toEqual(TREES);
  });
});

test.describe('answerDashboardRequest: paging', () => {
  test('wishlist pages by offset/limit (what .range() sends), and >1000 rows takes two pages to reach the end', async () => {
    const page1 = await answerDashboardRequest(url('/rest/v1/wishlist', { offset: '0', limit: '1000' }), { method: 'GET' })!.json();
    expect(page1).toHaveLength(1000);
    expect(page1[0]).toEqual(WISHLIST_OLDEST);

    const page2 = await answerDashboardRequest(url('/rest/v1/wishlist', { offset: '1000', limit: '1000' }), { method: 'GET' })!.json();
    expect(page2).toHaveLength(WISHLIST_ROWS.length - 1000);
    expect(page2[page2.length - 1]).toEqual(WISHLIST_NEWEST);

    // Together, the two pages are every row, in order, with none skipped or repeated.
    expect([...page1, ...page2]).toEqual(WISHLIST_ROWS);
  });

  test('an offset past the end answers an empty page (the loader\'s signal to stop)', async () => {
    const res = answerDashboardRequest(url('/rest/v1/wishlist', { offset: String(WISHLIST_ROWS.length), limit: '1000' }), { method: 'GET' });
    expect(await res!.json()).toEqual([]);
  });

  test('photos page the same way, over a small fixture', async () => {
    const res = answerDashboardRequest(url('/rest/v1/photos', { offset: '0', limit: '1000' }), { method: 'GET' });
    expect(await res!.json()).toEqual(PHOTOS);
  });

  test('auth admin users page by page number, not offset', async () => {
    const page1 = answerDashboardRequest(url('/auth/v1/admin/users', { page: '1', per_page: '2' }), { method: 'GET' });
    expect((await page1!.json()).users).toEqual(USERS.slice(0, 2));

    const page2 = answerDashboardRequest(url('/auth/v1/admin/users', { page: '2', per_page: '2' }), { method: 'GET' });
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
