import type { Page } from '@playwright/test';
import { createTestOwner, createTrees, deleteTestOwner, signIn, type TestOwner } from './support/auth';
import { openOwnTree } from './support/drawer';
import { capturedEvents, giveVisitorId } from './support/events';
import { insertPhotoRows, removeOwnerFiles, serveAnyStorageLocally } from './support/photos';
import { loadingScreen } from './support/scene';
import { expect, test } from './support/test';
import { treeUrl } from './support/urls';

/**
 * Ticket 05's browser Events: a Visitor's view of a Tree (once its scene has
 * started, after the PIN when there is one) and each PIN result, sent with
 * the slug for the database to resolve and drop. Captured by the fixture
 * server, never written. Never the PIN, never how many tries.
 */

const PIN = '2412';
/** A batch goes out 5 s after its first Event (src/events/sender.ts), plus room for a slow machine. */
const SENT_WITHIN = { timeout: 20_000 };

let owner: TestOwner | undefined;
test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

/** A tree "Mom" with photos and (unless null) a PIN, set by its owner. */
async function tree(pin: string | null) {
  owner = await createTestOwner();
  const [{ slug, id: treeId }] = await createTrees(owner, ['Mom']);
  await insertPhotoRows(treeId, 2);
  if (pin) {
    const { error } = await owner.client.schema('christmas_tree').rpc('set_tree_pin', { tree_id: treeId, pin });
    if (error) throw new Error(`set_tree_pin: ${error.message}`);
  }
  return { owner, slug };
}

const treeEvents = async (vid: string) =>
  (await capturedEvents(vid))
    .filter((e) => e.name === 'tree_view' || e.name === 'pin_result')
    .map(({ name, props, slug, tree_id }) => ({ name, props, slug, tree_id }));

const pinBoxes = (page: Page) => page.getByRole('textbox', { name: /^PIN digit/ });
const pinNotice = (page: Page) => page.getByRole('main').getByRole('alert');
async function typePin(page: Page, pin: string) {
  await pinBoxes(page).first().click();
  await page.keyboard.type(pin);
}

/** Nothing sent holds the PIN; a Tree Event carries only its name, the result and the slug (no tries). */
async function expectNoPin(vid: string) {
  for (const e of await capturedEvents(vid)) {
    // As a value of its own, not inside a random uuid or slug.
    expect(JSON.stringify({ ...e, context: undefined })).not.toMatch(new RegExp(`(^|[^0-9a-z-])${PIN}([^0-9a-z-]|$)`));
    if (e.name !== 'tree_view' && e.name !== 'pin_result') continue;
    expect(Object.keys(e).sort()).toEqual(e.name === 'pin_result' ? ['context', 'name', 'props', 'slug'] : ['context', 'name', 'slug']);
    if (e.props) expect(Object.keys(e.props)).toEqual(['result']);
  }
}

test('a Visitor\'s view is sent once the scene starts, only after the right PIN, with every PIN result', async ({ page }) => {
  const { slug } = await tree(PIN);
  const vid = await giveVisitorId(page.context());
  await serveAnyStorageLocally(page);

  await page.goto(treeUrl(slug));
  await typePin(page, '1111');
  await expect(pinNotice(page)).toHaveText('Wrong PIN');
  // Shown and wrong go out; no view while only the PIN page is up.
  await expect.poll(() => treeEvents(vid), SENT_WITHIN).toEqual([
    { name: 'pin_result', props: { result: 'shown' }, slug, tree_id: undefined },
    { name: 'pin_result', props: { result: 'wrong' }, slug, tree_id: undefined },
  ]);

  await typePin(page, PIN);
  await expect(loadingScreen(page)).toBeHidden();
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect.poll(async () => (await treeEvents(vid)).length, SENT_WITHIN).toBe(4);
  expect(await treeEvents(vid)).toEqual([
    { name: 'pin_result', props: { result: 'shown' }, slug, tree_id: undefined },
    { name: 'pin_result', props: { result: 'wrong' }, slug, tree_id: undefined },
    { name: 'pin_result', props: { result: 'ok' }, slug, tree_id: undefined },
    { name: 'tree_view', props: undefined, slug, tree_id: undefined },
  ]);
  await expectNoPin(vid);

  // The saved PIN opens it straight away next time: a view, no PIN page.
  await page.reload();
  await expect(loadingScreen(page)).toBeHidden();
  await expect.poll(async () => (await treeEvents(vid)).length, SENT_WITHIN).toBe(5);
  expect((await treeEvents(vid))[4]).toEqual({ name: 'tree_view', props: undefined, slug, tree_id: undefined });
});

test('too many wrong PINs send "locked", and no view', async ({ page }) => {
  const { slug } = await tree(PIN);
  const vid = await giveVisitorId(page.context());
  await page.goto(treeUrl(slug));
  for (const wrong of ['1111', '2222', '3333', '4444']) {
    await typePin(page, wrong);
    await expect(pinNotice(page)).toHaveText('Wrong PIN');
  }
  await typePin(page, '5555');
  await expect(pinNotice(page)).toHaveText('Too many tries. Try again in 1 minute');

  await expect.poll(async () => (await treeEvents(vid)).length, SENT_WITHIN).toBe(6);
  expect((await treeEvents(vid)).map((e) => e.props?.result)).toEqual(['shown', 'wrong', 'wrong', 'wrong', 'wrong', 'locked']);
  await expectNoPin(vid);
});

test('a tree without a PIN sends its view and no PIN result', async ({ page }) => {
  const { slug } = await tree(null);
  const vid = await giveVisitorId(page.context());
  await serveAnyStorageLocally(page);
  await page.goto(treeUrl(slug));
  await expect(loadingScreen(page)).toBeHidden();
  await expect.poll(() => treeEvents(vid), SENT_WITHIN).toEqual([{ name: 'tree_view', props: undefined, slug, tree_id: undefined }]);
});

test('the Owner opening their own Tree sends no view and no PIN result', async ({ page }) => {
  const { owner: me, slug } = await tree(PIN);
  const vid = await giveVisitorId(page.context());
  await signIn(page.context(), me);
  await serveAnyStorageLocally(page);
  await openOwnTree(page, slug);
  // The owner page's scene result has gone out: so would a view have.
  await expect
    .poll(async () => (await capturedEvents(vid)).some((e) => e.name === 'scene_load' && e.props?.page === 'owner'), SENT_WITHIN)
    .toBe(true);
  await page.waitForTimeout(6_000);
  expect(await treeEvents(vid)).toEqual([]);
});
