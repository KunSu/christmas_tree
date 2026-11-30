import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createTestOwner, createTrees, deleteTestOwner, ownedTrees, signIn, type TestOwner } from './support/auth';
import {
  download,
  insertPhotoRows,
  photoRows,
  removeOwnerFiles,
  serveAnyStorageLocally,
  treeFiles,
  treeIdOf,
  webpInfo,
} from './support/photos';
import { photoStatus, tapAt } from './support/scene';
import { fetchRemoteTree } from './support/supabase';
import { NEW_BASE_URL, treeUrl } from './support/urls';

/**
 * Tickets 06 and 07: the owner's drawer on their own tree page. Each test uses
 * a throwaway owner with one tree; real uploads use tiny generated pictures
 * (e2e/fixtures/images), and the owner, tree, rows and files are all deleted
 * afterwards. Storage public URLs are answered locally.
 */

const IMAGES = join(__dirname, 'fixtures/images');
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const image = (name: string) => join(IMAGES, name);

let owner: TestOwner | undefined;

test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

/** A signed-in owner with one tree "Mom", optionally `rows` photo rows put straight into the database. */
async function ownerTree(page: Page, { rows = 0, prefix = 'Row' as string | null } = {}) {
  owner = await createTestOwner();
  const [slug] = await createTrees(owner, ['Mom']);
  const treeId = await treeIdOf(slug);
  if (rows) await insertPhotoRows(treeId, rows, prefix);
  await signIn(page.context(), owner);
  await serveAnyStorageLocally(page);
  return { slug, treeId };
}

const drawer = (page: Page) => page.getByRole('complementary', { name: 'Edit this tree' });
const rows = (page: Page) => drawer(page).getByRole('list', { name: 'Photos in hanging order' }).getByRole('listitem');
const picker = (page: Page) => page.getByTestId('photo-picker');

async function openOwnTree(page: Page, slug: string) {
  await page.goto(`/t/${slug}`);
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden({ timeout: 90_000 });
  await expect(drawer(page)).toBeVisible();
}

const count = (page: Page, n: number) => expect(drawer(page).getByLabel(`${n} of 20 photos`)).toBeVisible();
const noteField = (page: Page) => drawer(page).getByRole('textbox', { name: /^Note/ });
const signatureField = (page: Page) => drawer(page).getByRole('textbox', { name: /^Signature/ });
const toast = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();

/** Hide the phone's bottom sheet so the whole tree is on screen (the computer drawer leaves it clear). */
async function clearViewOfTree(page: Page) {
  const hide = drawer(page).getByRole('button', { name: 'Hide the edit panel' });
  const viewport = page.viewportSize()!;
  if (viewport.width >= 768 || !(await hide.isVisible())) return;
  await hide.click();
  // The scene grows into the space the sheet leaves; scan only once it has.
  const scene = page.locator('[data-scene]');
  await expect.poll(async () => (await scene.boundingBox())!.height).toBeGreaterThan(viewport.height - 80);
  await page.waitForTimeout(500);
}

/** Tap across the tree (finely: photos are small) until a photo opens. Returns its number in hanging order. */
async function openAnyPhotoOnTree(page: Page): Promise<number> {
  const scene = page.locator('[data-scene]');
  const box = (await scene.count()) ? (await scene.boundingBox())! : { x: 0, y: 0, ...page.viewportSize()! };
  const xs = Array.from({ length: 17 }, (_, i) => Math.round(box.x + box.width * (0.3 + i * 0.025)));
  const ys = Array.from({ length: 27 }, (_, i) => Math.round(box.y + box.height * (0.25 + i * 0.025)));
  let opened = 0;
  await expect(async () => {
    for (const y of ys) {
      for (const x of xs) {
        await tapAt(page, x, y);
        const text = await photoStatus(page).textContent();
        const match = text?.match(/^Photo (\d+) of \d+$/);
        if (match) {
          opened = Number(match[1]);
          return;
        }
      }
    }
    throw new Error('no photo found on the tree');
  }).toPass({ timeout: 150_000 });
  return opened;
}

/** Flip the open photo (it flies to the centre of the scene) and return what its back says. */
async function flipOpenPhoto(page: Page) {
  const scene = page.locator('[data-scene]');
  const box = (await scene.count()) ? (await scene.boundingBox())! : { x: 0, y: 0, ...page.viewportSize()! };
  await page.waitForTimeout(1_200);
  await tapAt(page, box.x + box.width / 2, box.y + box.height / 2);
  await expect(photoStatus(page)).not.toHaveText(/^Photo \d+ of \d+$/);
  return photoStatus(page);
}

