import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/** Builds the proxy's answer; the request carries any refreshed session cookies. */
export type Respond = (request: NextRequest) => NextResponse;

const carryOn: Respond = (request) => NextResponse.next({ request });

/**
 * Refreshes the signed-in owner's session on every page request (the
 * @supabase/ssr proxy pattern). Server Components cannot write cookies, so an
 * expired access token is swapped here and the new cookies go both to the
 * page being rendered (request) and to the browser (response).
 *
 * `decide` picks the answer from the verified session's user id (the JWT's
 * `sub` after getClaims, or undefined); by default the request carries on to
 * its page.
 */
export async function updateSession(
  request: NextRequest,
  decide: (userId: string | undefined) => Respond = () => carryOn,
) {
  // The latest cookies and headers Supabase asks for; they go on whichever
  // answer `decide` picks.
  let pending: { cookies: { name: string; value: string; options: CookieOptions }[]; headers: Record<string, string> } = {
    cookies: [],
    headers: {},
  };

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          pending = { cookies: cookiesToSet, headers: headers ?? {} };
        },
      },
    },
  );

  // Nothing may run between creating the client and this call: it is what
  // validates the token and refreshes it when needed.
  const { data } = await supabase.auth.getClaims();

  const response = decide(data?.claims.sub)(request);
  pending.cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
  // Cache-Control: private, no-store, so no CDN serves one owner's cookies to another.
  Object.entries(pending.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
