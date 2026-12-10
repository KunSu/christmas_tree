import type { Page } from '@playwright/test';
import { DEMO_SLUG } from '../src/tree/demo';
import { createTestOwner, createTrees, deleteTestOwner, deleteTreeAs, signIn, type TestOwner } from './support/auth';
import { capturedEvents, giveVisitorId, visitorIdOf } from './support/events';
import { insertPhotoRows, removeOwnerFiles } from './support/photos';
import { loadingScreen } from './support/scene';
import { expect, test } from './support/test';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { treeUrl } from './support/urls';
import { removeWishlistRows, testWishEmail, wishlistRows } from './support/wishlist';

/**
 * Ticket 02: every page a Visitor or Owner can open records its `page_view`,
 * and the entry-point clicks (sign-in, open the demo, make your own, the Wish
 * list) record themselves. As in events.spec.ts, the fixture server acts as
 * Production for Events and captures each write instead of sending it.
 */

const SENT_WITHIN = { timeout: 20_000 };

let owner: TestOwner | undefined;
test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

const pageViews = async (vid: string) => (await capturedEvents(vid)).filter((e) => e.name === 'page_view');
const clicks = async (vid: string, name: string) => (await capturedEvents(vid)).filter((e) => e.name === name);

/** This ticket's own Event names (unlike tree_view/pin_result/scene_*, none of these ever carry a slug). */
const OWN_EVENTS = ['page_view', 'click_sign_in', 'click_open_demo', 'click_make_own', 'wishlist_open', 'wishlist_result'];

/** Nothing this ticket records for this Visitor ID ever carries any of these strings (a slug, a name, an email…). */
async function expectNoneOf(vid: string, forbidden: string[]) {
  const own = (await capturedEvents(vid)).filter((e) => OWN_EVENTS.includes(e.name));
  const dump = JSON.stringify(own);
  for (const value of forbidden) expect(dump, `"${value}" must not appear in any captured Event`).not.toContain(value);
}

async function openLanding(page: Page) {
  await serveStorageLocally(page, await fetchRemoteTree(DEMO_SLUG));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Make a Christmas tree for someone you love.' })).toBeVisible();
}

/** A tree "Mom" with one photo, owned by a throwaway owner. */
async function ownTree() {
  owner = await createTestOwner();
  const [{ slug, id }] = await createTrees(owner, ['Mom']);
  await insertPhotoRows(id, 1);
  return { owner, slug };
}

test('the landing page sends no Demo tree view; opening the real Demo tree from its link does, with from: landing', async ({ page, context }) => {
  await openLanding(page);
  const vid = (await visitorIdOf(context))!;
  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(1);
  expect((await pageViews(vid))[0].props).toMatchObject({ page: 'landing' });

  await page.getByRole('link', { name: /Open the demo tree/ }).click();
  await expect(page).toHaveURL(/\/t\/demo\?from=landing$/);
  await expect(page.locator('canvas')).toHaveCount(1);

  await expect.poll(() => clicks(vid, 'click_open_demo'), SENT_WITHIN).toHaveLength(1);
  expect((await clicks(vid, 'click_open_demo'))[0].props).toEqual({ signed_in: false });

  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(2);
  const demoView = (await pageViews(vid)).find((v) => (v.props as { page?: string }).page === 'demo')!;
  expect(demoView.props).toEqual({ page: 'demo', signed_in: false, from: 'landing' });
  // Still only the one Demo tree view: the landing page's own embedded tree never sent one.
  expect((await pageViews(vid)).filter((v) => (v.props as { page?: string }).page === 'demo')).toHaveLength(1);
});

