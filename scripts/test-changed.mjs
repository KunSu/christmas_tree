// Run only the E2E specs a change can affect, for the edit-test loop. The full
// suite (`npm run test:e2e`) still runs once before a commit.
//
//   npm run test:changed [-- --dry] [-- <playwright args>]
//
// Changed = commits since origin/master, plus staged, unstaged and untracked
// files. A changed spec runs itself; a changed src or e2e/support file runs
// every spec whose text names its file stem (an import or a mention); the
// unit project always runs. A change to the config, the lockfile or the
// fixture build runs everything.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const git = (...args) => spawnSync('git', args, { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
const base = git('merge-base', 'HEAD', 'origin/master')[0] ?? 'HEAD';
// TEST_CHANGED_FILES (comma-separated) replaces the git lookup, to check the mapping.
const changed = process.env.TEST_CHANGED_FILES ? process.env.TEST_CHANGED_FILES.split(',') : [...new Set([
  ...git('diff', '--name-only', base),
  ...git('ls-files', '--others', '--exclude-standard'),
])];

const EVERYTHING = /^(playwright\.config\.ts|package(-lock)?\.json|next\.config\.ts|scripts\/start-e2e\.mjs|e2e\/fixtures\/)/;
const specs = readdirSync('e2e').filter((f) => f.endsWith('.spec.ts') && !f.endsWith('.unit.spec.ts')).map((f) => join('e2e', f));
const text = new Map(specs.map((s) => [s, readFileSync(s, 'utf8')]));

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const pass = args.filter((a) => a !== '--dry');

let pick = new Set();
const unmatched = [];
let all = false;
for (const file of changed) {
  if (EVERYTHING.test(file)) all = true;
  else if (specs.includes(file)) pick.add(file);
  else if (/^(src|e2e\/support)\//.test(file)) {
    const stem = basename(file, extname(file)).replace(/\.e2e$/, '');
    const hits = specs.filter((s) => new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text.get(s)));
    hits.forEach((s) => pick.add(s));
    if (!hits.length) unmatched.push(file);
  }
}

if (all) console.log('test:changed: a change to the config or the build inputs: running the whole suite.');
else {
  console.log(`test:changed: ${changed.length} changed file(s) -> unit + ${pick.size} spec(s)`);
  for (const s of pick) console.log(`  ${s}`);
  if (unmatched.length) console.log(`  no spec names these (only unit covers them): ${unmatched.join(', ')}`);
}
if (dry) process.exit(0);

const run = (extra) => spawnSync('npx', ['playwright', 'test', ...extra, ...pass], { stdio: 'inherit' }).status ?? 1;
if (all) process.exit(run([]));
let status = run(['--project=unit']);
if (pick.size) status = run(['--project=desktop-chromium', '--project=iphone-webkit', ...pick]) || status;
process.exit(status);
