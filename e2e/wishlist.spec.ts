import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { removeWishlistRows, testWishEmail, wishlistRows } from './support/wishlist';

/**
 * The wish list on the landing page. Rows written here are removed after each
 * test (by their unique e2e address). The landing page's demo photos are
 * answered locally, so Storage is never touched.
 */

const form = (page: Page) => page.getByRole('form', { name: 'Wish list' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Join the wish list' });
/** The button on the page that opens the form (the form's own submit button has the same name). */
const opener = (page: Page) => page.getByRole('button', { name: 'Join the wish list' }).first();
const submit = (page: Page) => form(page).getByRole('button', { name: 'Join the wish list' });
const thanks = (page: Page) => page.getByText("Thanks, you're on the list.");

let email: string;
test.beforeEach(() => {
  email = testWishEmail();
});
test.afterEach(async () => {
  await removeWishlistRows(email);
});

/** The landing page once its loading screen has gone (it gives up waiting after 15 s). */
async function openLanding(page: Page) {
  await serveStorageLocally(page, await fetchRemoteTree('demo'));
  await page.goto('/');
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden({ timeout: 30_000 });
}

/** The landing page with the wish list dialog open. */
async function openDialog(page: Page) {
  await openLanding(page);
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
}

async function fill(page: Page, address = email, country: string | null = 'FR') {
  await form(page).getByLabel('First name').fill('Ada');
  await form(page).getByLabel('Last name').fill('Lovelace');
  await form(page).getByLabel('Email').fill(address);
  if (country) await form(page).getByLabel('Country').selectOption(country);
}

test('the wish list is a sentence and a button; its dialog needs a country and thanks the visitor in place of the form', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => r.url().includes('join_wishlist') && calls.push(r.url()));
  await openLanding(page);
  // Above step 1, shown to everyone, not tied to a region or to signing in. No form until the button is pressed.
  const notice = page.getByText("This experience is only available in the US for now. If you'd like to try it outside of the US, join the wish list.");
  await notice.scrollIntoViewIfNeeded();
  await expect(notice).toBeVisible();
  const step1 = page.getByRole('heading', { name: 'Pick the photos' });
  expect((await notice.boundingBox())!.y).toBeLessThan((await step1.boundingBox())!.y);
  await expect(page.getByRole('button', { name: 'Continue with Google' }).first()).toBeVisible();
  await expect(form(page)).toBeHidden();

  await opener(page).click();
  await expect(dialog(page).getByLabel('First name')).toBeFocused();
  // The country starts on a placeholder, and the form will not go without one.
  const country = form(page).getByLabel('Country');
  await expect(country).toHaveValue('');
  await expect(country.locator('option:checked')).toHaveText('Select your country');
  await fill(page, email, null);
  await submit(page).click();
  await expect(country).toBeFocused();
  expect(calls).toEqual([]);

  await country.selectOption('FR');
  await submit(page).click();
  await expect(thanks(page)).toBeVisible();
  await expect(dialog(page)).toContainText("We'll email you once it is available where you live.");
  await expect(form(page)).toHaveCount(0);
  expect(await wishlistRows(email)).toEqual([{ first_name: 'Ada', last_name: 'Lovelace', email, country: 'FR' }]);
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();
});

test('the dialog holds the page still, closes with Esc or the backdrop, gives the focus back and keeps what was typed', async ({ page }) => {
  await openLanding(page);
  await opener(page).scrollIntoViewIfNeeded();
  const scrollY = () => page.evaluate(() => document.body.scrollTop || window.scrollY);
  const before = await scrollY();
  expect(before).toBeGreaterThan(0);

  // The page behind does not scroll.
  await opener(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.mouse.move(5, 5);
  await page.mouse.wheel(0, 600);
  await page.keyboard.press('PageDown');
  expect(await scrollY()).toBe(before);

  await form(page).getByLabel('First name').fill('Ada');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();

  // The backdrop is the part of the screen outside the box. What was typed is still there.
  await opener(page).click();
  await expect(form(page).getByLabel('First name')).toHaveValue('Ada');
  // A drag that starts in the box and ends on the backdrop does not close it; a click there does.
  const box = (await dialog(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await expect(dialog(page)).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();

  // Closed, the page scrolls again.
  await page.mouse.wheel(0, 300);
  await expect.poll(scrollY).toBeGreaterThan(before);
});

test('on a small screen the dialog fits, scrolls inside, and follows the height the keyboard leaves', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 280 });
  await openDialog(page);
  const box = (await dialog(page).boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(280);
  expect(box.width).toBeLessThanOrEqual(390);
  // Taller than the screen: the box scrolls rather than running off it.
  expect(await dialog(page).evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await submit(page).scrollIntoViewIfNeeded();
  await expect(submit(page)).toBeInViewport();
  // The keyboard takes the lower part of the screen: the box follows the height that is left.
  await page.evaluate(() => document.querySelector('dialog')!.style.setProperty('--visible-height', '200px'));
  expect((await dialog(page).boundingBox())!.height).toBeLessThanOrEqual(200);
  await form(page).getByLabel('Email').focus();
  await expect(form(page).getByLabel('Email')).toBeInViewport();
});

test('a filled honeypot shows the thanks and writes nothing', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('join_wishlist')) calls.push(r.url());
  });
  await openDialog(page);
  await fill(page);
  await form(page).locator('input[name="website"]').evaluate((el: HTMLInputElement) => {
    el.value = 'https://spam.example';
  });
  await submit(page).click();
  await expect(thanks(page)).toBeVisible();
  expect(calls).toEqual([]);
  expect(await wishlistRows(email)).toEqual([]);
});

test('a failed request or the database\'s throttle says to try again, never the code, and keeps what was typed', async ({ page }) => {
  // join_wishlist answers in turn: its two throttle codes, then no answer at all.
  const answers = ['wishlist_busy', 'wishlist_full', null];
  let answered = 0;
  await page.route('**/rpc/join_wishlist', (route) => {
    const message = answers[answered++];
    if (!message) return route.abort();
    return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message, details: null, hint: null }) });
  });
  await openDialog(page);
  await fill(page);
  const alert = form(page).getByRole('alert');
  for (const [i, message] of ['wishlist_busy', 'wishlist_full'].entries()) {
    await submit(page).click();
    await expect.poll(() => answered).toBe(i + 1);
    await expect(alert).toHaveText('That didn’t go through. Please try again in a minute.');
    await expect(form(page)).not.toContainText(message);
  }
  await submit(page).click();
  await expect(alert).toHaveText('That didn’t go through. Please try again.');
  await expect(form(page).getByLabel('Email')).toHaveValue(email);
  expect(await wishlistRows(email)).toEqual([]);
});
