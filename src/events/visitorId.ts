import type { EventsMode } from './mode';

/**
 * The Visitor ID cookie: a random UUID that holds nothing about the person,
 * one per domain (no Domain attribute, so a Dedicated domain has its own),
 * unreadable by page scripts (HttpOnly). Set by src/proxy.ts; read on the
 * server only (the endpoint, and later the sign-in callback).
 */
export const VISITOR_COOKIE = 'vid';
/** 400 days, the longest a browser keeps a cookie. */
export const VISITOR_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The cookie's value when it is a Visitor ID, else null (a made-up value is never passed on). */
export const validVisitorId = (value: string | undefined | null): string | null =>
  value && UUID.test(value) ? value.toLowerCase() : null;

/** The cookie to set on a page answer, or null: only in Production, only when the browser has no valid one. */
export function newVisitorCookie(mode: EventsMode, existing: string | undefined) {
  if (mode === 'off' || validVisitorId(existing)) return null;
  return {
    name: VISITOR_COOKIE,
    value: crypto.randomUUID(),
    httpOnly: true,
    secure: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: VISITOR_COOKIE_MAX_AGE,
  };
}
