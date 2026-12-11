import { expect, test } from '@playwright/test';
import { reportRequestError, serverErrorProps } from '../src/events/requestError';

/**
 * Server errors (src/events/requestError.ts, Next's onRequestError hook):
 * the four recorded routes by template, every other route as 'other', with an
 * error type and nothing of the message, URL, path or slug. A fake recorder;
 * nothing leaves the process.
 */

const request = { path: '/t/abc123?x=1', method: 'GET', headers: { host: 'example.com' } };
const render = { routerKind: 'App Router', routeType: 'render', revalidateReason: undefined } as const;

test('the four routes are recorded by template, in the forms Next reports them', () => {
  const error = new TypeError('get_tree(abc123) failed');
  expect(serverErrorProps(error, '/page')).toEqual({ route: '/', error_type: 'TypeError' });
  expect(serverErrorProps(error, '/')).toEqual({ route: '/', error_type: 'TypeError' });
  expect(serverErrorProps(error, '/t/[slug]/page')).toEqual({ route: '/t/[slug]', error_type: 'TypeError' });
  expect(serverErrorProps(error, '/t/[slug]')).toEqual({ route: '/t/[slug]', error_type: 'TypeError' });
  expect(serverErrorProps(error, '/start/page')).toEqual({ route: '/start', error_type: 'TypeError' });
  expect(serverErrorProps(error, '/auth/callback/route')).toEqual({ route: '/auth/callback', error_type: 'TypeError' });
  expect(serverErrorProps(error, '/auth/callback')).toEqual({ route: '/auth/callback', error_type: 'TypeError' });
});

test('any other route is recorded as other, never by its path', () => {
  const error = new RangeError('x');
  for (const route of ['/trees/page', '/privacy/page', '/api/sync/route', '/api/cron/keepalive/route', '/site-dashboard/page', '/proxy', '/t/abc123', '/t/abc123/page']) {
    expect(serverErrorProps(error, route), route).toEqual({ route: 'other', error_type: 'RangeError' });
  }
});

test('a route path that is not an address is not recorded', () => {
  for (const route of ['', 'page', 'abc123/page', undefined, null, 42]) {
    expect(serverErrorProps(new Error('x'), route as string), String(route)).toBeNull();
  }
});

test('the error type is the class name, never the message; anything odd becomes a short class', () => {
  class PostgrestFailure extends Error {}
  const named = new Error('the slug abc123 was not found');
  named.name = 'AbortError';
  expect(serverErrorProps(new PostgrestFailure('abc123'), '/t/[slug]/page')?.error_type).toBe('PostgrestFailure');
  expect(serverErrorProps(named, '/t/[slug]/page')?.error_type).toBe('AbortError');
  expect(serverErrorProps(new Error('abc123'), '/t/[slug]/page')?.error_type).toBe('Error');

  const weird = new Error('m');
  weird.name = 'get_tree(abc123) failed: https://x';
  expect(serverErrorProps(weird, '/t/[slug]/page')?.error_type).toBe('Error');
  expect(serverErrorProps('a thrown string abc123', '/t/[slug]/page')?.error_type).toBe('NonError');
  expect(serverErrorProps(null, '/t/[slug]/page')?.error_type).toBe('NonError');
  expect(serverErrorProps({ name: 'abc123', message: 'abc123' }, '/t/[slug]/page')?.error_type).toBe('NonError');
});

test('one Event per error, with only the route template and the type', async () => {
  const recorded: Record<string, unknown>[] = [];
  const record = async (props: Record<string, string>) => {
    recorded.push(props);
  };
  const error = new Error('get_tree(abc123) failed');
  await reportRequestError(error, request, { ...render, routePath: '/t/[slug]/page' }, record);
  // Next can report the same error twice (the page and its metadata share one read).
  await reportRequestError(error, request, { ...render, routePath: '/t/[slug]/page' }, record);
  await reportRequestError(new TypeError('y abc123'), request, { ...render, routePath: '/trees/page' }, record);
  expect(recorded).toEqual([{ route: '/t/[slug]', error_type: 'Error' }, { route: 'other', error_type: 'TypeError' }]);
  expect(JSON.stringify(recorded)).not.toContain('trees');
  expect(JSON.stringify(recorded)).not.toContain('abc123');
});

test('the hook never throws, whatever the recorder or the error does', async () => {
  const hostile = new Proxy(
    {},
    {
      get() {
        throw new Error('no');
      },
      getPrototypeOf() {
        throw new Error('no');
      },
    },
  );
  const failing = async () => {
    throw new Error('log_event down');
  };
  await expect(reportRequestError(new Error('x'), request, { ...render, routePath: '/page' }, failing)).resolves.toBeUndefined();
  await expect(reportRequestError(hostile, request, { ...render, routePath: '/page' }, async () => {})).resolves.toBeUndefined();
});
