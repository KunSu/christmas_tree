#!/usr/bin/env node
// One-off import of the three trees owned by OWNER_EMAIL:
//   minnie  family tree   master:public/assets/photos      style classic
//   rose    Rose's tree   a41e987:public/assets/photos     style rose
//   demo    demo tree     Minion photos from Wikimedia Commons, style classic
//
// Usage: node scripts/import-trees.mjs --work <scratch dir> [--only minnie,rose,demo] [--force]
//
// Runs only on a local machine with the secret key (SUPABASE_SECRET_KEY in
// .env.local). No npm dependencies: images go through macOS `sips` (decode,
// sRGB, orientation, resize) and `cwebp` (encode, metadata stripped); the
// database and Storage are reached with fetch.
//
// Idempotent: trees are upserted by slug, files are named by their content
// hash and uploaded only when missing, photo rows are rewritten only when
// they differ from the source, and stale imported files are removed. It
// refuses to touch a tree that holds photos uploaded through the website
// unless --force is given (then the source replaces them).
//
// After each tree it verifies, as anon, that get_tree returns the photos in
// the expected order and that every public URL answers 200 to a HEAD request.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const BUCKET = 'christmas-tree';
const SCHEMA = 'christmas_tree';
const MAX_FILE_BYTES = 1024 * 1024;
const SRGB_PROFILE = '/System/Library/ColorSync/Profiles/sRGB Profile.icc';
// Visually lossless at the sizes they are shown (SSIM ~0.98+, see README).
const IMAGE = {
  full: { longEdge: 1600, quality: 90 },
  thumb: { longEdge: 400, quality: 85 },
  cwebpArgs: ['-m', '6', '-sharp_yuv', '-metadata', 'none'],
};
// EXIF orientation -> sips steps that bring the image upright.
const ORIENTATION_OPS = {
  2: [['-f', 'horizontal']],
  3: [['-r', '180']],
  4: [['-f', 'vertical']],
  5: [['-f', 'horizontal'], ['-r', '270']],
  6: [['-r', '90']],
  7: [['-f', 'horizontal'], ['-r', '90']],
  8: [['-r', '270']],
};
const IMPORTED_NAME = /^[0-9a-f]{32}-(full|thumb)\.webp$/;

// ----------------------------------------------------------------- config

const args = parseArgs(process.argv.slice(2));
loadEnvFile(path.join(ROOT, '.env.local'));
const SUPABASE_URL = requireEnv('NEXT_PUBLIC_SUPABASE_URL').replace(/\/$/, '');
const SECRET_KEY = requireEnv('SUPABASE_SECRET_KEY');
const PUBLISHABLE_KEY = requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
const OWNER_EMAIL = requireEnv('OWNER_EMAIL').toLowerCase();
const WORK = path.resolve(args.work ?? fail('--work <dir> is required (scratch space outside the repo)'));
const ONLY = args.only ? args.only.split(',') : ['minnie', 'rose', 'demo'];

const COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/';
// One scene each; notes follow the caption rules (humanizer pass done).
const DEMO_PHOTOS = [
  { file: '4/43/Minion_Xmas_Tree_1_%2823803541903%29.jpg', caption: 'Our first Christmas in the new flat, and you insisted the Minion go on top.', signedBy: 'J.' },
  { file: '2/26/%D0%A2%D0%BE%D1%80%D1%82%D0%B0_%D0%9C%D0%B8%D1%9A%D0%BE%D0%BD%2C_Minion_cake.jpg', caption: "You turned 30 and ate the Minion's goggles before anything else.", signedBy: 'Little Bear' },
  { file: '3/32/Our_minions_are_one_of_our_popular_combinations%21%21_Banana_Bongo_and_Bubblegum_ice-cream%21_%2819383502011%29.jpg', caption: 'On our first date you got two scoops and gave me the one with the eyes.', signedBy: 'M.' },
  { file: '1/11/VietJet_Airlines_VN-A650_A320_in_Cam_Ranh_Airport_with_Minions_Livery.jpg', caption: 'We missed our flight, so they put us on the yellow plane instead.', signedBy: 'K.' },
  { file: '3/3b/Keloy.JPG', caption: 'You made this the week we met, and one eye is still loose.', signedBy: 'R.' },
  { file: '0/04/Minion_stumps_in_Izmail%2C_2020.02.09.jpg', caption: 'It snowed for the first time that winter, and you named every one of them.', signedBy: 'Mom' },
  { file: '7/7f/Minion_-_Paynes_Find.jpg', caption: 'Six hours of desert road, and he was the only one who waved.', signedBy: null },
];

