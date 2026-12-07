import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import {
  backdateDeletion,
  createTestOwner,
  createTrees,
  deleteTestOwner,
  deleteTreeAs,
  lastRestoreDay,
  ownedTrees,
  signIn,
  type TestOwner,
} from './support/auth';
import { openTree } from './support/scene';
import { insertPhotoRows, photoRows, removeOwnerFiles, treeFiles } from './support/photos';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { treeUrl } from './support/urls';

/**
 * Deleting a tree (kept 30 days) and restoring it, as its owner and as a
 * visitor. Owners are throwaway (admin-API sessions) and deleted with their
 * trees after each test. Photos are rows over placeholder files; Storage URLs
 * are answered locally.
 */

let owner: TestOwner | undefined;

test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

const row = (page: Page, name: string) => page.getByRole('listitem', { name: `For ${name}` });
const goneForVisitors = (page: Page) => page.getByRole('heading', { name: 'This tree is no longer here' });
const deletedForOwner = (page: Page) => page.getByRole('heading', { name: 'You deleted this tree' });

/** An owner with these trees, signed in on this page. */
async function ownerWithTrees(page: Page, names: string[]) {
  owner = await createTestOwner();
  const trees = await createTrees(owner, names);
  await signIn(page.context(), owner);
  return { owner, trees, slugs: trees.map((t) => t.slug) };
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

test('Delete asks first, says what each button does; the list then offers Restore until a date; visitors find nothing', async ({ page }) => {
  const { owner, trees, slugs } = await ownerWithTrees(page, ['Mom', 'Lily']);
  const [mom, lily] = slugs;
  await insertPhotoRows(trees[0].id, 3, 'Note');
  const tree = await fetchRemoteTree(mom);
  await serveStorageLocally(page, tree);

  // 1. Delete from the list: a confirmation first, and cancelling changes nothing.
  await page.goto('/trees');
  await expect(row(page, 'Mom').getByRole('button', { name: /Restore/ })).toHaveCount(0);
  await row(page, 'Mom').getByRole('button', { name: 'Delete the tree for Mom' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete the tree for Mom' });
  await expect(dialog).toContainText('Delete this tree?');
  await expect(dialog).toContainText(
    'The link to the tree for Mom stops opening right away. Delete keeps the tree for 30 days, so you can restore it until then; Delete permanently deletes it right now, photos and all, and it can’t be restored. A deleted tree still takes one of your 3 places for 30 days.',
  );
  await expect(dialog.getByRole('button')).toHaveText(['Cancel', 'Delete permanently', 'Delete']);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(await deletedAt(mom)).toBeNull();

  await row(page, 'Mom').getByRole('button', { name: 'Delete the tree for Mom' }).click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await deletedAt(mom)).not.toBeNull();
  expect(await deletedAt(lily)).toBeNull();

  // 2. In the list: "Deleted · restorable until <day>", no link to send, Restore instead of Open tree.
  const until = await lastRestoreDay(owner, mom);
  await expect(row(page, 'Mom')).toContainText(`Deleted · restorable until ${until}`);
  await expect(row(page, 'Mom')).toContainText('It still takes one of your 3 places until it’s gone for good.');
  await expect(row(page, 'Mom').getByRole('button', { name: /Copy/ })).toHaveCount(0);
  await expect(row(page, 'Mom').getByRole('link', { name: 'Open tree' })).toHaveCount(0);
  await expect(row(page, 'Mom').getByRole('button', { name: 'Restore the tree for Mom' })).toBeVisible();
  await expect(row(page, 'Mom').getByRole('button', { name: 'Delete the tree for Mom', exact: true })).toHaveCount(0);
  await expect(row(page, 'Mom').getByRole('button', { name: 'Delete the tree for Mom permanently' })).toHaveText('Delete permanently');
  await expect(row(page, 'Lily').getByRole('button', { name: 'Delete the tree for Lily' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/collaps/i);

  // 3. The owner opening it: told when it goes for good, with a way to restore. No tree.
  await page.goto(`/t/${mom}`);
  await expect(deletedForOwner(page)).toBeVisible();
  await expect(page.getByText(`You can restore it until ${until}; after that it’s deleted for good, photos and all.`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore the tree for Mom' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Your trees' })).toHaveAttribute('href', '/trees');
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page).toHaveTitle('For Mom');

  // 4. A visitor with the same link: the status only, nothing to do, no photos.
  await asVisitor(page);
  const res = await page.goto(`/t/${mom}`);
  expect(res?.status()).toBe(200);
  await expect(goneForVisitors(page)).toBeVisible();
  await expect(page.getByText('Its owner has taken it down.')).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Your trees' })).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Note 1|Mom/);
  await expect(page).toHaveTitle('No longer here · MinionAI Christmas Tree');

  // 5. Restore from the tree page: the owner now sees the tree itself.
  await signIn(page.context(), owner);
  await page.goto(`/t/${mom}`);
  await page.getByRole('button', { name: 'Restore the tree for Mom' }).click();
  await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible();
  await expect(deletedForOwner(page)).toHaveCount(0);
  expect(await deletedAt(mom)).toBeNull();

  // 6. And a visitor sees the tree again, photos and all.
  await asVisitor(page);
  const restored = await fetchRemoteTree(mom);
  expect(restored.photos).toHaveLength(3);
  await openTree(page, treeUrl(mom), restored);
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect(goneForVisitors(page)).toHaveCount(0);
});

test('a deleted tree keeps its place for 30 days, and restoring it from the list needs no room', async ({ page }) => {
  const { owner, slugs } = await ownerWithTrees(page, ['Mom', 'Lily', 'Sis']);
  await page.goto('/trees');
  const newTree = page.getByRole('button', { name: 'New tree' });
  const note = page.getByText('You can have up to 3 trees, and a deleted tree still takes a place for 30 days.');
  await expect(newTree).toBeDisabled();

  await row(page, 'Sis').getByRole('button', { name: 'Delete the tree for Sis' }).click();
  await page.getByRole('dialog', { name: 'Delete the tree for Sis' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row(page, 'Sis')).toContainText('Deleted · restorable until');

  // No room made: still 3, so New tree stays off and says why.
  await expect(newTree).toBeDisabled();
  await expect(note).toBeVisible();

  // Restoring adds no tree, so it needs no room.
  await row(page, 'Sis').getByRole('button', { name: 'Restore the tree for Sis' }).click();
  await expect(row(page, 'Sis').getByRole('link', { name: 'Open tree' })).toBeVisible();
  expect(await deletedAt(slugs[2])).toBeNull();
  expect((await ownedTrees(owner)).map((t) => t.name)).toEqual(['Mom', 'Lily', 'Sis']);
});

test('Delete permanently, from the delete box or on a deleted tree in the list, removes the tree and its photos at once and frees the place', async ({ page }) => {
  const { owner, trees, slugs } = await ownerWithTrees(page, ['Mom', 'Lily', 'Sis']);
  const [mom, lily] = trees;
  await insertPhotoRows(mom.id, 2);
  await deleteTreeAs(owner, lily.slug);
  await page.goto('/trees');
  const newTree = page.getByRole('button', { name: 'New tree' });
  await expect(newTree).toBeDisabled();

  // The delete box is the one confirmation: one click and it goes, no second box.
  await row(page, 'Mom').getByRole('button', { name: 'Delete the tree for Mom' }).click();
  await page.getByRole('dialog', { name: 'Delete the tree for Mom' }).getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row(page, 'Mom')).toHaveCount(0);
  // Its place is free at once.
  await expect(newTree).toBeEnabled();
  expect(await treeFiles(mom.id)).toEqual([]);
  expect(await photoRows(mom.id)).toEqual([]);

  // On a deleted tree in the list it asks first; cancelling changes nothing.
  await row(page, 'Lily').getByRole('button', { name: 'Delete the tree for Lily permanently' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete the tree for Lily permanently' });
  await expect(dialog).toContainText('Delete this tree for good?');
  await expect(dialog).toContainText('The tree for Lily, its photos and its notes are deleted right now and can’t be restored.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, 'Lily')).toContainText('Deleted · restorable until');
  await row(page, 'Lily').getByRole('button', { name: 'Delete the tree for Lily permanently' }).click();
  await dialog.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(row(page, 'Lily')).toHaveCount(0);
  expect((await ownedTrees(owner)).map((t) => t.name)).toEqual(['Sis']);

  // Anyone with the old link finds nothing.
  await asVisitor(page);
  expect((await page.goto(`/t/${slugs[0]}`))?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: "We couldn't find this tree" })).toBeVisible();
});

test('past the 30 days a deleted tree can no longer be restored', async ({ page }) => {
  const { owner, slugs } = await ownerWithTrees(page, ['Mom', 'Lily']);
  await deleteTreeAs(owner, slugs[1]);
  await backdateDeletion(slugs[1], 31);
  await page.goto('/trees');
  await expect(row(page, 'Lily')).toContainText('Deleted for good soon');
  await expect(row(page, 'Lily').getByRole('button', { name: /Restore/ })).toHaveCount(0);
  await page.goto(`/t/${slugs[1]}`);
  await expect(page.getByText('The tree for Lily was deleted more than 30 days ago and is being removed for good.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Restore/ })).toHaveCount(0);
});

test('someone else’s signed-in session gets no Restore on a deleted tree', async ({ page }) => {
  const { owner: first, slugs } = await ownerWithTrees(page, ['Mom']);
  await deleteTreeAs(first, slugs[0]);
  const stranger = await createTestOwner();
  try {
    await asVisitor(page);
    await signIn(page.context(), stranger);
    await page.goto(`/t/${slugs[0]}`);
    await expect(goneForVisitors(page)).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
  } finally {
    await deleteTestOwner(stranger);
  }
});
