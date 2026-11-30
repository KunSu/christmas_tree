// After a normal `next build`: fail if any test-only route or fixture data
// made it into the production output (.next).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? '.next';
// Strings that exist only in the fixture route and fixture files.
const markers = ['/e2e/tree', 'minnie-rose', 'minnie-18', 'e2ecollapsed'];

const routes = Object.keys(JSON.parse(readFileSync(join(dist, 'server/app-paths-manifest.json'), 'utf8')));
const leakedRoutes = routes.filter((r) => r.startsWith('/e2e'));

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

if (leakedRoutes.length || hits.length) {
  console.error('Test-only code found in the production build:');
  for (const r of leakedRoutes) console.error(`  route ${r}`);
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
console.log(`OK: ${routes.length} routes (${routes.join(', ')}), no fixture markers in ${dist}/`);