const TREES = {
  minnie: { name: 'Minnie', style: 'classic', load: () => loadFamilyTree() },
  rose: { name: 'Rose', style: 'rose', load: () => loadRoseTree() },
  demo: { name: 'Demo', style: 'classic', load: () => loadDemoTree() },
};

// ----------------------------------------------------------------- main

fs.mkdirSync(WORK, { recursive: true });
const owner = await ensureOwner();
console.log(`owner: ${owner.created ? 'created' : 'found'} (${owner.id})`);

let failed = false;
for (const slug of ONLY) {
  const spec = TREES[slug] ?? fail(`unknown tree ${slug}`);
  try {
    await importTree(slug, spec, owner.id);
  } catch (err) {
    failed = true;
    console.error(`[${slug}] FAILED: ${err.message}`);
  }
}
process.exit(failed ? 1 : 0);

// ----------------------------------------------------------------- sources

// Family tree: position = id (1 on top); a trailing "\n -- name" becomes signed_by.
function loadFamilyTree() {
  const rev = 'master';
  const list = JSON.parse(gitShow(`${rev}:public/assets/photos/photos.json`).toString('utf8'));
  const photos = list.map((p) => {
    const { caption, signedBy } = splitSignature(p.description);
    return {
      id: p.id,
      source: () => gitShow(`${rev}:public${p.url}`),
      ext: path.extname(p.url),
      caption,
      signedBy,
      position: Number(p.id),
      takenOn: p.date ?? null,
    };
  });
  // #8 (hand-written signature on its own line) and #10 (signature inline, no newline) are irregular: keep as written.
  for (const p of photos) {
    const irregular = p.id === '8' || p.id === '10';
    if (irregular === Boolean(p.signedBy)) {
      throw new Error(`signature split of family photo ${p.id} is not as expected`);
    }
  }
  return photos;
}

// Rose tree: the old build put the first JSON entry at the bottom, so it
// becomes the last position (count - index) under "position 1 = top".
function loadRoseTree() {
  const rev = 'a41e987';
  const list = JSON.parse(gitShow(`${rev}:public/assets/photos/photos.json`).toString('utf8'));
  return list.map((p, index) => ({
    id: p.id,
    source: () => gitShow(`${rev}:public${p.url}`),
    ext: path.extname(p.url),
    caption: p.description || null,
    signedBy: null,
    position: list.length - index,
    takenOn: p.date ?? null,
  }));
}

async function loadDemoTree() {
  const dir = path.join(WORK, 'demo-src');
  fs.mkdirSync(dir, { recursive: true });
  const credits = [];
  const photos = [];
  for (const [index, p] of DEMO_PHOTOS.entries()) {
    const ext = path.extname(p.file).toLowerCase();
    const file = path.join(dir, `${index + 1}${ext}`);
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, await downloadWithRetry(COMMONS + p.file));
    }
    credits.push({ position: index + 1, ...(await commonsCredit(p.file)) });
    photos.push({
      id: String(index + 1),
      source: () => fs.readFileSync(file),
      ext,
      caption: p.caption,
      signedBy: p.signedBy,
      position: index + 1,
      takenOn: null,
    });
  }
  fs.writeFileSync(path.join(WORK, 'demo-credits.json'), JSON.stringify(credits, null, 2));
  return photos;
}

// Wikimedia rate-limits bursts (HTTP 429); back off and retry.
async function downloadWithRetry(url) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'user-agent': 'christmas-tree-import/1.0' } });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (res.status !== 429 || attempt === 6) throw new Error(`download ${url}: HTTP ${res.status}`);
    const wait = Number(res.headers.get('retry-after')) || 5 * attempt;
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
}

