import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { createTestOwner, createTrees, deleteTestOwner, setTreeStyle, type TestOwner } from './support/auth';
import { insertPhotoRows, removeOwnerFiles } from './support/photos';
import { composeBackText } from '../src/tree/backText';
import { inHangingOrder } from '../src/tree/order';
import type { Tree } from '../src/tree/types';
import { flipOpenPhoto, lowestTreeRow, openAnyPhoto, openTree, photoStatus, pixelAt, tapAt, waitForZoomedFrame } from './support/scene';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { NEW_BASE_URL, treeUrl } from './support/urls';

/**
 * What a visitor sees and does on a tree of each style preset (classic, rose),
 * and on the demo tree. The preset trees belong to a throwaway owner and go
 * with them after each test (never anyone's real tree); their pictures are
 * answered locally. The style preset decides frame colour, heading size and
 * fonts.
 */

let owner: TestOwner | undefined;

test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

/** A tree "Mom" with four photos (two signed) in the given style, owned by a throwaway owner. */
async function makeTree(style: 'classic' | 'rose') {
  owner = await createTestOwner();
  const [{ slug, id }] = await createTrees(owner, ['Mom']);
  await insertPhotoRows(id, 4, 'Row', 'Dad');
  if (style !== 'classic') await setTreeStyle(slug, style);
  return slug;
}

/** Heading font size in px: classic is text-4xl/sm:text-5xl/md:text-6xl, rose text-xl/sm:text-2xl/md:text-3xl. */
const TITLE_PX: Record<string, { classic: number; rose: number }> = {
  'desktop-chromium': { classic: 60, rose: 30 },
  'iphone-webkit': { classic: 36, rose: 20 },
};

async function openStyledTree(page: Page, style: 'classic' | 'rose', options?: { fullDelayMs: number }) {
  const slug = await makeTree(style);
  const fontRequests: string[] = [];
  page.on('request', (r) => {
    if (/LXGWWenKai/i.test(r.url())) fontRequests.push(r.url());
  });
  const tree = await fetchRemoteTree(slug);
  await serveStorageLocally(page, tree, options);
  await openTree(page, treeUrl(slug), tree);
  const heading = page.getByRole('heading', { name: 'Merry Christmas' });
  const title = await heading.evaluate((h) => ({ fontSize: parseFloat(getComputedStyle(h).fontSize), fontFamily: getComputedStyle(h).fontFamily }));
  return { tree, title, fontRequests };
}

/** Open a photo, turn it over to its note (and signature), back again, then close it with a tap beside it. */
async function zoomFlipAndClose(page: Page, tree: Tree) {
  const front = new RegExp(`^Photo \\d+ of ${tree.photos.length}$`);
  await openAnyPhoto(page);
  await expect(photoStatus(page)).toHaveText(front);
  const frame = await waitForZoomedFrame(page);

  await flipOpenPhoto(page);
  const backTexts = tree.photos.map((p) => composeBackText(p.message, p.signature));
  await expect.poll(async () => backTexts.includes((await photoStatus(page).textContent()) ?? '')).toBe(true);
  const shown = (await photoStatus(page).textContent())!;
  const photo = tree.photos.find((p) => composeBackText(p.message, p.signature) === shown)!;
  if (photo.signature) expect(shown.endsWith(`\n -- ${photo.signature}`)).toBe(true);

  await flipOpenPhoto(page);
  await expect(photoStatus(page)).toHaveText(front);
  const { height } = page.viewportSize()!;
  await tapAt(page, 12, height / 2);
  await expect(photoStatus(page)).toHaveText('');
  return frame;
}

test('classic preset (pink frame, large heading, LXGW WenKai); a photo zooms, flips to its note and closes', { tag: '@iphone' }, async ({ page }, info) => {
  const { tree, title, fontRequests } = await openStyledTree(page, 'classic');
  expect(title.fontSize).toBe(TITLE_PX[info.project.name].classic);
  expect(title.fontFamily).toContain('LXGW WenKai');
  expect(fontRequests.length, 'WenKai font files requested').toBeGreaterThan(0);

  const frame = await zoomFlipAndClose(page, tree);
  // #ffdddd: red channel clearly above blue.
  expect(frame.r - frame.b, JSON.stringify(frame)).toBeGreaterThan(8);
});

test('rose preset (white frame, small heading, no LXGW WenKai); a photo zooms, flips to its note and closes', { tag: '@iphone' }, async ({ page }, info) => {
  const { tree, title, fontRequests } = await openStyledTree(page, 'rose');
  expect(title.fontSize).toBe(TITLE_PX[info.project.name].rose);
  expect(title.fontFamily).not.toContain('WenKai');

  const frame = await zoomFlipAndClose(page, tree);
  // #ffffff: neutral and bright.
  expect(Math.max(frame.r, frame.g, frame.b) - Math.min(frame.r, frame.g, frame.b), JSON.stringify(frame)).toBeLessThanOrEqual(4);
  expect(Math.min(frame.r, frame.g, frame.b), JSON.stringify(frame)).toBeGreaterThan(240);
  expect(fontRequests, 'no WenKai font file may load').toEqual([]);
});

