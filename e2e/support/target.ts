import { execFileSync } from 'node:child_process';

/**
 * Which Supabase the E2E run talks to, settled once in the main Playwright
 * process (workers and the web server inherit the result through env).
 *
 * E2E_SUPABASE=local   the local stack (`npm run db:local`); fails if it is not up
 * E2E_SUPABASE=remote  the project in .env.local, which is the live one
 * unset                local when it is up, else remote with a warning (on CI: local only)
 *
 * The remote project also serves real visitors and other apps' schemas: tests
 * there race each other, hit sign-in rate limits and see other branches'
 * migrations. Local starts from the repo's migrations every `db:local`.
 */
function localStack(): Record<string, string> | null {
  try {
    const out = execFileSync('supabase', ['status', '-o', 'env'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 15_000,
    });
    const vars: Record<string, string> = {};
    for (const line of out.split('\n')) {
      const m = line.match(/^([A-Z_]+)="?([^"]*)"?$/);
      if (m) vars[m[1]] = m[2];
    }
    return vars.API_URL ? vars : null;
  } catch {
    return null;
  }
}

if (!process.env.E2E_SUPABASE_TARGET) {
  const want = process.env.E2E_SUPABASE ?? (process.env.CI ? 'local' : 'auto');
  const local = want === 'remote' ? null : localStack();
  if (local) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = local.API_URL;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = local.PUBLISHABLE_KEY ?? local.ANON_KEY;
    process.env.SUPABASE_SECRET_KEY = local.SECRET_KEY ?? local.SERVICE_ROLE_KEY;
    process.env.E2E_SUPABASE_TARGET = 'local';
  } else if (want === 'local') {
    throw new Error(
      'E2E_SUPABASE=local, but no local Supabase is running. It needs Docker ' +
        '(`brew install --cask orbstack`, then open OrbStack once), then `npm run db:local`.',
    );
  } else {
    if (want === 'auto') {
      console.warn(
        'E2E: no local Supabase running, so this run uses the live project in .env.local. ' +
          'Start the local one with `npm run db:local` (needs Docker).',
      );
    }
    process.env.E2E_SUPABASE_TARGET = 'remote';
  }
}