async function commonsCredit(file) {
  const title = 'File:' + decodeURIComponent(file.split('/').pop());
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata&titles=' + encodeURIComponent(title);
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'christmas-tree-import/1.0' } });
    const page = Object.values((await res.json()).query.pages)[0];
    const meta = page.imageinfo?.[0]?.extmetadata ?? {};
    const strip = (s) => s?.value?.replace(/<[^>]+>/g, '').trim() ?? null;
    return {
      title,
      page: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')),
      artist: strip(meta.Artist),
      license: strip(meta.LicenseShortName),
    };
  } catch (err) {
    return { title, error: err.message };
  }
}

function splitSignature(description) {
  const m = /^([\s\S]*)\n -- ([^\n]+)$/.exec(description);
  return m ? { caption: m[1], signedBy: m[2] } : { caption: description, signedBy: null };
}

// ----------------------------------------------------------------- import

async function importTree(slug, spec, ownerId) {
  const sources = await spec.load();
  const [tree] = await rest('POST', `/rest/v1/trees?on_conflict=slug&select=id,slug,deleted_at`, {
    body: [{ slug, name: spec.name, style: spec.style, owner_id: ownerId }],
    prefer: 'resolution=merge-duplicates,return=representation',
  });
  console.log(`[${slug}] tree ${tree.id} (${sources.length} photos in source)`);
  if (tree.deleted_at) throw new Error('tree is collapsed; restore it before importing');

  // Encode.
  const encoded = sources.map((p) => {
    const img = encodePhoto(p.source(), p.ext);
    return {
      ...p,
      ...img,
      thumbPath: `${tree.id}/${img.thumbHash}-thumb.webp`,
      fullPath: `${tree.id}/${img.fullHash}-full.webp`,
    };
  });

  // Guard against overwriting photos added through the website.
  const existingRows = await rest('GET',
    `/rest/v1/photos?tree_id=eq.${tree.id}&select=thumb_path,full_path,caption,signed_by,position,taken_on&order=position`);
  const foreign = existingRows.filter((r) => !isImportedPath(tree.id, r.full_path) || !isImportedPath(tree.id, r.thumb_path));
  if (foreign.length && !args.force) {
    throw new Error(`${foreign.length} photo(s) were added outside this script; rerun with --force to replace them`);
  }

  // Upload only files that are not there yet (the name is the content hash).
  const existingNames = new Set((await listObjects(tree.id)).map((o) => o.name));
  let uploaded = 0;
  for (const p of encoded) {
    for (const [objectPath, bytes] of [[p.thumbPath, p.thumb], [p.fullPath, p.full]]) {
      if (existingNames.has(path.basename(objectPath))) continue;
      await uploadObject(objectPath, bytes);
      uploaded++;
    }
  }

  // Rewrite rows only when they differ.
  const wanted = encoded
    .map((p) => ({
      tree_id: tree.id,
      thumb_path: p.thumbPath,
      full_path: p.fullPath,
      caption: p.caption,
      signed_by: p.signedBy,
      position: p.position,
      taken_on: p.takenOn,
    }))
    .sort((a, b) => a.position - b.position);
  const comparable = (rows) => JSON.stringify(rows.map(({ tree_id, ...r }) => r));
  const rowsChanged = comparable(existingRows) !== comparable(wanted);
  if (rowsChanged) {
    await rest('DELETE', `/rest/v1/photos?tree_id=eq.${tree.id}`, { prefer: 'return=minimal' });
    await rest('POST', '/rest/v1/photos', { body: wanted, prefer: 'return=minimal' });
  }

  // Remove files no row points at any more.
  const keep = new Set(wanted.flatMap((r) => [r.thumb_path, r.full_path]));
  const stale = [...existingNames]
    .map((name) => `${tree.id}/${name}`)
    .filter((p) => !keep.has(p) && (args.force || IMPORTED_NAME.test(path.basename(p))));
  if (stale.length) await removeObjects(stale);

  console.log(`[${slug}] uploaded ${uploaded} file(s), skipped ${encoded.length * 2 - uploaded}; rows ${rowsChanged ? 'rewritten' : 'unchanged'}; removed ${stale.length} stale file(s)`);

  writeReport(slug, encoded);
  await verifyTree(slug, wanted);
}

