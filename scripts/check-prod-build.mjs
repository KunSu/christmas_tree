// After a normal `next build`: fail if the test-only fixture hook or its data
// made it into the production output (.next), or if the production
// instrumentation hook (src/instrumentation.ts: onRequestError, no register)
// is not the one built.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const dist = process.argv[2] ?? '.next';
// Strings that exist only in the fixture files.
const markers = ['e2edeleted', 'e2epin', 'e2ebroken', 'dashfixture', 'e2ecapture', 'e2edebug'];

const routes = Object.keys(JSON.parse(readFileSync(join(dist, 'server/app-paths-manifest.json'), 'utf8')));

const hits = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'cache' && dir === dist) continue;
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(js|json|html|rsc|txt|map)$/.test(name)) {
      const text = readFileSync(p, 'utf8');
      for (const m of markers) if (text.includes(m)) hits.push(`${p}: ${m}`);
    }
  }
};
walk(dist);

if (hits.length) {
  console.error('Test-only code found in the production build:');
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
// The built hook, loaded as Next loads it (loading runs nothing).
const hook = createRequire(import.meta.url)(resolve(dist, 'server/instrumentation.js'));
if (typeof hook.onRequestError !== 'function' || 'register' in hook) {
  console.error(`Wrong instrumentation hook in the production build: exports ${Object.keys(hook).join(', ') || 'nothing'}`);
  process.exit(1);
}

console.log(`OK: ${routes.length} routes (${routes.join(', ')}), no fixture markers in ${dist}/, onRequestError hook built`);
