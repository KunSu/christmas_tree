import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/test';
import { pinCookieName } from '../src/tree/pin';
import { createTestOwner, createTrees, deleteTestOwner, signIn, type TestOwner } from './support/auth';
import { drawer, openOwnTree } from './support/drawer';
import { insertPhotoRows, removeOwnerFiles, serveAnyStorageLocally, visitorPage } from './support/photos';
import { loadingScreen } from './support/scene';
import { TREE_A_HOST } from './support/hosts';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { NEW_BASE_URL, treeUrl } from './support/urls';

/**
 * A tree's PIN, for visitors and for the owner. Trees belong to throwaway
 * owners (admin-API sessions) and go with them after each test; photos are
 * rows over placeholder files and Storage URLs are answered locally.
 */

const PIN = '2412';

let owner: TestOwner | undefined;

test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

/** A tree "Mom" with three photos and (unless null) a PIN, set by its owner through set_tree_pin. */
async function treeWithPin(pin: string | null = PIN) {
  owner = await createTestOwner();
  const [{ slug, id: treeId }] = await createTrees(owner, ['Mom']);
  await insertPhotoRows(treeId, 3);
  if (pin) {
    const { error } = await owner.client.schema('christmas_tree').rpc('set_tree_pin', { tree_id: treeId, pin });
    if (error) throw new Error(`set_tree_pin: ${error.message}`);
  }
  return { owner, slug, treeId };
}

/** What the 3D scene would fetch: the environment map, the video, the tree fonts, photos. */
function watchSceneRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    const url = r.url();
    if (/\.(hdr|mp4|ttf)(\?|$)|\/storage\/v1\/object\//.test(url) || (r.resourceType() === 'image' && !url.endsWith('/favicon.ico'))) {
      seen.push(url);
    }
  });
  return seen;
}

const pinBoxes = (page: Page) => page.getByRole('textbox', { name: /^PIN digit/ });
// Inside the page: Next's route announcer is an alert too.
const pinNotice = (page: Page) => page.getByRole('main').getByRole('alert');

async function typePin(page: Page, pin: string) {
  await pinBoxes(page).first().click();
  await page.keyboard.type(pin);
}

/** The PIN page and nothing of the tree. */
async function expectPinPageOnly(page: Page, sceneRequests: string[]) {
  await expect(page.getByText('Enter the 4-digit PIN to open this tree.')).toBeVisible();
  await expect(pinBoxes(page)).toHaveCount(4);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(loadingScreen(page)).toHaveCount(0);
  expect(sceneRequests, 'the PIN page must not load the scene').toEqual([]);
}

async function expectTree(page: Page) {
  await expect(loadingScreen(page)).toBeHidden();
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(pinBoxes(page)).toHaveCount(0);
}

test('a tree with a PIN shows four number boxes and nothing of the tree', { tag: '@iphone' }, async ({ page }) => {
  const sceneRequests = watchSceneRequests(page);
  await page.goto(treeUrl('e2epin'));
  await expect(page).toHaveTitle('Merry Christmas');
  await expectPinPageOnly(page, sceneRequests);
  // A phone brings up the number pad.
  for (const box of await pinBoxes(page).all()) await expect(box).toHaveAttribute('inputmode', 'numeric');
});

test('a wrong PIN says so and shows nothing; the right one opens the tree and is remembered', async ({ page }) => {
  const { slug } = await treeWithPin();
  await serveStorageLocally(page, await fetchRemoteTree(slug, PIN));
  const sceneRequests = watchSceneRequests(page);

  await page.goto(treeUrl(slug));
  await typePin(page, '1111');
  await expect(pinNotice(page)).toHaveText('Wrong PIN');
  await expectPinPageOnly(page, sceneRequests);

  await typePin(page, PIN);
  await expectTree(page);
  await expect.poll(() => sceneRequests.some((u) => u.includes('/storage/v1/object/')), { message: 'photos load once the PIN is right' }).toBe(true);

  // Kept for 30 days, out of the page's reach.
  const cookie = (await page.context().cookies()).find((c) => c.name === pinCookieName(slug));
  expect(cookie, 'PIN cookie').toBeDefined();
  expect(cookie).toMatchObject({ value: PIN, httpOnly: true, sameSite: 'Lax', path: '/' });
  expect(Math.abs(cookie!.expires * 1000 - (Date.now() + 30 * 86_400_000))).toBeLessThan(86_400_000);
  expect(await page.evaluate(() => document.cookie)).not.toContain('tree_pin_');

  await page.reload();
  await expectTree(page);
});

/** Opacity as painted: its own times every ancestor's (a faded-out wrapper hides a visible button). */
const paintedOpacity = (locator: Locator) =>
  locator.evaluate((el) => {
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  });

/** Whole box on screen. */
async function expectOnScreen(page: Page, locator: Locator) {
  const box = (await locator.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.y, 'top on screen').toBeGreaterThanOrEqual(0);
  expect(box.x, 'left on screen').toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, 'bottom on screen').toBeLessThanOrEqual(height);
  expect(box.x + box.width, 'right on screen').toBeLessThanOrEqual(width);
}

