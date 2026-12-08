import { NextResponse, type NextRequest } from 'next/server';
import { dashboardOwnerIds, mayOpenDashboard } from './dashboard/access';
import { DASHBOARD_OPEN_HEADER } from './dashboard/route';
import { updateSession, type Respond } from './lib/supabase/proxy';
import { MAIN_ORIGIN, hostOf, legacyHosts, legacyRedirectTarget, treeHosts } from './routing/hosts';

/** Pages that need a signed-in owner. Sign-in happens only on the main domain. */
const SIGNED_IN_PATHS = /^\/(start|trees|auth)(\/|$)/;

/** Requests that never touch the session: build assets, static files, the cron endpoint. */
const NO_SESSION_PATHS = /^\/(_next\/|assets\/|api\/cron\/|favicon\.ico$)/;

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
  const response = NextResponse.next({ request });
  for (const [key, value] of Object.entries(DASHBOARD_HEADERS)) response.headers.set(key, value);
  return response;
};

export async function proxy(request: NextRequest) {
  // Whatever a browser sends in its place, the Dashboard's switch is this
  // proxy's alone: gone from every request, on every path and host, before
  // anything else. Every branch below that lets the request on passes this
  // cleaned `request` along (a bare NextResponse.next() would forward the
  // browser's headers as they came).
  request.headers.delete(DASHBOARD_OPEN_HEADER);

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
      return NextResponse.rewrite(url, { request });
    }
    if (SIGNED_IN_PATHS.test(pathname)) return NextResponse.redirect(`${MAIN_ORIGIN}${pathname}${search}`);
    return carryOn(request);
  }

  if (NO_SESSION_PATHS.test(pathname)) return carryOn(request);

  if (DASHBOARD_ADDRESS.test(pathname)) {
    // An empty allowlist lets nobody in; the user id comes from getClaims.
    const ownerIds = dashboardOwnerIds();
    return updateSession(request, (userId) =>
      mayOpenDashboard({ userId, ownerIds, onTreeHost: false }) ? openDashboard : carryOn,
    );
  }

  return updateSession(request);
}