/** A second browser with the same device, nobody signed in. */
async function visitorPage(browser: Browser) {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
  const page = await context.newPage();
  await serveAnyStorageLocally(page);
  return page;
}

/** Drag a row's grip onto another row, with the mouse on a computer and a finger on a phone. */
async function dragRow(page: Page, from: number, to: number) {
  const grip = rows(page).nth(from).getByRole('button', { name: /^Move photo/ });
  const g = (await grip.boundingBox())!;
  const t = (await rows(page).nth(to).boundingBox())!;
  const start = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  // Past the middle of the target row, in the direction of travel.
  const endY = to > from ? t.y + t.height * 0.8 : t.y + t.height * 0.2;
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (!touch) {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(start.x, start.y + ((endY - start.y) * i) / 12);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(100);
    await page.mouse.up();
    return;
  }
  // Playwright's WebKit can tap but not move a finger, so the finger's
  // pointer events are sent as the browser would: pointerType "touch".
  await grip.evaluate(
    async (el, { start, endY }) => {
      const send = (type: string, y: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 11,
            pointerType: 'touch',
            isPrimary: true,
            clientX: start.x,
            clientY: y,
            button: 0,
            buttons: type === 'pointerup' ? 0 : 1,
            bubbles: true,
            cancelable: true,
            composed: true,
          }),
        );
      const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
      send('pointerdown', start.y);
      for (let i = 1; i <= 12; i++) {
        send('pointermove', start.y + ((endY - start.y) * i) / 12);
        await frame();
      }
      await frame();
      send('pointerup', endY);
    },
    { start, endY },
  );
}

/** Holds the first request matching `url` and `method` until `release()`; the rest go straight through. */
async function holdFirst(page: Page, url: string, method: string) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let held = false;
  await page.route(url, async (route) => {
    if (route.request().method() === method && !held) {
      held = true;
      await gate;
    }
    await route.fallback();
  });
  return { isHeld: () => held, release: () => release() };
}

/** Sends the first request matching `url` and `method` to the server, then drops its answer; the rest go straight through. */
async function loseFirstAnswer(page: Page, url: string, method: string) {
  let lost = false;
  await page.route(url, async (route) => {
    if (route.request().method() !== method || lost) return route.fallback();
    lost = true;
    await route.fetch();
    await route.abort('failed');
  });
  return { wasLost: () => lost, stop: () => page.unroute(url) };
}

/** Close the drawer and open it again (the tab on a computer, the sheet's button on a phone). */
async function reopenDrawer(page: Page) {
  await drawer(page).getByRole('button', { name: 'Hide the edit panel' }).click();
  const tab = drawer(page).locator('button[aria-label="Show the edit panel"]:not([aria-expanded])');
  if (await tab.isVisible()) await tab.click();
  else await drawer(page).getByRole('button', { name: 'Show the edit panel', expanded: false }).click();
  await expect(drawer(page).getByRole('button', { name: 'Hide the edit panel' })).toBeVisible();
}

const rowNotes = async (page: Page) => (await rows(page).allInnerTexts()).map((t) => t.match(/Row \d/)?.[0]);

test.describe('adding photos', () => {
  test('JPEG, PNG, WebP and HEIC go up as upright WebP files with no EXIF', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page);
    await openOwnTree(page, slug);
    await count(page, 0);
    await shot(page, 'empty-drawer');

    await picker(page).setInputFiles([image('rotated-exif6.jpg'), image('landscape.png'), image('landscape.webp'), image('landscape.heic')]);
    await count(page, 4);
    await expect(rows(page)).toHaveCount(4);
    await expect(drawer(page).getByRole('alert')).toHaveCount(0);
    await shot(page, 'four-added');

    const inDb = await photoRows(treeId);
    expect(inDb.map((r) => r.position)).toEqual([1, 2, 3, 4]);
    const files = await treeFiles(treeId);
    expect(files).toHaveLength(8);
    for (const f of files) expect(f.mimetype, f.name).toBe('image/webp');

    // Picked in this order; the EXIF-rotated JPEG is stored portrait.
    const expected = [
      { width: 64, height: 96 },
      { width: 96, height: 64 },
      { width: 96, height: 64 },
      { width: 96, height: 64 },
    ];
    for (const [i, row] of inDb.entries()) {
      for (const path of [row.full_path, row.thumb_path]) {
        expect(path.startsWith(`${treeId}/`)).toBe(true);
        const info = webpInfo(await download(path));
        expect({ width: info.width, height: info.height }, `photo ${i + 1} ${path}`).toEqual(expected[i]);
        expect(info.chunks, path).not.toContain('EXIF');
        expect(info.chunks, path).not.toContain('ICCP');
      }
    }
  });
});

