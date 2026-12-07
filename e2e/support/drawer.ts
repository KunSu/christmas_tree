import { expect, type Page } from '@playwright/test';
import { loadingScreen } from './scene';

/** The owner's edit panel on their own tree page. */
export const drawer = (page: Page) => page.getByRole('complementary', { name: 'Edit this tree' });

/** The drawer's way in: the tab on a computer, the sheet's button on a phone (one of them is shown). */
export const editButton = (page: Page) => drawer(page).getByRole('button', { name: 'Edit', exact: true });
export const hideButton = (page: Page) => drawer(page).getByRole('button', { name: 'Hide the edit panel' });

/** Open the owner's tree page, where the drawer starts closed, and open it with Edit. */
export async function openOwnTree(page: Page, slug: string) {
  await page.goto(`/t/${slug}`);
  await expect(loadingScreen(page)).toBeHidden();
  await expect(hideButton(page)).toHaveCount(0);
  await editButton(page).click();
  await expect(hideButton(page)).toBeVisible();
}
