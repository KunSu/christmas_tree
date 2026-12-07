import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from './lib/supabase/proxy';
import { MAIN_ORIGIN, hostOf, legacyHosts, legacyRedirectTarget, treeHosts } from './routing/hosts';

/** Pages that need a signed-in owner. Sign-in happens only on the main domain. */
const SIGNED_IN_PATHS = /^\/(start|trees|auth)(\/|$)/;

/** Requests that never touch the session: build assets, static files, the cron endpoint. */
const NO_SESSION_PATHS = /^\/(_next\/|assets\/|api\/cron\/|favicon\.ico$)/;

export async function proxy(request: NextRequest) {
  const host = hostOf(request.headers.get('host'));
  const { pathname, search } = request.nextUrl;

  // The GitHub Pages redirect page lands here. Without a target, go to the landing page.
  if (pathname === '/legacy') {
    return NextResponse.redirect(legacyRedirectTarget() ?? new URL('/', request.url));
  }

  const legacyTarget = legacyRedirectTarget();
  if (legacyTarget && legacyHosts().includes(host)) {
    // Vercel Cron calls the keep-alive endpoint on whichever domain is production.
    if (pathname.startsWith('/api/cron/')) return NextResponse.next();
    return NextResponse.redirect(legacyTarget, 301);
  }

  const slug = treeHosts()[host];
  if (slug) {
    // A tree's own domain only shows trees; nobody signs in there.
    if (pathname === '/') {
      const url = request.nextUrl.clone();
      url.pathname = `/t/${slug}`;
      return NextResponse.rewrite(url);
    }
    if (SIGNED_IN_PATHS.test(pathname)) return NextResponse.redirect(`${MAIN_ORIGIN}${pathname}${search}`);
    return NextResponse.next();
  }

  if (NO_SESSION_PATHS.test(pathname)) return NextResponse.next();
  return updateSession(request);
}