test.describe('adding photos: limits and failures', () => {
  test('a photo over 10 MB is turned away with a sentence; the rest still go up', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page);
    await openOwnTree(page, slug);
    await picker(page).setInputFiles([
      { name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 0xff) },
      { name: 'landscape.png', mimeType: 'image/png', buffer: readFileSync(image('landscape.png')) },
    ]);
    await count(page, 1);
    await expect(drawer(page).getByRole('alert')).toHaveText('“huge.jpg” is over 10 MB. Pick a smaller photo.');
    await shot(page, 'too-large');
    expect(await treeFiles(treeId)).toHaveLength(2);
  });

  test('a full tree says so in words and offers no way to add more', async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 20 });
    await openOwnTree(page, slug);
    await count(page, 20);
    await expect(drawer(page).getByText('This tree holds 20 photos. Delete one to add another.')).toBeVisible();
    await expect(drawer(page).getByRole('button', { name: 'Tree is full' })).toBeDisabled();
    await expect(drawer(page)).not.toContainText(/tree_photo_limit|P0001/);
    await shot(page, 'full');
  });

  test('when the row cannot be written, the uploaded files are removed again', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page, { rows: 19 });
    await openOwnTree(page, slug);
    await count(page, 19);
    // The 20th photo arrives from elsewhere after the page loaded: the upload
    // still goes through, then the insert is refused (tree_photo_limit).
    await insertPhotoRows(treeId, 1, 'Late');
    await picker(page).setInputFiles(image('landscape.png'));
    await expect(drawer(page).getByRole('alert')).toHaveText('This tree is full: it holds 20 photos. Delete one to add another.');
    await expect(drawer(page)).not.toContainText(/tree_photo_limit|P0001/);
    await shot(page, 'insert-failed');
    expect(await photoRows(treeId)).toHaveLength(20);
    const rowFiles = (await photoRows(treeId)).flatMap((r) => [r.thumb_path, r.full_path]).sort();
    await expect
      .poll(async () => (await treeFiles(treeId)).map((f) => f.name).sort(), { message: 'no file without a row' })
      .toEqual(rowFiles);
  });

  test('files of a lost answer stay, until the drawer opens 10 minutes later and finds no row for them', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page);
    await openOwnTree(page, slug);
    const names = async () => (await treeFiles(treeId)).map((f) => f.name).sort();

    // The row goes in but its answer is lost: the photo looks failed, its files stay.
    const insert = await loseFirstAnswer(page, `${SUPABASE_URL}/rest/v1/photos?*`, 'POST');
    await picker(page).setInputFiles(image('landscape.png'));
    await expect(drawer(page).getByRole('alert')).toHaveText('Something went wrong. Check your connection and try again.');
    await insert.stop();
    expect(insert.wasLost()).toBe(true);
    const [row] = await photoRows(treeId);
    const kept = [row.thumb_path, row.full_path].sort();
    expect(await names()).toEqual(kept);

    // The thumbnail is stored but its answer is lost: the full file never goes up, and nothing is removed.
    const upload = await loseFirstAnswer(page, `${SUPABASE_URL}/storage/v1/object/christmas-tree/**`, 'POST');
    await picker(page).setInputFiles(image('landscape.webp'));
    await expect(drawer(page).getByRole('alert')).toHaveText('Something went wrong. Check your connection and try again.');
    await upload.stop();
    expect(upload.wasLost()).toBe(true);
    const all = await names();
    expect(all).toHaveLength(3);
    const orphan = all.find((n) => !kept.includes(n))!;
    expect(orphan).toMatch(/-thumb\.webp$/);
    expect(await photoRows(treeId)).toHaveLength(1);

    // Reopening now sweeps too, but every file is younger than 10 minutes.
    await reopenDrawer(page);
    await page.waitForTimeout(2_000);
    expect(await names()).toEqual(all);

    // 11 minutes on, by the page's clock: the file no row points at goes; the row's files stay.
    await page.clock.setFixedTime(Date.now() + 11 * 60_000);
    await reopenDrawer(page);
    await expect.poll(names, { message: 'the orphan is swept' }).toEqual(kept);
    await page.waitForTimeout(2_000);
    expect(await names()).toEqual(kept);
    expect(await photoRows(treeId)).toHaveLength(1);
  });
});

