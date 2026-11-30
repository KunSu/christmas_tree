import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '../../../lib/supabase/server';
import { originFrom } from '../../../owner/load';

/**
 * Google sends the owner back here through Supabase with a one-time `code`.
 * Swapping it for a session sets the auth cookies; /start then decides where
 * they go. A cancelled or failed sign-in goes back to the landing page.
 */
export async function GET(request: NextRequest) {
  const origin = originFrom(request.headers);
  const code = request.nextUrl.searchParams.get('code');
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}/start`);
  }
  return NextResponse.redirect(`${origin}/?signin=failed`);
}
