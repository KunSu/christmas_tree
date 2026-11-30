import { NextResponse, type NextRequest } from 'next/server';

/** Host -> tree slug, shown at the root path of that host. */
const TREE_BY_HOST: Record<string, string> = {
  'minionai-christmas-tree-minnie.vercel.app': 'minnie',
  'minionai-christmas-tree-rose.vercel.app': 'rose',
};

/** Old domain; every path goes to the family tree's domain. */
const LEGACY_HOST = 'christmastree-rose.vercel.app';
const LEGACY_TARGET = 'https://minionai-christmas-tree-minnie.vercel.app/';

export function proxy(request: NextRequest) {
  const host = (request.headers.get('host') ?? '').toLowerCase().replace(/:\d+$/, '');
  const { pathname } = request.nextUrl;

  if (host === LEGACY_HOST) {
    // Vercel Cron calls the keep-alive endpoint on whichever domain is production.
    if (pathname.startsWith('/api/cron/')) return NextResponse.next();
    return NextResponse.redirect(LEGACY_TARGET, 301);
  }

  const slug = TREE_BY_HOST[host];
  if (slug && pathname === '/') {
    const url = request.nextUrl.clone();
    url.pathname = `/t/${slug}`;
    return NextResponse.rewrite(url);
  }

  return NextResponse.next();
}