function isImportedPath(treeId, p) {
  return p.startsWith(`${treeId}/`) && IMPORTED_NAME.test(p.slice(treeId.length + 1));
}

function writeReport(slug, encoded) {
  const rows = encoded
    .sort((a, b) => a.position - b.position)
    .map((p) => ({
      position: p.position,
      source_id: p.id,
      source_bytes: p.sourceBytes,
      size: `${p.width}x${p.height}`,
      full_bytes: p.full.length,
      full_quality: p.fullQuality,
      thumb_bytes: p.thumb.length,
      thumb_quality: p.thumbQuality,
    }));
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  const summary = {
    slug,
    photos: rows.length,
    source_bytes: sum('source_bytes'),
    full_bytes: sum('full_bytes'),
    thumb_bytes: sum('thumb_bytes'),
    max_full_bytes: Math.max(...rows.map((r) => r.full_bytes)),
    params: { full: IMAGE.full, thumb: IMAGE.thumb, cwebp: IMAGE.cwebpArgs.join(' ') },
  };
  fs.writeFileSync(path.join(WORK, `import-report-${slug}.json`), JSON.stringify({ summary, rows }, null, 2));
  console.log(`[${slug}] bytes: source ${kb(summary.source_bytes)}, full ${kb(summary.full_bytes)} (max ${kb(summary.max_full_bytes)}), thumb ${kb(summary.thumb_bytes)}`);
  console.table(rows);
}

// Visitor's view: anon key, get_tree, then HEAD every public URL.
async function verifyTree(slug, wanted) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_tree`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE_KEY, 'content-type': 'application/json', 'content-profile': SCHEMA },
    body: JSON.stringify({ slug }),
  });
  const data = await res.json();
  const problems = [];
  if (!res.ok || !data?.photos) throw new Error(`get_tree(${slug}) as anon: HTTP ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  if (data.photos.length !== wanted.length) problems.push(`count ${data.photos.length} != ${wanted.length}`);
  data.photos.forEach((p, i) => {
    const w = wanted[i];
    if (!w || p.full_path !== w.full_path || p.thumb_path !== w.thumb_path || p.position !== w.position
        || p.caption !== w.caption || p.signed_by !== w.signed_by) {
      problems.push(`photo #${i + 1} differs`);
    }
  });
  let ok200 = 0;
  for (const p of data.photos) {
    for (const objectPath of [p.thumb_path, p.full_path]) {
      const head = await fetch(publicUrl(objectPath), { method: 'HEAD' });
      if (head.status === 200 && head.headers.get('content-type') === 'image/webp') ok200++;
      else problems.push(`HEAD ${objectPath}: ${head.status} ${head.headers.get('content-type')}`);
    }
  }
  if (problems.length) throw new Error(`verification failed: ${problems.join('; ')}`);
  console.log(`[${slug}] verified as anon: style ${data.style}, ${data.photos.length} photos in order, ${ok200}/${data.photos.length * 2} public URLs 200 image/webp`);
}

// ----------------------------------------------------------------- images

