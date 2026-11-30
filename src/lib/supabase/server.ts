import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/**
 * Supabase client for Server Components, Server Actions and Route Handlers
 * (the @supabase/ssr pattern for the Next.js App Router). Uses the publishable
 * key: a visitor without a session is `anon`, a signed-in owner is
 * `authenticated` through their auth cookies. Create one per request.
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a Server Component, which cannot set cookies. Safe to
            // ignore once a proxy refreshes sessions on every request.
          }
        },
      },
    },
  );
}
