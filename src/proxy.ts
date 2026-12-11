import { NextResponse, type NextRequest } from 'next/server';
import { dashboardOwnerIds, mayOpenDashboard } from './dashboard/access';
import { DASHBOARD_DEBUG_HEADER, DASHBOARD_OPEN_HEADER, DEBUG_PARAM, isDebugParam } from './dashboard/route';
import { eventsMode } from './events/mode';
import { VISITOR_COOKIE, newVisitorCookie } from './events/visitorId';
import { updateSession, type Respond } from './lib/supabase/proxy';
import { MAIN_ORIGIN, hostOf, legacyHosts, legacyRedirectTarget, treeHosts } from './routing/hosts';

/** Pages that need a signed-in owner. Sign-in happens only on the main domain. */
const SIGNED_IN_PATHS = /^\/(start|trees|auth)(\/|$)/;

/** Requests that never touch the session: build assets, static files, the cron endpoint, the Events endpoint (it reads the session itself). */
const NO_SESSION_PATHS = /^\/(_next\/|assets\/|api\/cron\/|api\/sync$|favicon\.ico$)/;

/** Answers that are not a page, so never get the Visitor ID cookie: build assets, files, every API route. */
const NOT_A_PAGE = /^\/(_next\/|assets\/|api\/|[^/]+\.(ico|svg|png|txt|xml|webmanifest)$)/i;

/**
 * Whether the path names a page, read the way Next resolves it: `%xx`
 * decoded (so /%61pi/sync is the endpoint) and any case. A path that does
 * not decode is not a page (Next refuses it).
 */
function isPagePath(pathname: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  return !NOT_A_PAGE.test(decoded);
}

/**
 * Gives a browser its Visitor ID (src/events/visitorId.ts) on a page answer,
 * in Production only, when it has no valid one. Each domain sets its own
 * (no Domain attribute), so a Dedicated domain's id is not the main one's.
 */
function withVisitorId(request: NextRequest, response: NextResponse): NextResponse {
  if (!isPagePath(request.nextUrl.pathname)) return response;
  const cookie = newVisitorCookie(eventsMode(), request.cookies.get(VISITOR_COOKIE)?.value);
  if (cookie) response.cookies.set(cookie);
  return response;
}

/**
 * The owner-only Dashboard. No page answers /dashboard itself: its pages live
 * under /site-dashboard, and next.config.ts rewrites /dashboard there only
 * when the request carries DASHBOARD_OPEN_HEADER, which only this proxy sets,
 * and only for the allowed site owner on the main domain. Everyone else
 * carries on to /dashboard as it is, which nothing answers, so they get the
 * site's ordinary 404, the same in every byte as any unknown address; and
 * next.config.ts sends /site-dashboard without the header where nothing
 * answers either. The layout and every page check the gate again.
 *
 * Case-insensitive, as next.config.ts rewrites match: /Dashboard is the
 * Dashboard too.
 *
 * (A rewrite from here would not do: Next names its target in a response
 * header, which tells a refused request from an unknown one.)
 */
const DASHBOARD_ADDRESS = /^\/dashboard(\/|$)/i;

/** Never indexed, never kept by a shared cache. Only allowed answers carry them. */
const DASHBOARD_HEADERS = { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'private, no-store' };

/** Lets the request on with its headers as cleaned below, never as the browser sent them. */
const carryOn: Respond = (request) => NextResponse.next({ request });

const openDashboard: Respond = (request) => {
  request.headers.set(DASHBOARD_OPEN_HEADER, '1');
  // Debug mode is read only here, for a request already let in.
  if (isDebugParam(request.nextUrl.searchParams.get(DEBUG_PARAM))) request.headers.set(DASHBOARD_DEBUG_HEADER, '1');
  const response = NextResponse.next({ request });
  for (const [key, value] of Object.entries(DASHBOARD_HEADERS)) response.headers.set(key, value);
  return response;
};

export async function proxy(request: NextRequest) {
  // Whatever a browser sends in their place, the Dashboard's switches are this
  // proxy's alone: gone from every request, on every path and host, before
  // anything else. Every branch below that lets the request on passes this
  // cleaned `request` along (a bare NextResponse.next() would forward the
  // browser's headers as they came).
  request.headers.delete(DASHBOARD_OPEN_HEADER);
  request.headers.delete(DASHBOARD_DEBUG_HEADER);

  const host = hostOf(request.headers.get('host'));
  const { pathname, search } = request.nextUrl;

  // The GitHub Pages redirect page lands here. Without a target, go to the landing page.
  if (pathname === '/legacy') {
    return NextResponse.redirect(legacyRedirectTarget() ?? new URL('/', request.url));
  }

  const legacyTarget = legacyRedirectTarget();
  if (legacyTarget && legacyHosts().includes(host)) {
    // Vercel Cron calls the keep-alive endpoint on whichever domain is production.
    if (pathname.startsWith('/api/cron/')) return carryOn(request);
    return NextResponse.redirect(legacyTarget, 301);
  }

  const slug = treeHosts()[host];
  if (slug) {
    // A tree's own domain only shows trees; nobody signs in there.
    if (pathname === '/') {
      const url = request.nextUrl.clone();
      url.pathname = `/t/${slug}`;
      return withVisitorId(request, NextResponse.rewrite(url, { request }));
    }
    if (SIGNED_IN_PATHS.test(pathname)) return NextResponse.redirect(`${MAIN_ORIGIN}${pathname}${search}`);
    return withVisitorId(request, carryOn(request));
  }

  if (NO_SESSION_PATHS.test(pathname)) return carryOn(request);

  if (DASHBOARD_ADDRESS.test(pathname)) {
    // An empty allowlist lets nobody in; the user id comes from getClaims.
    const ownerIds = dashboardOwnerIds();
    return withVisitorId(
      request,
      await updateSession(request, (userId) =>
        mayOpenDashboard({ userId, ownerIds, onTreeHost: false }) ? openDashboard : carryOn,
      ),
    );
  }

  return withVisitorId(request, await updateSession(request));
}
