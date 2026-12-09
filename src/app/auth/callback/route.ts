import { after, NextResponse, type NextRequest } from 'next/server';
import { recordServerEvent } from '../../../events/server';
import { VISITOR_COOKIE } from '../../../events/visitorId';
import { createClient } from '../../../lib/supabase/server';
import { originFrom } from '../../../owner/load';
import { exchangeCode, signInCallback } from '../../../owner/signInCallback';

/**
 * Google sends the owner back here through Supabase with a one-time `code`.
 * Swapping it for a session sets the auth cookies; /start then decides where
 * they go. A cancelled or failed sign-in goes back to the landing page.
 * Either way the result is recorded once the redirect is out
 * (src/owner/signInCallback.ts).
 */
export async function GET(request: NextRequest) {
  const to = await signInCallback(
    {
      origin: originFrom(request.headers),
      code: request.nextUrl.searchParams.get('code'),
      visitorCookie: request.cookies.get(VISITOR_COOKIE)?.value,
    },
    {
      exchange: async (code) => exchangeCode(await createClient(), code),
      // After the redirect is sent, so recording never slows a sign-in down.
      record: (name, props, who) => after(() => recordServerEvent(name, props, who)),
    },
  );
  return NextResponse.redirect(to);
}
