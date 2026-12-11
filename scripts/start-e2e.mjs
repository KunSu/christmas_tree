// Playwright's web server: the production build with the test-only fixture
// routes (E2E_FIXTURES=1), on the port of E2E_BASE_URL (default
// http://127.0.0.1:4200) so worktrees testing at once each take their own.
// It builds only when the build inputs changed since the last E2E build.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUTS = ['src', 'public', 'e2e/fixtures', 'next.config.ts', 'tsconfig.json', 'postcss.config.mjs', 'package-lock.json', '.env.local'];
const STAMP = '.next/e2e-build-stamp';
const env = { ...process.env, E2E_FIXTURES: '1' };

function hashInputs() {
  const hash = createHash('sha1');
  const add = (path) => {
    if (!existsSync(path)) return;
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) add(join(path, name));
    } else {
      hash.update(path).update(readFileSync(path));
    }
  };
  INPUTS.forEach(add);
  // NEXT_PUBLIC_ values are baked into the build: a switch between local and live Supabase rebuilds.
  hash.update(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '');
  return hash.digest('hex');
}

// The BUILD_ID is in the stamp too: any other build (a plain `next build`)
// changes it, so its output is never mistaken for the E2E build.
const buildId = () => (existsSync('.next/BUILD_ID') ? readFileSync('.next/BUILD_ID', 'utf8') : '');
const inputs = hashInputs();
if (!existsSync(STAMP) || readFileSync(STAMP, 'utf8') !== `${inputs} ${buildId()}`) {
  const build = spawnSync('npx', ['next', 'build'], { stdio: 'inherit', env });
  if (build.status !== 0) process.exit(build.status ?? 1);
  writeFileSync(STAMP, `${inputs} ${buildId()}`);
}

const url = new URL(process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4200');
const port = url.port || (url.protocol === 'https:' ? '443' : '80');
const child = spawn('npx', ['next', 'start', '-H', url.hostname, '-p', port], { stdio: 'inherit', env });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
