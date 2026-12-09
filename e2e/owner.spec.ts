import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { createTestOwner, createTrees, deleteTestOwner, ownedTrees, signIn, type TestOwner } from './support/auth';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { NEW_BASE_URL } from './support/urls';

/**
 * The landing page, sign-in routing and "Your trees", for throwaway owners
 * whose sessions come from the admin API. Each owner and their trees are
 * deleted after the test.
 */

let owner: TestOwner | undefined;

test.afterEach(async () => {
  if (owner) await deleteTestOwner(owner);
  owner = undefined;
});

async function signedInOwner(page: Page, trees: string[] = []) {
  owner = await createTestOwner();
  const slugs = (await createTrees(owner, trees)).map((t) => t.slug);
  await signIn(page.context(), owner);
  return { owner, slugs };
}

const row = (page: Page, name: string) => page.getByRole('listitem', { name: `For ${name}` });

async function openLanding(page: Page) {
  const demo = await fetchRemoteTree('demo');
  await serveStorageLocally(page, demo);
  await page.goto('/');
  return demo;
}

test('the landing page opens on one sentence, Google and the real demo tree', { tag: '@iphone' }, async ({ page }) => {
  await openLanding(page);
  await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Make a Christmas tree for someone you love.' })).toBeVisible();
  const google = page.getByRole('button', { name: 'Continue with Google' }).first();
  await expect(google).toBeInViewport();
  // The real 3D tree, not a drawing, fills part of the first screen.
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(page.locator('canvas')).toBeInViewport();
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden();
  await expect(page).toHaveTitle('MinionAI Christmas Tree');
  // The hero tree is a picture of the idea: no Memories button on it.
  await expect(page.locator('[data-hero-tree]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Memories' })).toHaveCount(0);
});

test('further down: three steps of the demo tree\'s own photos, the demo tree link and privacy, no photo credits', async ({ page }) => {
  const demo = await openLanding(page);
  // The demo tree is Kun's nine photos; the landing page shows them, not pictures of its own.
  expect(demo.photos).toHaveLength(9);
  for (const step of ['Pick the photos', 'Write them a line', 'Send the link']) {
    await expect(page.getByRole('heading', { name: step })).toBeVisible();
  }
  const demoThumbs = new Set(demo.photos.map((p) => p.thumbUrl));
  const srcs = await page.locator('section img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).src));
  // Step 1: seven of them in two rows with the "+"; step 2: the top photo, with its note.
  expect(srcs).toHaveLength(8);
  for (const src of srcs) expect(demoThumbs.has(src), `${src} is a demo tree photo`).toBe(true);
  await expect(page.getByText(demo.photos[0].message)).toBeVisible();
  // Step 3 is a link card to the demo tree, with no tree of its own. The
  // query flag lets the demo tree's own page_view say it came from here.
  const demoLink = page.getByRole('link', { name: /Open the demo tree/ });
  await expect(demoLink).toHaveAttribute('href', '/t/demo?from=landing');
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Privacy' }).first()).toHaveAttribute('href', '/privacy');
  await expect(page.locator('footer')).toHaveText('A MinionAI project');
  // The photos are Kun's own: nothing to credit, here or on the demo tree.
  await expect(page.getByRole('button', { name: 'Photo credits' })).toHaveCount(0);
  // Nothing about counts or limits.
  await expect(page.locator('body')).not.toContainText(/\b20\b|\/ 80|up to \d|limit/i);

  await demoLink.click();
  await expect(page).toHaveURL(`${NEW_BASE_URL}/t/demo?from=landing`);
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Make your own tree' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Photo credits' })).toHaveCount(0);
});

test('the privacy page says what is kept, who sees it and how to delete it', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle('Privacy · MinionAI Christmas Tree');
  await expect(page.getByRole('heading', { name: 'What we keep' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Who can see it' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Deleting it' })).toBeVisible();
  const text = page.locator('main');
  await expect(text).toContainText('email address of your Google account');
  await expect(text).toContainText('photos you upload');
  await expect(text).toContainText('Only people with that link can open the tree');
  await expect(text).toContainText('or 30 days after you delete the tree');
  await expect(text).toContainText('we keep the tree for 30 days so you can restore it. After 30 days the tree, its photos and its lines are deleted for good.');
  // The four points the Events spec requires, and the old "no ads or trackers" sentence gone.
  await expect(text).toContainText('no ads and no third-party trackers');
  await expect(text).toContainText('counts its own visits and clicks, using a random ID cookie');
  await expect(text).toContainText('holds no name, email address or IP address');
  await expect(text).toContainText("we keep these records for 400 days and don’t sell them or share them with anyone else");
  await expect(text).toContainText('we keep these records for 400 days');
  await expect(page.getByText('Last updated 9 December 2026.')).toBeVisible();
  // Deleting an account leaves the site's own records of it, without name or email, for up to 400 days.
  await expect(text).toContainText('are kept for up to 400 days after each one, without your name or email address');
  await expect(text).not.toContainText('There are no ads or trackers.');
});

