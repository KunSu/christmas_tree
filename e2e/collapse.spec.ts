import { expect, test, type Page } from '@playwright/test';
import { collapseTree, createTestOwner, createTrees, deleteTestOwner, signIn, type TestOwner } from './support/auth';
import { openTree } from './support/scene';
import { putPlaceholderFiles, removeOwnerFiles } from './support/photos';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { NEW_BASE_URL, treeUrl } from './support/urls';

/**
 * Collapsing and restoring a tree, as its owner and as a visitor. Owners are
 * throwaway (admin-API sessions) and deleted with their trees after each test.
 * Photos are rows over placeholder files; Storage URLs are answered locally.
 */

const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });

let owner: TestOwner | undefined;

test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

const row = (page: Page, name: string) => page.getByRole('listitem', { name: `For ${name}` });
const putAway = (page: Page) => page.getByRole('heading', { name: 'This tree has been put away' });

/** An owner with trees, each with a few photo rows (placeholder files), signed in on this page. */
async function ownerWithTrees(page: Page, names: string[]) {
  owner = await createTestOwner();
  const slugs = await createTrees(owner, names);
  const db = owner.client.schema('christmas_tree');
  for (const slug of slugs) {
    const { data: tree, error } = await db.from('trees').select('id').eq('slug', slug).single();
    if (error) throw new Error(`read tree: ${error.message}`);
    for (const i of [1, 2, 3]) {
      await putPlaceholderFiles([`${tree.id}/t${i}.webp`, `${tree.id}/f${i}.webp`]);
      const { error: photoError } = await db
        .from('photos')
        .insert({ tree_id: tree.id, thumb_path: `${tree.id}/t${i}.webp`, full_path: `${tree.id}/f${i}.webp`, caption: `Note ${i}` });
      if (photoError) throw new Error(`insert photo: ${photoError.message}`);
    }
  }
  await signIn(page.context(), owner);
  return { owner, slugs };
}

/** Same page, no session: what anyone else with the link sees. */
async function asVisitor(page: Page) {
  await page.context().clearCookies();
}

async function deletedAt(slug: string) {
  const { data, error } = await owner!.client.schema('christmas_tree').from('trees').select('deleted_at').eq('slug', slug).single();
  if (error) throw new Error(`read tree: ${error.message}`);
  return data.deleted_at as string | null;
}

test('collapse asks first, then hides the tree; restore brings it back for visitors', async ({ page }) => {
  const { owner, slugs } = await ownerWithTrees(page, ['Mom', 'Lily']);
  const [mom, lily] = slugs;
  const tree = await fetchRemoteTree(mom);
  await serveStorageLocally(page, tree);

  // 1. Collapse from the list: a confirmation first, and cancelling changes nothing.
  await page.goto('/trees');
  await expect(row(page, 'Mom').getByRole('button', { name: /Restore/ })).toHaveCount(0);
  await row(page, 'Mom').getByRole('button', { name: 'Collapse the tree for Mom' }).click();
  const dialog = page.getByRole('dialog', { name: 'Collapse the tree for Mom' });
  await expect(dialog).toContainText('Collapse this tree?');
  // The sentence about the limit matches the rule: collapsed trees keep their place.
  await expect(dialog).toContainText('still counts toward your 3 trees');
  await shot(page, 'collapse-confirm');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(await deletedAt(mom)).toBeNull();

  await row(page, 'Mom').getByRole('button', { name: 'Collapse the tree for Mom' }).click();
  await dialog.getByRole('button', { name: 'Collapse', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await deletedAt(mom)).not.toBeNull();
  expect(await deletedAt(lily)).toBeNull();

  // 2. In the list: marked Collapsed, no link to send, Restore instead of Open tree.
  await expect(row(page, 'Mom')).toContainText('Collapsed');
  await expect(row(page, 'Mom')).toContainText('still counts toward your 3 trees');
  await expect(row(page, 'Mom').getByRole('button', { name: /Copy/ })).toHaveCount(0);
  await expect(row(page, 'Mom').getByRole('link', { name: 'Open tree' })).toHaveCount(0);
  await expect(row(page, 'Mom').getByRole('button', { name: 'Restore the tree for Mom' })).toBeVisible();
  await expect(row(page, 'Mom').getByRole('button', { name: /^Collapse/ })).toHaveCount(0);
  await expect(row(page, 'Lily').getByRole('button', { name: 'Collapse the tree for Lily' })).toBeVisible();
  await shot(page, 'collapse-list');

  // 3. The owner opening it: told it is put away, with a way to restore. No tree.
  await page.goto(`/t/${mom}`);
  await expect(putAway(page)).toBeVisible();
  await expect(page.getByText('You collapsed the tree for Mom')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore the tree for Mom' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Your trees' })).toHaveAttribute('href', '/trees');
  await expect(page.locator('canvas')).toHaveCount(0);
  await shot(page, 'collapse-owner-view');

  // 4. A visitor with the same link: the status only, nothing to do, no photos.
  await asVisitor(page);
  const res = await page.goto(`/t/${mom}`);
  expect(res?.status()).toBe(200);
  await expect(putAway(page)).toBeVisible();
  await expect(page.getByText('Its owner has packed it up for now')).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Your trees' })).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Note 1');
  await shot(page, 'collapse-visitor-view');

  // 5. Restore from the tree page: the owner now sees the tree itself.
  await signIn(page.context(), owner);
  await page.goto(`/t/${mom}`);
  await page.getByRole('button', { name: 'Restore the tree for Mom' }).click();
  await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible({ timeout: 90_000 });
  await expect(putAway(page)).toHaveCount(0);
  expect(await deletedAt(mom)).toBeNull();

  // 6. And a visitor sees the tree again, photos and all.
  await asVisitor(page);
  const restored = await fetchRemoteTree(mom);
  expect(restored.photos).toHaveLength(3);
  await openTree(page, treeUrl(mom), restored);
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(putAway(page)).toHaveCount(0);
});