test('after the right PIN the tree looks as if opened directly: heading, Memories, music, unscrolled, no way to a new tree', { tag: '@iphone' }, async ({ page }) => {
  const { slug } = await treeWithPin();
  await serveStorageLocally(page, await fetchRemoteTree(slug, PIN));
  // Like Safari on an iPhone, which loads no media data before a tap.
  await page.route('**/*.mp4', () => {});

  await page.goto(treeUrl(slug));
  await typePin(page, PIN);
  await expectTree(page);

  const heading = page.getByRole('heading', { name: 'Merry Christmas' });
  const memories = page.getByRole('button', { name: 'Memories' });
  const music = page.getByRole('button', { name: 'Play music' });
  for (const part of [heading, memories, music]) {
    await expect(part).toBeVisible();
    await expect.poll(() => paintedOpacity(part), { message: `${part} fully shown` }).toBe(1);
    await expectOnScreen(page, part);
  }
  // One screen that cannot be left scrolled (an iPhone's keyboard scrolls the PIN page).
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  await expect(page.getByRole('link', { name: 'Make your own tree' })).toHaveCount(0);
});

test('five wrong PINs in a row lock the tree for a minute', async ({ page }) => {
  const { slug } = await treeWithPin();
  await page.goto(treeUrl(slug));
  for (const wrong of ['1111', '2222', '3333', '4444']) {
    await typePin(page, wrong);
    await expect(pinNotice(page)).toHaveText('Wrong PIN');
  }
  await typePin(page, '5555');
  await expect(pinNotice(page)).toHaveText('Too many tries. Try again in 1 minute');
  for (const box of await pinBoxes(page).all()) await expect(box).toBeDisabled();

  // The lock is the database's, not the page's.
  await page.reload();
  await expect(pinNotice(page)).toHaveText('Too many tries. Try again in 1 minute');
  await expect(pinBoxes(page).first()).toBeDisabled();
  await expect(page.locator('canvas')).toHaveCount(0);
});

const pinSection = (page: Page) => drawer(page).getByRole('region', { name: 'PIN' });

test('the owner needs no PIN, and sets, shares and removes it in the drawer', async ({ page, browser, context }) => {
  const { owner, slug } = await treeWithPin(null);
  await signIn(context, owner);
  await serveAnyStorageLocally(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  await openOwnTree(page, slug);
  await expect(pinSection(page)).toContainText('Off');
  await pinSection(page).getByRole('button', { name: 'Set a PIN' }).click();
  const newPin = pinSection(page).getByLabel('New 4-digit PIN');
  const again = pinSection(page).getByLabel('Type the PIN again');
  await expect(newPin).toHaveAttribute('inputmode', 'numeric');
  // Digits only, four at most.
  await newPin.fill('ab24125');
  await expect(newPin).toHaveValue('2412');
  await again.fill('2413');
  await pinSection(page).getByRole('button', { name: 'Save PIN' }).click();
  await expect(pinSection(page).getByRole('alert')).toHaveText('The two PINs don’t match.');
  await again.fill(PIN);
  await pinSection(page).getByRole('button', { name: 'Save PIN' }).click();
  await expect(page.getByText('PIN saved', { exact: true })).toBeVisible();
  await expect(pinSection(page)).toContainText('On');

  await drawer(page).getByRole('button', { name: 'Copy the link to this tree' }).click();
  await expect(drawer(page).getByText('Share the PIN separately')).toBeVisible();

  // Still the owner's own tree, no PIN asked, after a reload.
  await page.reload();
  await expectTree(page);

  // The list shows the lock.
  await page.goto('/trees');
  const row = page.getByRole('listitem', { name: 'For Mom' });
  await expect(row.getByRole('img', { name: 'Has a PIN' })).toBeVisible();
  await row.getByRole('button', { name: 'Copy the link for Mom' }).click();
  await expect(row.getByText('Share the PIN separately')).toBeVisible();

  // Anyone else gets the PIN page.
  const visitor = await visitorPage(browser);
  await visitor.goto(treeUrl(slug));
  await expect(pinBoxes(visitor)).toHaveCount(4);

  // Removed: the visitor opens the tree without one.
  await openOwnTree(page, slug);
  await pinSection(page).getByRole('button', { name: 'Remove PIN' }).click();
  await expect(page.getByText('PIN removed', { exact: true })).toBeVisible();
  await expect(pinSection(page)).toContainText('Off');

  await visitor.reload();
  await expectTree(visitor);
  await visitor.context().close();
});

test('the PIN works on a tree’s own domain (Host header)', async ({ page }) => {
  const { slug } = await treeWithPin();
  await serveStorageLocally(page, await fetchRemoteTree(slug, PIN));
  // Every request to the local server goes out as if to a tree's own domain.
  const setCookies: string[] = [];
  await page.route(`${NEW_BASE_URL}/**`, async (route) => {
    // A browser on that domain sends it as Origin too (Next checks the two match for Server Actions).
    // Vercel's edge says https for the real domain (the local server says http).
    const headers: Record<string, string> = { ...route.request().headers(), host: TREE_A_HOST, 'x-forwarded-proto': 'https' };
    if (headers.origin) headers.origin = `https://${TREE_A_HOST}`;
    const response = await route.fetch({ headers });
    const setCookie = response.headers()['set-cookie'];
    if (setCookie) setCookies.push(setCookie);
    await route.fulfill({ response });
  });
  const sceneRequests = watchSceneRequests(page);

  await page.goto(treeUrl(slug));
  await expectPinPageOnly(page, sceneRequests);
  await typePin(page, '0000');
  await expect(pinNotice(page)).toHaveText('Wrong PIN');
  await typePin(page, PIN);
  await expectTree(page);

  // Over the domain's https the cookie is Secure.
  const pinCookie = setCookies.find((c) => c.includes(`${pinCookieName(slug)}=${PIN}`));
  expect(pinCookie, 'Set-Cookie for the PIN').toBeDefined();
  for (const attr of ['Path=/', 'Max-Age=2592000', 'HttpOnly', 'SameSite=lax', 'Secure']) expect(pinCookie).toContain(attr);

  await page.reload();
  await expectTree(page);
});
