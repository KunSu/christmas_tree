import type { Instrumentation } from 'next';
import { recordServerEvent } from './server';

/** The routes whose server errors are recorded by template; every other route is recorded as 'other' (never a real path). */
const RECORDED_ROUTES = new Set(['/', '/auth/callback', '/start', '/t/[slug]']);
/** The contract's pattern for error_type: a short class name. */
const CLASS_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/**
 * Next reports a page as `/t/[slug]/page` (or already normalized) and a
 * route handler as `/auth/callback/route`; route groups and slots are not
 * part of the address. Returns the address template.
 */
function routeTemplate(routePath: string): string {
  const segments = routePath
    .split('/')
    .filter((s) => s !== '' && !(s.startsWith('(') && s.endsWith(')')) && !s.startsWith('@'));
  const last = segments.at(-1);
  if (last === 'page' || last === 'route') segments.pop();
  return `/${segments.join('/')}`;
}

/** The class of what was thrown: its own name, else its constructor's, else plain `Error`; anything not an Error is `NonError`. */
function errorType(error: unknown): string {
  if (!(error instanceof Error)) return 'NonError';
  if (error.name !== 'Error' && CLASS_NAME.test(error.name)) return error.name;
  const ctor = error.constructor?.name;
  if (typeof ctor === 'string' && CLASS_NAME.test(ctor)) return ctor;
  return 'Error';
}

/**
 * The server_error properties for an error on `routePath`: one of the four
 * route templates, else 'other'; null when `routePath` is not an address.
 * Never reads the message, the URL, the path or the slug, and never passes
 * on a route outside the four.
 */
export function serverErrorProps(error: unknown, routePath: string): { route: string; error_type: string } | null {
  if (typeof routePath !== 'string' || !routePath.startsWith('/')) return null;
  const template = routeTemplate(routePath);
  const route = RECORDED_ROUTES.has(template) ? template : 'other';
  return { route, error_type: errorType(error) };
}

/** Errors already recorded, so one error Next reports twice is one Event. */
const seen = new WeakSet<object>();

type RequestErrorArgs = Parameters<Instrumentation.onRequestError>;

/**
 * Records one server_error per error. `request` is never
 * read (it carries the URL). Never throws: a failure to record is dropped.
 */
export async function reportRequestError(
  error: RequestErrorArgs[0],
  _request: RequestErrorArgs[1],
  context: RequestErrorArgs[2],
  record: (props: { route: string; error_type: string }) => Promise<void> = (props) => recordServerEvent('server_error', props),
): Promise<void> {
  try {
    const props = serverErrorProps(error, context.routePath);
    if (!props) return;
    if (typeof error === 'object' && error !== null) {
      if (seen.has(error)) return;
      seen.add(error);
    }
    await record(props);
  } catch {
    // Recording an error must never become one.
  }
}
