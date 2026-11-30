import { expect, test, type Page } from '@playwright/test';
import { collapseTree, createTestOwner, createTrees, deleteTestOwner, ownedTrees, signIn, type TestOwner } from './support/auth';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { NEW_BASE_URL } from './support/urls';

/**
 * The landing page, sign-in routing and "Your trees", for throwaway owners
 * whose sessions come from the admin API. Each owner and their trees are
 * deleted after the test.
 */

const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });

let owner: TestOwner | undefined;

test.afterEach(async () => {
  if (owner) await deleteTestOwner(owner);
  owner = undefined;
});

async function signedInOwner(page: Page, trees: string[] = []) {
  owner = await createTestOwner();
  const slugs = await createTrees(owner, trees);
  await signIn(page.context(), owner);
  return { owner, slugs };
}

const row = (page: Page, name: string) => page.getByRole('listitem', { name: `For ${name}` });

test('the landing page: one sentence, Google, the real demo tree, then three steps', async ({ page }) => {
  const demo = await fetchRemoteTree('demo');
  await serveStorageLocally(page, demo);
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Make a Christmas tree for someone you love.' })).toBeVisible();
  const google = page.getByRole('button', { name: 'Continue with Google' }).first();
  await expect(google).toBeInViewport();
  // The real 3D tree, not a drawing, fills part of the first screen.
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(page.locator('canvas')).toBeInViewport();
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden({ timeout: 90_000 });
  await expect(page.getByRole('button', { name: 'Photo credits' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('landing-first-screen.png') });

  for (const step of ['Pick the photos', 'Write them a line', 'Send the link']) {
    await expect(page.getByRole('heading', { name: step })).toBeVisible();
  }
  // Step 3 is a link card to the demo tree, with no tree of its own.
  const demoLink = page.getByRole('link', { name: /Open the demo tree/ });
  await expect(demoLink).toHaveAttribute('href', '/t/demo');
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Privacy' }).first()).toHaveAttribute('href', '/privacy');
  await expect(page.locator('footer')).toHaveText('A MinionAI project');
  // Nothing about counts or limits.
  await expect(page.locator('body')).not.toContainText(/\b20\b|\/ 80|up to \d|limit/i);
  await shot(page, 'landing-full');

  await demoLink.click();
  await expect(page).toHaveURL(`${NEW_BASE_URL}/t/demo`);
});

test('the demo tree quietly credits its photos', async ({ page }) => {
  const demo = await fetchRemoteTree('demo');
  await serveStorageLocally(page, demo);
  await page.goto('/t/demo');
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Photo credits' }).click();
  const dialog = page.getByRole('dialog', { name: 'Photo credits' });
  await expect(dialog.getByRole('listitem')).toHaveCount(demo.photos.length);
  await expect(dialog).toContainText('daryl_mitchell from Saskatoon, Saskatchewan, Canada');
  await expect(dialog.getByRole('link', { name: 'GFDL' })).toHaveAttribute('href', 'https://www.gnu.org/licenses/fdl-1.3.html');
  await shot(page, 'demo-credits');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('the privacy page says what is kept, who sees it and how to delete it', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What we keep' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Who can see it' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Deleting it' })).toBeVisible();
  const text = page.locator('main');
  await expect(text).toContainText('email address of your Google account');
  await expect(text).toContainText('photos you upload');
  await expect(text).toContainText('Only people with that link can open the tree');
  await expect(text).toContainText('until it is deleted, even after the tree is collapsed');
  await expect(text).toContainText('deleted for good');
  await shot(page, 'privacy');
});

test('a new owner names their first tree and lands in it', async ({ page }) => {
  const { owner } = await signedInOwner(page);
  await page.goto('/start');
  await expect(page.getByRole('heading', { name: 'Who is it for?' })).toBeVisible();
  await shot(page, 'first-tree');

  const create = page.getByRole('button', { name: 'Create tree' });
  await expect(create).toBeDisabled();
  await page.getByLabel('Who is it for?').fill('Mom');
  await create.click();

  await expect(page).toHaveURL(/\/t\/[a-z0-9]{10}$/);
  const [tree] = await ownedTrees(owner);
  expect(tree).toMatchObject({ name: 'Mom' });
  expect(page.url()).toBe(`${NEW_BASE_URL}/t/${tree.slug}`);
  await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible({ timeout: 90_000 });
});

test('an owner with one tree goes straight into it', async ({ page }) => {
  const { slugs } = await signedInOwner(page, ['Dad']);
  await page.goto('/start');
  await expect(page).toHaveURL(`${NEW_BASE_URL}/t/${slugs[0]}`);
});

test('an owner with several trees gets the list, can copy links and add one more', async ({ page, context, browserName }) => {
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

  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await row(page, 'Mom').getByRole('button', { name: 'Copy the link for Mom' }).click();
  await expect(row(page, 'Mom').getByRole('button', { name: 'Copy the link for Mom' })).toHaveText('Copied');
  if (browserName === 'chromium') {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${NEW_BASE_URL}/t/${slugs[0]}`);
  }
  await shot(page, 'trees-two');

  await page.getByRole('button', { name: 'New tree' }).click();
  const dialog = page.getByRole('dialog', { name: 'New tree' });
  await dialog.getByLabel('Who is it for?').fill('the team');
  await shot(page, 'trees-new');
  await dialog.getByRole('button', { name: 'Create tree' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, 'the team')).toBeVisible();
  expect((await ownedTrees(owner)).map((t) => t.name)).toEqual(['Mom', 'Lily', 'the team']);

  // Full: the button is off and one sentence says why.
  await expect(page.getByRole('button', { name: 'New tree' })).toBeDisabled();
  await expect(page.getByText('You can have up to 3 trees, collapsed ones included.')).toBeVisible();
  await shot(page, 'trees-full');
});

test('a collapsed tree is marked Collapsed and offers no link to send', async ({ page }) => {
  const { owner, slugs } = await signedInOwner(page, ['Mom', 'Lily']);
  await collapseTree(owner, slugs[1]);
  await page.goto('/trees');
  await expect(row(page, 'Lily')).toContainText('Collapsed');
  await expect(row(page, 'Lily').getByRole('button', { name: /Copy/ })).toHaveCount(0);
  await expect(row(page, 'Mom')).not.toContainText('Collapsed');
  await shot(page, 'trees-collapsed');
});

test('hitting the 3-tree limit from a stale page shows a sentence, not an error code', async ({ page }) => {
  const { owner } = await signedInOwner(page, ['Mom', 'Lily']);
  await page.goto('/trees');
  // A third tree appears elsewhere (another tab) after this page loaded.
  await createTrees(owner, ['Sis']);

  await page.getByRole('button', { name: 'New tree' }).click();
  const dialog = page.getByRole('dialog', { name: 'New tree' });
  await dialog.getByLabel('Who is it for?').fill('Bro');
  await dialog.getByRole('button', { name: 'Create tree' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('You already have 3 trees, and that’s the limit.');
  await expect(dialog).not.toContainText('tree_limit');
  await shot(page, 'trees-limit-error');
  expect(await ownedTrees(owner)).toHaveLength(3);
});

test('owner pages send anyone not signed in back to the landing page', async ({ page }) => {
  for (const path of ['/start', '/trees']) {
    await page.goto(path);
    await expect(page).toHaveURL(`${NEW_BASE_URL}/`);
  }
});

test('a failed or cancelled Google sign-in comes back to the landing page with a note', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied');
  await expect(page).toHaveURL(`${NEW_BASE_URL}/?signin=failed`);
  await expect(page.getByText('Sign-in didn’t finish. Please try again.')).toBeVisible();
});

test('a signed-in owner on the landing page goes on to their trees', async ({ page }) => {
  const { slugs } = await signedInOwner(page, ['Mom']);
  await page.goto('/privacy');
  await page.goto('/');
  await page.getByRole('link', { name: 'Go to your trees' }).first().click();
  await expect(page).toHaveURL(`${NEW_BASE_URL}/t/${slugs[0]}`);
});
