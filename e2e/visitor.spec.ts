import { expect, test } from '@playwright/test';
import { inHangingOrder } from '../src/tree/order';
import { openAnyPhoto, openTree, photoStatus, pixelAt, waitForZoomedFrame } from './support/scene';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { NEW_BASE_URL, treeUrl } from './support/urls';

/** What a visitor gets at /t/<slug> beyond the tree itself. */

test('an open photo swaps its thumbnail for the large image without the tree blinking', async ({ page }) => {
  const tree = await fetchRemoteTree('minnie');
  // Hold large images back long enough to see the thumbnail first.
  await serveStorageLocally(page, tree, { fullDelayMs: 6_000 });
  const loadedFull = new Set<string>();
  page.on('requestfinished', async (req) => {
    if ((await req.response())?.ok()) loadedFull.add(req.url());
  });
  await openTree(page, treeUrl('minnie'), tree);

  await openAnyPhoto(page);
  const n = Number((await photoStatus(page).textContent())!.match(/^Photo (\d+) of/)![1]);
  const photo = inHangingOrder(tree.photos)[n - 1];
  await waitForZoomedFrame(page);

  const { width, height } = page.viewportSize()!;
  const centre = () => pixelAt(page, width / 2, height / 2);
  // While the large image loads, the photo keeps showing its (bluish) thumbnail.
  expect(loadedFull.has(photo.fullUrl), 'large image arrived too early to observe').toBe(false);
  const before = await centre();
  expect(before.b - before.r, `thumbnail on screen: ${JSON.stringify(before)}`).toBeGreaterThan(30);

  await expect.poll(() => loadedFull.has(photo.fullUrl), { message: 'large image requested', timeout: 30_000 }).toBe(true);
  // Then the (reddish) large image replaces it in place.
  await expect
    .poll(async () => {
      const c = await centre();
      return c.r - c.b;
    }, { message: 'large image on screen', timeout: 15_000 })
    .toBeGreaterThan(30);
  await expect(photoStatus(page)).toHaveText(`Photo ${n} of ${tree.photos.length}`);
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden();
});

test('the tree page links back to the landing page to make your own tree', async ({ page }) => {
  const tree = await fetchRemoteTree('rose');
  await serveStorageLocally(page, tree);
  await openTree(page, treeUrl('rose'), tree);
  const link = page.getByRole('link', { name: 'Make your own tree' });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(`${NEW_BASE_URL}/`);
  await expect(page.getByRole('heading', { name: 'Make a Christmas tree for someone you love.' })).toBeVisible();
});

for (const slug of ['nosuchtree00', 'Not-A-Slug']) {
  test(`an unknown tree (${slug}) says it cannot be found`, async ({ page }) => {
    const res = await page.goto(treeUrl(slug));
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: "We couldn't find this tree" })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Make your own tree' })).toHaveAttribute('href', '/');
    await expect(page.locator('canvas')).toHaveCount(0);
  });
}

test('a collapsed tree says it has been put away', async ({ page }) => {
  await page.goto(treeUrl('e2ecollapsed'));
  await expect(page.getByRole('heading', { name: 'This tree has been put away' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Make your own tree' })).toHaveAttribute('href', '/');
  await expect(page.locator('canvas')).toHaveCount(0);
});