test.describe('writing on a photo', () => {
  test('the note counts as you type and names the characters it cannot use', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page, { rows: 1 });
    await openOwnTree(page, slug);
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    const save = drawer(page).getByRole('button', { name: 'Save', exact: true });

    await noteField(page).fill('Hi 😀 あ 한');
    await expect(drawer(page).getByText('8 / 80')).toBeVisible();
    await expect(drawer(page).getByText('Can’t use 😀 あ 한. Emoji, kana and hangul aren’t supported.')).toBeVisible();
    await expect(save).toBeDisabled();
    await shot(page, 'note-bad-characters');

    await noteField(page).fill('a'.repeat(81));
    await expect(drawer(page).getByText('81 / 80')).toBeVisible();
    await expect(drawer(page).getByText('1 character too many.')).toBeVisible();
    await expect(save).toBeDisabled();

    await noteField(page).fill('圣诞快乐, Mom!');
    await signatureField(page).fill('Kun');
    await expect(drawer(page).getByText(/Can’t use|too many/)).toHaveCount(0);
    // The back of the card, as visitors will read it.
    await drawer(page).getByRole('button', { name: 'Show the back of the card' }).click();
    await expect(drawer(page).locator('[data-card-back]')).toHaveText('圣诞快乐, Mom!\n -- Kun', { useInnerText: true });
    await page.waitForTimeout(800); // let the flip finish before the screenshot
    await shot(page, 'note-flipped');
    await save.click();
    await toast(page, 'Saved');
    expect((await photoRows(treeId))[0]).toMatchObject({ caption: '圣诞快乐, Mom!', signed_by: 'Kun' });

    // Emptied again: stored as null, not ''.
    await noteField(page).fill('');
    await signatureField(page).fill('');
    await save.click();
    await expect(save).toBeDisabled();
    await expect.poll(async () => (await photoRows(treeId))[0]).toMatchObject({ caption: null, signed_by: null });
  });

  test('words typed while a save is on its way stay in the box, unsaved', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page, { rows: 1 });
    await openOwnTree(page, slug);
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    const save = drawer(page).getByRole('button', { name: 'Save', exact: true });
    const write = await holdFirst(page, `${SUPABASE_URL}/rest/v1/photos?*`, 'PATCH');

    await noteField(page).fill('Merry');
    await save.click();
    await expect.poll(write.isHeld).toBe(true);
    await noteField(page).fill('Merry Christmas');
    write.release();
    await toast(page, 'Saved');
    await expect(noteField(page)).toHaveValue('Merry Christmas');
    await expect(drawer(page).getByText('Unsaved')).toBeVisible();
    expect((await photoRows(treeId))[0].caption).toBe('Merry');

    await save.click();
    await expect(drawer(page).getByText('Unsaved')).toHaveCount(0);
    await expect.poll(async () => (await photoRows(treeId))[0].caption).toBe('Merry Christmas');
  });

  test('emptying the note while its save is on its way keeps the empty note, unsaved', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page, { rows: 1, prefix: null });
    await openOwnTree(page, slug);
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    await expect(noteField(page)).toHaveValue('');
    const save = drawer(page).getByRole('button', { name: 'Save', exact: true });
    const write = await holdFirst(page, `${SUPABASE_URL}/rest/v1/photos?*`, 'PATCH');

    await noteField(page).fill('Merry');
    await save.click();
    await expect.poll(write.isHeld).toBe(true);
    // Back to the words the photo had before: still an edit, made after the save left.
    await noteField(page).fill('');
    await expect(drawer(page).getByText('Unsaved')).toBeVisible();
    write.release();
    await toast(page, 'Saved');
    expect((await photoRows(treeId))[0].caption).toBe('Merry');
    await expect(noteField(page)).toHaveValue('');
    await expect(drawer(page).getByText('Unsaved')).toBeVisible();
    await shot(page, 'emptied-while-saving');

    await save.click();
    await expect(drawer(page).getByText('Unsaved')).toHaveCount(0);
    await expect.poll(async () => (await photoRows(treeId))[0].caption).toBeNull();
  });

  test('a new note shows on the tree at once, and visitors read it too', async ({ page, browser }) => {
    const { slug } = await ownerTree(page, { rows: 6 });
    await openOwnTree(page, slug);
    // A note of its own on every photo, so whichever photo opens shows an edit.
    const note = (n: number) => `Merry Christmas, Mom! (${n})`;
    for (let n = 1; n <= 6; n++) {
      await drawer(page).getByRole('button', { name: `Edit photo ${n}` }).click();
      await noteField(page).fill(note(n));
      await signatureField(page).fill('Kun');
      await drawer(page).getByRole('button', { name: 'Save', exact: true }).click();
      await expect(rows(page).nth(n - 1)).toContainText(note(n));
      await expect(drawer(page).getByText('Unsaved')).toHaveCount(0);
    }

    // Same page, no reload: the photos on the tree already have the new backs.
    await clearViewOfTree(page);
    await shot(page, 'owner-tree-before');
    const n = await openAnyPhotoOnTree(page);
    await expect(await flipOpenPhoto(page)).toHaveText(`${note(n)} -- Kun`);
    await shot(page, 'owner-tree-flipped');

    const visitor = await visitorPage(browser);
    await visitor.goto(treeUrl(slug));
    await expect(visitor.getByText('Preparing for Christmas...')).toBeHidden({ timeout: 90_000 });
    await expect(drawer(visitor)).toHaveCount(0);
    await expect(visitor.getByRole('link', { name: 'Make your own tree' })).toBeVisible();
    const m = await openAnyPhotoOnTree(visitor);
    await expect(await flipOpenPhoto(visitor)).toHaveText(`${note(m)} -- Kun`);
    await shot(visitor, 'visitor-flipped');
    await visitor.context().close();
  });
});

