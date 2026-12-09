import { expect, test } from '@playwright/test';
import { reportRequestError, serverErrorProps } from '../src/events/requestError';

/**
 * Server errors (src/events/requestError.ts, Next's onRequestError hook):
 * only the four recorded routes, by template, with an error type and nothing
 * of the message, URL, path or slug. A fake recorder; nothing leaves the process.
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

test('other routes are not recorded', () => {
  const error = new Error('x');
  for (const route of ['/trees/page', '/privacy/page', '/api/sync/route', '/api/cron/keepalive/route', '/site-dashboard/page', '/proxy', '/t/abc123', '']) {
    expect(serverErrorProps(error, route), route).toBeNull();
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
  await reportRequestError(new Error('y'), request, { ...render, routePath: '/trees/page' }, record);
  expect(recorded).toEqual([{ route: '/t/[slug]', error_type: 'Error' }]);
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