test('a Tree (not the Demo tree) sends page_view page: tree, signed out, with no from', async ({ context }) => {
  const { slug } = await ownTree();
  const vid = await giveVisitorId(context);
  const page2 = await context.newPage();
  await serveStorageLocally(page2, await fetchRemoteTree(slug));
  await page2.goto(treeUrl(slug));
  await expect(page2.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible();

  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(1);
  const [view] = await pageViews(vid);
  expect(view.props).toEqual({ page: 'tree', signed_in: false });
  await expectNoneOf(vid, [slug, 'Mom']);
});

test('start and Your trees send page_view signed in', async ({ page, context }) => {
  owner = await createTestOwner();
  await signIn(context, owner);
  const vid = await giveVisitorId(context);

  await page.goto('/start');
  await expect(page.getByRole('heading', { name: 'Who is it for?' })).toBeVisible();
  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(1);
  expect((await pageViews(vid))[0].props).toEqual({ page: 'start', signed_in: true });

  const [{ slug }] = await createTrees(owner, ['Lily']);
  const page2 = await context.newPage();
  await page2.goto('/trees');
  await expect(page2.getByRole('heading', { name: 'Your trees' })).toBeVisible();
  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(2);
  const treesView = (await pageViews(vid)).find((v) => (v.props as { page?: string }).page === 'trees')!;
  expect(treesView.props).toEqual({ page: 'trees', signed_in: true });
  await expectNoneOf(vid, [slug, 'Lily', owner.email]);
});

test("the Owner's Tree page sends page_view page: owner, signed in", async ({ page, context }) => {
  const { slug } = await ownTree();
  await serveStorageLocally(page, await fetchRemoteTree(slug));
  await signIn(context, owner!);
  const vid = await giveVisitorId(context);

  await page.goto(treeUrl(slug));
  await expect(loadingScreen(page)).toBeHidden();
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(1);
  expect((await pageViews(vid))[0].props).toEqual({ page: 'owner', signed_in: true });
  await expectNoneOf(vid, [slug, 'Mom', owner!.email]);
});

test('a deleted tree sends page_view page: deleted, without a make-your-own click for the owner who sees Restore instead', async ({ page, context }) => {
  const { slug } = await ownTree();
  await deleteTreeAs(owner!, slug);
  await signIn(context, owner!);
  const vid = await giveVisitorId(context);

  await page.goto(treeUrl(slug));
  await expect(page.getByRole('heading', { name: 'You deleted this tree' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Make your own tree' })).toHaveCount(0);
  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(1);
  expect((await pageViews(vid))[0].props).toEqual({ page: 'deleted', signed_in: true });
  await expectNoneOf(vid, [slug, 'Mom', owner!.email]);
});

test('a visitor on a deleted tree sends page_view page: deleted and a make-your-own click tagged deleted, not demo', async ({ context }) => {
  const { slug } = await ownTree();
  await deleteTreeAs(owner!, slug);
  const vid = await giveVisitorId(context);
  const page = await context.newPage();

  await page.goto(treeUrl(slug));
  await expect(page.getByRole('heading', { name: 'This tree is no longer here' })).toBeVisible();
  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(1);
  expect((await pageViews(vid))[0].props).toEqual({ page: 'deleted', signed_in: false });

  await page.getByRole('link', { name: 'Make your own tree' }).click();
  await expect.poll(() => clicks(vid, 'click_make_own'), SENT_WITHIN).toHaveLength(1);
  expect((await clicks(vid, 'click_make_own'))[0].props).toEqual({ page: 'deleted' });
  await expectNoneOf(vid, [slug, 'Mom']);
});

test("the not-found page sends page_view page: not_found and its make-your-own click, not counted as the Demo tree's", async ({ context }) => {
  const vid = await giveVisitorId(context);
  const page = await context.newPage();
  await page.goto(treeUrl('nonexistent-slug-zzz'));
  await expect(page.getByRole('heading', { name: "We couldn't find this tree" })).toBeVisible();
  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(1);
  expect((await pageViews(vid))[0].props).toEqual({ page: 'not_found', signed_in: false });

  await page.getByRole('link', { name: 'Make your own tree' }).click();
  await expect.poll(() => clicks(vid, 'click_make_own'), SENT_WITHIN).toHaveLength(1);
  expect((await clicks(vid, 'click_make_own'))[0].props).toEqual({ page: 'not_found' });
});

test("the Demo tree's own make-your-own click is tagged page: demo", async ({ context }) => {
  const vid = await giveVisitorId(context);
  const page = await context.newPage();
  await serveStorageLocally(page, await fetchRemoteTree(DEMO_SLUG));
  await page.goto(treeUrl(DEMO_SLUG));
  await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible();
  await page.getByRole('link', { name: 'Make your own tree' }).click();
  await expect.poll(() => clicks(vid, 'click_make_own'), SENT_WITHIN).toHaveLength(1);
  expect((await clicks(vid, 'click_make_own'))[0].props).toEqual({ page: 'demo' });
});

test('both "Continue with Google" buttons send click_sign_in with their placement', async ({ page, context }) => {
  // The click fires the Event before Supabase's OAuth redirect starts; a separate tab per
  // button means the test never has to deal with that redirect actually leaving the page.
  await openLanding(page);
  const vid = (await visitorIdOf(context))!;
  await page.route('**/auth/v1/authorize**', (route) => route.abort());
  await page.getByRole('button', { name: 'Continue with Google' }).first().click();
  await expect.poll(() => clicks(vid, 'click_sign_in'), SENT_WITHIN).toHaveLength(1);
  expect((await clicks(vid, 'click_sign_in'))[0].props).toEqual({ placement: 'hero' });

  const page2 = await context.newPage();
  await page2.route('**/auth/v1/authorize**', (route) => route.abort());
  await openLanding(page2);
  await page2.getByRole('button', { name: 'Continue with Google' }).last().scrollIntoViewIfNeeded();
  await page2.getByRole('button', { name: 'Continue with Google' }).last().click();
  await expect.poll(() => clicks(vid, 'click_sign_in'), SENT_WITHIN).toHaveLength(2);
  expect((await clicks(vid, 'click_sign_in')).map((e) => e.props)).toEqual([{ placement: 'hero' }, { placement: 'footer' }]);
});

const form = (page: Page) => page.getByRole('form', { name: 'Wish list' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Join the wish list' });
const opener = (page: Page) => page.getByRole('button', { name: 'Join the wish list' }).first();
const submit = (page: Page) => form(page).getByRole('button', { name: 'Join the wish list' });

async function fillWish(page: Page, email: string) {
  await form(page).getByLabel('First name').fill('Ada');
  await form(page).getByLabel('Last name').fill('Lovelace');
  await form(page).getByLabel('Email').fill(email);
  await form(page).getByLabel('Country').selectOption('FR');
}

test('the Wish list records its open, and ok / busy / full / failed results, never any form content', async ({ page, context }) => {
  await openLanding(page);
  const vid = (await visitorIdOf(context))!;

  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect.poll(() => clicks(vid, 'wishlist_open'), SENT_WITHIN).toHaveLength(1);
  expect((await clicks(vid, 'wishlist_open'))[0].props).toBeUndefined();

  // ok: a real row, removed right after.
  const email = testWishEmail();
  await fillWish(page, email);
  await submit(page).click();
  await expect(page.getByText("Thanks, you're on the list.")).toBeVisible();
  expect(await wishlistRows(email)).toHaveLength(1);
  await removeWishlistRows(email);
  await expect.poll(() => clicks(vid, 'wishlist_result'), SENT_WITHIN).toHaveLength(1);
  expect((await clicks(vid, 'wishlist_result'))[0].props).toEqual({ result: 'ok' });

  // busy, full, failed: the database's own throttle codes, read before they become UI text. No real write.
  const answers = ['wishlist_busy', 'wishlist_full', null];
  let answered = 0;
  await page.route('**/rpc/join_wishlist', (route) => {
    const message = answers[answered++];
    if (!message) return route.abort();
    return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message, details: null, hint: null }) });
  });
  await page.reload();
  await opener(page).click();
  const retryEmail = testWishEmail();
  for (let i = 0; i < 3; i++) {
    await fillWish(page, retryEmail);
    await submit(page).click();
    await expect(form(page).getByRole('alert')).toBeVisible();
  }
  await expect.poll(() => clicks(vid, 'wishlist_result'), SENT_WITHIN).toHaveLength(4);
  expect((await clicks(vid, 'wishlist_result')).map((e) => e.props)).toEqual([
    { result: 'ok' },
    { result: 'busy' },
    { result: 'full' },
    { result: 'failed' },
  ]);
  expect(await wishlistRows(retryEmail)).toEqual([]);
  await expectNoneOf(vid, [email, retryEmail, 'Ada', 'Lovelace']);
});

test('a filled honeypot sends no Wish list Event at all', async ({ page, context }) => {
  await openLanding(page);
  const vid = (await visitorIdOf(context))!;
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect.poll(() => clicks(vid, 'wishlist_open'), SENT_WITHIN).toHaveLength(1);

  const email = testWishEmail();
  await fillWish(page, email);
  await form(page)
    .locator('input[name="website"]')
    .evaluate((el: HTMLInputElement) => (el.value = 'https://spam.example'));
  await submit(page).click();
  await expect(page.getByText("Thanks, you're on the list.")).toBeVisible();

  // Give any (wrongly sent) batch time to land, then check none did.
  await page.waitForTimeout(6_000);
  expect(await clicks(vid, 'wishlist_result')).toEqual([]);
  expect(await wishlistRows(email)).toEqual([]);
});