test('an open photo swaps its thumbnail for the large image without the tree blinking', async ({ page }) => {
  // Large images are held back long enough to see the thumbnail first.
  const { tree } = await openStyledTree(page, 'classic', { fullDelayMs: 4_000 });
  const loaded = new Set<string>();
  page.on('requestfinished', async (req) => {
    if ((await req.response())?.ok()) loaded.add(req.url());
  });

  const n = await openAnyPhoto(page);
  const photo = inHangingOrder(tree.photos)[n - 1];
  await waitForZoomedFrame(page);
  const { width, height } = page.viewportSize()!;
  const centre = () => pixelAt(page, width / 2, height / 2);
  // While the large image loads, the photo keeps showing its (bluish) thumbnail.
  expect(loaded.has(photo.fullUrl), 'large image arrived too early to observe').toBe(false);
  const before = await centre();
  expect(before.b - before.r, `thumbnail on screen: ${JSON.stringify(before)}`).toBeGreaterThan(30);

  // Then the (reddish) large image replaces it in place, and the loading screen never comes back.
  await expect.poll(() => loaded.has(photo.fullUrl), { message: 'large image loaded' }).toBe(true);
  await expect.poll(async () => ((c) => c.r - c.b)(await centre()), { message: 'large image on screen' }).toBeGreaterThan(30);
  await expect(photoStatus(page)).toHaveText(`Photo ${n} of ${tree.photos.length}`);
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden();
});

test('the first click starts the music, which pauses and plays; Memories scatters and gathers; no way to a new tree on a private tree', async ({ page }) => {
  await openStyledTree(page, 'rose');
  // Visitors never learn who the tree is for: the title is the heading.
  await expect(page).toHaveTitle('Merry Christmas');

  const memories = page.getByRole('button', { name: 'Memories' });
  await expect(memories).toHaveAttribute('aria-pressed', 'false');
  await memories.click();
  await expect(memories).toHaveAttribute('aria-pressed', 'true');
  await memories.click();
  await expect(memories).toHaveAttribute('aria-pressed', 'false');

  // That first click on the page starts the music a moment later.
  const isPaused = () => page.locator('video').evaluate((v: HTMLVideoElement) => v.paused);
  const play = page.getByRole('button', { name: 'Play music' });
  const pause = page.getByRole('button', { name: 'Pause music' });
  await expect(pause).toBeVisible();
  expect(await isPaused()).toBe(false);
  await pause.click();
  await expect(play).toBeVisible();
  expect(await isPaused()).toBe(true);
  await play.click();
  await expect(pause).toBeVisible();
  expect(await isPaused()).toBe(false);

  // Someone's own tree is theirs alone: only the demo tree invites making one.
  await expect(page.getByRole('link', { name: 'Make your own tree' })).toHaveCount(0);
});

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('the demo tree leads to making your own tree, below the tree and clear of the music', { tag: '@iphone' }, async ({ page }) => {
  const tree = await fetchRemoteTree('demo');
  await serveStorageLocally(page, tree);
  await openTree(page, treeUrl('demo'), tree);

  const make = page.getByRole('link', { name: 'Make your own tree' });
  // The music button and its note beside it.
  const music = page.getByRole('button', { name: /music/ }).locator('..');
  const [makeBox, musicBox] = await Promise.all([make, music].map(async (l) => (await l.boundingBox())!));
  expect(overlaps(makeBox, musicBox), 'Make your own tree over the music').toBe(false);
  expect(makeBox.y + makeBox.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(page.getByRole('button', { name: 'Photo credits' })).toHaveCount(0);
  // Below the foot of the tree, not over it.
  const foot = await lowestTreeRow(page, [make, music]);
  expect(foot, 'tree found on screen').toBeGreaterThan(0);
  expect(makeBox.y, `Make your own tree (top ${makeBox.y}) below the tree (foot ${foot})`).toBeGreaterThan(foot);

  await make.click();
  await expect(page).toHaveURL(`${NEW_BASE_URL}/`);
  await expect(page.getByRole('heading', { name: 'Make a Christmas tree for someone you love.' })).toBeVisible();
});

test('an unknown tree, by a well-formed or a malformed link, says it cannot be found', async ({ page }) => {
  for (const slug of ['nosuchtree00', 'Not-A-Slug']) {
    const res = await page.goto(treeUrl(slug));
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: "We couldn't find this tree" })).toBeVisible();
    await expect(page).toHaveTitle('Tree not found · MinionAI Christmas Tree');
    await expect(page.getByRole('link', { name: 'Make your own tree' })).toHaveAttribute('href', '/');
    await expect(page.locator('canvas')).toHaveCount(0);
  }
});