test('an owner restores a collapsed tree straight from the list', async ({ page }) => {
  const { owner, slugs } = await ownerWithTrees(page, ['Mom', 'Lily']);
  await collapseTree(owner, slugs[1]);
  await page.goto('/trees');
  await expect(row(page, 'Lily')).toContainText('Collapsed');

  await row(page, 'Lily').getByRole('button', { name: 'Restore the tree for Lily' }).click();
  await expect(row(page, 'Lily')).not.toContainText('Collapsed');
  await expect(row(page, 'Lily').getByRole('link', { name: 'Open tree' })).toHaveAttribute('href', `/t/${slugs[1]}`);
  await expect(row(page, 'Lily').getByRole('button', { name: /Copy the link/ })).toBeVisible();
  expect(await deletedAt(slugs[1])).toBeNull();

  // Back for visitors: get_tree answers with photos, not "collapsed".
  const tree = await fetchRemoteTree(slugs[1]);
  expect(tree.photos).toHaveLength(3);
});

test('a collapsed tree still counts toward the 3 trees, and the page says so', async ({ page }) => {
  const { owner, slugs } = await ownerWithTrees(page, ['Mom', 'Lily', 'Sis']);
  await collapseTree(owner, slugs[2]);
  await page.goto('/trees');

  // Two visible trees and a collapsed one: still full.
  await expect(page.getByRole('button', { name: 'New tree' })).toBeDisabled();
  await expect(page.getByText('You can have up to 3 trees, collapsed ones included.')).toBeVisible();
  await expect(row(page, 'Sis')).toContainText('still counts toward your 3 trees');
  await shot(page, 'collapse-counts');

  // The database agrees: creating a fourth is refused with tree_limit.
  const { error } = await owner.client.schema('christmas_tree').rpc('create_tree', { name: 'Bro' });
  expect(error?.message).toBe('tree_limit');

  // Restoring frees no slot either way, but collapsing again keeps the count at 3.
  await row(page, 'Sis').getByRole('button', { name: 'Restore the tree for Sis' }).click();
  await expect(row(page, 'Sis')).not.toContainText('Collapsed');
  await expect(page.getByRole('button', { name: 'New tree' })).toBeDisabled();
});

test('someone else’s signed-in session gets no Restore on a collapsed tree', async ({ page }) => {
  const { owner: first, slugs } = await ownerWithTrees(page, ['Mom']);
  await collapseTree(first, slugs[0]);
  const stranger = await createTestOwner();
  try {
    await asVisitor(page);
    await signIn(page.context(), stranger);
    await page.goto(`/t/${slugs[0]}`);
    await expect(putAway(page)).toBeVisible();
    await expect(page.getByText('Its owner has packed it up for now')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    // And the Data API refuses a stranger's attempt to restore it.
    const { data } = await stranger.client
      .schema('christmas_tree')
      .from('trees')
      .update({ deleted_at: null })
      .eq('slug', slugs[0])
      .select('id');
    expect(data).toHaveLength(0);
    expect(await deletedAt(slugs[0])).not.toBeNull();
  } finally {
    await deleteTestOwner(stranger);
  }
});

test('Escape closes the collapse confirmation and keeps the tree', async ({ page }) => {
  const { slugs } = await ownerWithTrees(page, ['Mom']);
  await page.goto('/trees');
  await page.getByRole('button', { name: 'Collapse the tree for Mom' }).click();
  const dialog = page.getByRole('dialog', { name: 'Collapse the tree for Mom' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await deletedAt(slugs[0])).toBeNull();
  expect(page.url()).toBe(`${NEW_BASE_URL}/trees`);
});