test.describe('arranging the tree', () => {
  test('dragging a row moves the photo, in one write that survives a reload', async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 3 });
    await openOwnTree(page, slug);
    expect(await rowNotes(page)).toEqual(['Row 1', 'Row 2', 'Row 3']);

    await dragRow(page, 0, 2);
    await expect.poll(() => rowNotes(page)).toEqual(['Row 2', 'Row 3', 'Row 1']);
    await toast(page, 'Order saved');
    await shot(page, 'reordered');

    // What visitors get, and what the owner sees after a reload.
    expect((await fetchRemoteTree(slug)).photos.map((p) => p.message)).toEqual(['Row 2', 'Row 3', 'Row 1']);
    await openOwnTree(page, slug);
    expect(await rowNotes(page)).toEqual(['Row 2', 'Row 3', 'Row 1']);

    // And back up again.
    await dragRow(page, 2, 0);
    await expect.poll(() => rowNotes(page)).toEqual(['Row 1', 'Row 2', 'Row 3']);
    await toast(page, 'Order saved');
    await expect.poll(async () => (await fetchRemoteTree(slug)).photos.map((p) => p.message)).toEqual(['Row 1', 'Row 2', 'Row 3']);
  });

  test('dragging while photos are still going up keeps every photo, in the new order', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page, { rows: 3 });
    await openOwnTree(page, slug);
    // The first upload waits until the drag is done, so the reorder is queued behind it.
    const upload = await holdFirst(page, `${SUPABASE_URL}/storage/v1/object/christmas-tree/**`, 'POST');
    await picker(page).setInputFiles([image('landscape.png'), image('landscape.webp'), image('rotated-exif6.jpg')]);
    await expect.poll(upload.isHeld).toBe(true);

    await dragRow(page, 0, 2);
    await expect.poll(async () => (await rowNotes(page)).slice(0, 3)).toEqual(['Row 2', 'Row 3', 'Row 1']);
    upload.release();

    await count(page, 6);
    await expect(drawer(page).getByText('Hanging it…')).toHaveCount(0);
    await expect(drawer(page).getByRole('alert')).toHaveCount(0);
    const expected = ['Row 2', 'Row 3', 'Row 1', undefined, undefined, undefined];
    expect(await rowNotes(page)).toEqual(expected);
    await shot(page, 'reordered-while-uploading');
    await expect.poll(async () => (await photoRows(treeId)).map((r) => r.caption)).toEqual(['Row 2', 'Row 3', 'Row 1', null, null, null]);
    expect(await treeFiles(treeId)).toHaveLength(12); // 6 photos, 2 files each
    await openOwnTree(page, slug);
    expect(await rowNotes(page)).toEqual(expected);
  });

  test('deleting a photo asks first, then removes the row and both files', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page);
    await openOwnTree(page, slug);
    await picker(page).setInputFiles(image('landscape.png'));
    await count(page, 1);
    expect(await treeFiles(treeId)).toHaveLength(2);

    await drawer(page).getByRole('button', { name: 'Delete photo 1' }).click();
    await expect(drawer(page).getByText('Delete this photo?')).toBeVisible();
    await shot(page, 'delete-confirm');
    await drawer(page).getByRole('button', { name: 'Keep' }).click();
    await count(page, 1);

    await drawer(page).getByRole('button', { name: 'Delete photo 1' }).click();
    await drawer(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await toast(page, 'Photo deleted');
    await count(page, 0);
    expect(await photoRows(treeId)).toEqual([]);
    await expect.poll(() => treeFiles(treeId)).toEqual([]);
  });

  test('when the files cannot be removed, the owner is told and can try again', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page);
    await openOwnTree(page, slug);
    await picker(page).setInputFiles(image('landscape.png'));
    await count(page, 1);
    const removeUrl = `${SUPABASE_URL}/storage/v1/object/christmas-tree`;
    await page.route(removeUrl, (route) =>
      route.request().method() === 'DELETE'
        ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"statusCode":"503","error":"Unavailable","message":"Unavailable"}' })
        : route.fallback(),
    );

    await drawer(page).getByRole('button', { name: 'Delete photo 1' }).click();
    await drawer(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(drawer(page).getByText('The photo is off your tree, but its files weren’t removed from storage.')).toBeVisible();
    await count(page, 0);
    expect(await photoRows(treeId)).toEqual([]);
    expect(await treeFiles(treeId)).toHaveLength(2);
    await shot(page, 'files-left');

    await page.unroute(removeUrl);
    await drawer(page).getByRole('button', { name: 'Try removing the files again' }).click();
    await toast(page, 'Files removed');
    await expect(drawer(page).getByText('The photo is off your tree, but its files weren’t removed from storage.')).toHaveCount(0);
    await expect.poll(() => treeFiles(treeId)).toEqual([]);
  });

  test('the share link copies, and the name can be changed in place', async ({ page, context, browserName }) => {
    const { slug } = await ownerTree(page, { rows: 1 });
    await openOwnTree(page, slug);
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const copy = drawer(page).getByRole('button', { name: 'Copy the link to this tree' });
    await copy.click();
    await expect(copy).toHaveText('Copied');
    if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${NEW_BASE_URL}/t/${slug}`);

    const name = drawer(page).getByRole('textbox', { name: 'Who the tree is for' });
    await expect(name).toHaveValue('Mom');
    await name.fill('a'.repeat(31));
    await name.press('Enter');
    await expect(drawer(page).getByRole('alert')).toHaveText('Keep the name to 30 characters or fewer.');
    await name.fill('Grandma');
    await name.press('Enter');
    await toast(page, 'Saved');
    expect((await ownedTrees(owner!))[0].name).toBe('Grandma');
    await openOwnTree(page, slug);
    await expect(drawer(page).getByRole('textbox', { name: 'Who the tree is for' })).toHaveValue('Grandma');
  });

  test('the drawer ends with Collapse, which asks first and can be undone', async ({ page, browser }) => {
    const { slug } = await ownerTree(page, { rows: 1 });
    await openOwnTree(page, slug);
    await drawer(page).getByRole('button', { name: 'Collapse this tree' }).click();
    await expect(drawer(page).getByText('Collapse this tree?')).toBeVisible();
    await drawer(page).getByRole('button', { name: 'Collapse', exact: true }).click();
    await expect(drawer(page).getByText('Your tree is collapsed')).toBeVisible();
    await shot(page, 'collapsed');

    const visitor = await visitorPage(browser);
    await visitor.goto(treeUrl(slug));
    await expect(visitor.getByRole('heading', { name: 'This tree has been put away' })).toBeVisible();

    await drawer(page).getByRole('button', { name: 'Restore' }).click();
    await toast(page, 'Tree restored');
    await visitor.reload();
    await expect(visitor.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible({ timeout: 90_000 });
    await visitor.context().close();
  });
});