test('a new owner names their first tree and lands in it', async ({ page }) => {
  const { owner } = await signedInOwner(page);
  await page.goto('/start');
  await expect(page.getByRole('heading', { name: 'Who is it for?' })).toBeVisible();
  await expect(page).toHaveTitle('Who is it for? · MinionAI Christmas Tree');

  const create = page.getByRole('button', { name: 'Create tree' });
  await expect(create).toBeDisabled();
  await page.getByLabel('Who is it for?').fill('Mom');
  await create.click();

  await expect(page).toHaveURL(/\/t\/[a-z0-9]{10}$/);
  const [tree] = await ownedTrees(owner);
  expect(tree).toMatchObject({ name: 'Mom' });
  expect(page.url()).toBe(`${NEW_BASE_URL}/t/${tree.slug}`);
  await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible();
  // The owner's own tab names who the tree is for.
  await expect(page).toHaveTitle('For Mom');
});

test('an owner with one tree goes straight into it', async ({ page }) => {
  const { slugs } = await signedInOwner(page, ['Dad']);
  await page.goto('/start');
  await expect(page).toHaveURL(`${NEW_BASE_URL}/t/${slugs[0]}`);
});

test('an owner with several trees gets the list, can copy links and add one more', async ({ page, context }) => {
  const { owner, slugs } = await signedInOwner(page, ['Mom', 'Lily']);
  await page.goto('/start');
  await expect(page).toHaveURL(`${NEW_BASE_URL}/trees`);
  await expect(page.getByRole('heading', { name: 'Your trees' })).toBeVisible();

  for (const [i, name] of ['Mom', 'Lily'].entries()) {
    const r = row(page, name);
    await expect(r.getByRole('heading', { name: `For ${name}` })).toBeVisible();
    await expect(r).toContainText(`${new URL(NEW_BASE_URL).host}/t/${slugs[i]}`);
    await expect(r.getByRole('link', { name: 'Open tree' })).toHaveAttribute('href', `/t/${slugs[i]}`);
  }

  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await row(page, 'Mom').getByRole('button', { name: 'Copy the link for Mom' }).click();
  await expect(row(page, 'Mom').getByRole('button', { name: 'Copy the link for Mom' })).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${NEW_BASE_URL}/t/${slugs[0]}`);

  await page.getByRole('button', { name: 'New tree' }).click();
  const dialog = page.getByRole('dialog', { name: 'New tree' });
  await dialog.getByLabel('Who is it for?').fill('the team');
  await dialog.getByRole('button', { name: 'Create tree' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, 'the team')).toBeVisible();
  expect((await ownedTrees(owner)).map((t) => t.name)).toEqual(['Mom', 'Lily', 'the team']);

  // Full: the button is off and one sentence says why.
  await expect(page.getByRole('button', { name: 'New tree' })).toBeDisabled();
  await expect(page.getByText('You can have up to 3 trees, and a deleted tree still takes a place for 30 days.')).toBeVisible();
  await expect(page).toHaveTitle('Your trees · MinionAI Christmas Tree');
  // Every way to take a tree down says Delete.
  for (const name of ['Mom', 'Lily', 'the team']) {
    await expect(row(page, name).getByRole('button', { name: `Delete the tree for ${name}` })).toHaveText('Delete');
  }
  await expect(page.locator('body')).not.toContainText(/collaps/i);
});

test('a signed-in owner on the landing page goes on to their trees', async ({ page }) => {
  const { slugs } = await signedInOwner(page, ['Mom']);
  await page.goto('/');
  await page.getByRole('link', { name: 'Go to your trees' }).first().click();
  await expect(page).toHaveURL(`${NEW_BASE_URL}/t/${slugs[0]}`);
});