function encodePhoto(buffer, ext) {
  const sourceHash = sha256(buffer);
  const paramsHash = sha256(Buffer.from(JSON.stringify(IMAGE))).slice(0, 8);
  const base = path.join(WORK, 'cache', `${sourceHash.slice(0, 32)}-${paramsHash}`);
  fs.mkdirSync(path.dirname(base), { recursive: true });
  const metaFile = `${base}.json`;

  if (!fs.existsSync(metaFile)) {
    const src = `${base}-src${ext.toLowerCase()}`;
    fs.writeFileSync(src, buffer);
    const { orientation } = sipsInfo(src);

    // Decode to PNG in sRGB; orientation is baked into the pixels because
    // the WebP output carries no EXIF.
    const oriented = `${base}-srgb.png`;
    run('sips', ['-m', SRGB_PROFILE, '-s', 'format', 'png', src, '--out', oriented]);
    for (const op of ORIENTATION_OPS[orientation] ?? []) run('sips', [...op, oriented]);
    if (orientation && orientation !== 1) console.warn(`  note: applied EXIF orientation ${orientation}; check it visually`);
    const { width, height } = sipsInfo(oriented);

    const out = { width, height, sourceBytes: buffer.length };
    for (const kind of ['full', 'thumb']) {
      const { longEdge, quality } = IMAGE[kind];
      const png = `${base}-${kind}.png`;
      if (Math.max(width, height) > longEdge) run('sips', ['-Z', String(longEdge), oriented, '--out', png]);
      else fs.copyFileSync(oriented, png);
      let q = quality;
      for (;;) {
        run('cwebp', ['-q', String(q), ...IMAGE.cwebpArgs, png, '-o', `${base}-${kind}.webp`]);
        if (fs.statSync(`${base}-${kind}.webp`).size <= MAX_FILE_BYTES || q <= 50) break;
        q -= 5;
      }
      out[`${kind}Quality`] = q;
      fs.rmSync(png);
    }
    if (fs.statSync(`${base}-full.webp`).size > MAX_FILE_BYTES) throw new Error('full image stays above 1 MB');
    fs.rmSync(src);
    fs.rmSync(oriented);
    fs.writeFileSync(metaFile, JSON.stringify(out));
  }

  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  const full = fs.readFileSync(`${base}-full.webp`);
  const thumb = fs.readFileSync(`${base}-thumb.webp`);
  return { ...meta, full, thumb, fullHash: sha256(full).slice(0, 32), thumbHash: sha256(thumb).slice(0, 32) };
}


function sipsInfo(file) {
  const out = run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'orientation', file]);
  const num = (key) => Number(new RegExp(`${key}: (\\d+)`).exec(out)?.[1] ?? NaN);
  return { width: num('pixelWidth'), height: num('pixelHeight'), orientation: num('orientation') || 1 };
}

// ----------------------------------------------------------------- Supabase

async function ensureOwner() {
  for (let page = 1; ; page++) {
    const { users } = await api('GET', `/auth/v1/admin/users?page=${page}&per_page=200`);
    const found = users.find((u) => u.email?.toLowerCase() === OWNER_EMAIL);
    if (found) return { id: found.id, created: false };
    if (users.length < 200) break;
  }
  const user = await api('POST', '/auth/v1/admin/users', { body: { email: OWNER_EMAIL, email_confirm: true } });
  return { id: user.id, created: true };
}

function rest(method, url, { body, prefer } = {}) {
  const headers = method === 'GET' ? { 'accept-profile': SCHEMA } : { 'content-profile': SCHEMA };
  if (prefer) headers.prefer = prefer;
  return api(method, url, { body, headers });
}

async function listObjects(treeId) {
  const all = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await api('POST', `/storage/v1/object/list/${BUCKET}`, { body: { prefix: treeId, limit: 1000, offset } });
    all.push(...page.filter((o) => o.id));
    if (page.length < 1000) return all;
  }
}

function uploadObject(objectPath, bytes) {
  return api('POST', `/storage/v1/object/${BUCKET}/${objectPath}`, {
    raw: bytes,
    headers: { 'content-type': 'image/webp', 'cache-control': 'max-age=31536000', 'x-upsert': 'false' },
  });
}

function removeObjects(paths) {
  return api('DELETE', `/storage/v1/object/${BUCKET}`, { body: { prefixes: paths } });
}

function publicUrl(objectPath) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${objectPath}`;
}

async function api(method, url, { body, raw, headers = {} } = {}) {
  const res = await fetch(SUPABASE_URL + url, {
    method,
    headers: {
      apikey: SECRET_KEY,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url.split('?')[0]}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// ----------------------------------------------------------------- helpers

function gitShow(spec) {
  return execFileSync('git', ['-C', ROOT, 'show', spec], { maxBuffer: 256 * 1024 * 1024 });
}

function run(cmd, argv) {
  return execFileSync(cmd, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function kb(n) {
  return `${(n / 1024).toFixed(0)} KB`;
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') out.force = true;
    else if (a === '--work' || a === '--only') out[a.slice(2)] = argv[++i];
    else fail(`unknown argument ${a}`);
  }
  return out;
}

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

function requireEnv(name) {
  return process.env[name] || fail(`${name} is not set (.env.local)`);
}

function fail(message) {
  console.error(message);
  process.exit(2);
}
