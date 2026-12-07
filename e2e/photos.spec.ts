import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/test';
import { createTestOwner, createTrees, deleteTestOwner, lastRestoreDay, ownedTrees, signIn, type TestOwner } from './support/auth';
import { drawer, editButton, hideButton, openOwnTree } from './support/drawer';
import { download, insertPhotoRows, photoRows, putPlaceholderFiles, removeOwnerFiles, serveAnyStorageLocally, treeFiles, webpInfo } from './support/photos';
import { flipOpenPhoto, openAnyPhoto, photoStatus } from './support/scene';
import { fetchRemoteTree } from './support/supabase';
import { NEW_BASE_URL } from './support/urls';

/**
 * Tickets 06 and 07: the owner's drawer on their own tree page. Each test uses
 * a throwaway owner with one tree; real uploads use tiny generated pictures
 * (e2e/fixtures/images), and the owner, tree, rows and files are all deleted
 * afterwards. Storage public URLs are answered locally.
 */

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const image = (name: string) => join(__dirname, 'fixtures/images', name);

let owner: TestOwner | undefined;

test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

/** A signed-in owner with one tree "Mom", optionally `rows` photo rows put straight into the database. */
async function ownerTree(page: Page, { rows = 0, prefix = 'Row' as string | null } = {}) {
  owner = await createTestOwner();
  const [{ slug, id: treeId }] = await createTrees(owner, ['Mom']);
  if (rows) await insertPhotoRows(treeId, rows, prefix);
  await signIn(page.context(), owner);
  await serveAnyStorageLocally(page);
  return { slug, treeId };
}

const rows = (page: Page) => drawer(page).getByRole('list', { name: 'Photos in hanging order' }).getByRole('listitem');
const picker = (page: Page) => page.getByTestId('photo-picker');
const count = (page: Page, n: number) => expect(drawer(page).getByLabel(`${n} of 20 photos`)).toBeVisible();
const noteField = (page: Page) => drawer(page).getByRole('textbox', { name: /^Note/ });
const signatureField = (page: Page) => drawer(page).getByRole('textbox', { name: /^Signature/ });
const saveButton = (page: Page) => drawer(page).getByRole('button', { name: 'Save', exact: true });
const toast = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();
const rowNotes = async (page: Page) => (await rows(page).allInnerTexts()).map((t) => t.match(/Row \d/)?.[0]);

/** Close the drawer and open it again with Edit. */
async function reopenDrawer(page: Page) {
  await hideButton(page).click();
  await editButton(page).click();
  await expect(hideButton(page)).toBeVisible();
}

/** Drag a row's grip onto another row, with the mouse on a computer and a finger on a phone. */
async function dragRow(page: Page, from: number, to: number) {
  const grip = rows(page).nth(from).getByRole('button', { name: /^Move photo/ });
  const g = (await grip.boundingBox())!;
  const t = (await rows(page).nth(to).boundingBox())!;
  const start = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  // Past the middle of the target row, in the direction of travel.
  const endY = to > from ? t.y + t.height * 0.8 : t.y + t.height * 0.2;
  if (!(await page.evaluate(() => navigator.maxTouchPoints > 0))) {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, endY, { steps: 12 });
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

test.describe('opening the drawer', () => {
  test('the tree opens with the drawer closed; Edit opens it, whole and on screen', { tag: '@iphone' }, async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 2 });
    await page.goto(`/t/${slug}`);
    await expect(page).toHaveTitle('For Mom');

    const edit = editButton(page);
    await expect(edit).toBeInViewport({ ratio: 1 });
    await expect(edit).toHaveAttribute('aria-expanded', 'false');
    await expect(hideButton(page)).toHaveCount(0);
    await expect(rows(page).first()).not.toBeInViewport();

    const box = (await edit.boundingBox())!;
    const label = (await edit.getByText('Edit', { exact: true }).boundingBox())!;
    const viewport = page.viewportSize()!;
    // The label sits inside the button, not spilling out of it.
    expect(label.x).toBeGreaterThanOrEqual(box.x);
    expect(label.y).toBeGreaterThanOrEqual(box.y);
    expect(label.x + label.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
    expect(label.y + label.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
    if (viewport.width >= 768) {
      // Computer: a tab on the right edge, taller than wide, with the word set vertically.
      expect(Math.round(box.x + box.width)).toBe(viewport.width);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThan(box.width * 1.5);
      expect(label.height).toBeGreaterThan(label.width);
    } else {
      // Phone: a pill in the closed sheet's header, big enough for a thumb.
      expect(box.height).toBeGreaterThanOrEqual(40);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    }

    await edit.click();
    await expect(hideButton(page)).toBeVisible();
    await expect(rows(page).first()).toBeInViewport();
    await expect(editButton(page)).toBeHidden();

    await hideButton(page).click();
    await expect(editButton(page)).toBeInViewport({ ratio: 1 });
  });
});

test.describe('adding photos', () => {
  test('JPEG, PNG, WebP and HEIC go up as upright WebP files with no EXIF', { tag: '@iphone' }, async ({ page }) => {
    const { slug, treeId } = await ownerTree(page);
    await openOwnTree(page, slug);
    await count(page, 0);

    await picker(page).setInputFiles([image('rotated-exif6.jpg'), image('landscape.png'), image('landscape.webp'), image('landscape.heic')]);
    await count(page, 4);
    await expect(rows(page)).toHaveCount(4);
    await expect(drawer(page).getByRole('alert')).toHaveCount(0);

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
    const paths = inDb.flatMap((row, i) => [row.full_path, row.thumb_path].map((path) => ({ path, size: expected[i] })));
    for (const { path } of paths) expect(path.startsWith(`${treeId}/`)).toBe(true);
    const infos = await Promise.all(paths.map(async ({ path }) => webpInfo(await download(path))));
    for (const [i, info] of infos.entries()) {
      expect({ width: info.width, height: info.height }, paths[i].path).toEqual(paths[i].size);
      expect(info.chunks, paths[i].path).not.toContain('EXIF');
      expect(info.chunks, paths[i].path).not.toContain('ICCP');
    }
  });

  test('a photo over 10 MB is turned away with a sentence; the rest still go up', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page);
    await openOwnTree(page, slug);
    await picker(page).setInputFiles([
      { name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 0xff) },
      { name: 'landscape.png', mimeType: 'image/png', buffer: readFileSync(image('landscape.png')) },
    ]);
    await count(page, 1);
    await expect(drawer(page).getByRole('alert')).toHaveText('“huge.jpg” is over 10 MB. Pick a smaller photo.');
    expect(await treeFiles(treeId)).toHaveLength(2);
  });

  test('a full tree says so in words and offers no way to add more', async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 20 });
    await openOwnTree(page, slug);
    await count(page, 20);
    await expect(drawer(page).getByText('This tree holds 20 photos. Delete one to add another.')).toBeVisible();
    await expect(drawer(page).getByRole('button', { name: 'Tree is full' })).toBeDisabled();
    await expect(drawer(page)).not.toContainText(/tree_photo_limit|P0001/);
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
    const rowFiles = (await photoRows(treeId)).flatMap((r) => [r.thumb_path, r.full_path]).sort();
    expect(rowFiles).toHaveLength(40);
    await expect
      .poll(async () => (await treeFiles(treeId)).map((f) => f.name).sort(), { message: 'no file without a row' })
      .toEqual(rowFiles);
  });

  test('a file no row points at (a lost answer) is swept once it is 10 minutes old, when the drawer opens', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page, { rows: 1 });
    const [row] = await photoRows(treeId);
    const orphan = `${treeId}/${crypto.randomUUID()}-thumb.webp`;
    await putPlaceholderFiles([orphan]);
    const storageCalls: string[] = [];
    page.on('requestfinished', (r) => {
      if (r.url().startsWith(`${SUPABASE_URL}/storage/v1/object/list/`)) storageCalls.push('list');
      else if (r.method() === 'DELETE' && r.url().startsWith(`${SUPABASE_URL}/storage/v1/object/`)) storageCalls.push(`remove ${r.postData()}`);
    });

    // Opening the drawer sweeps, but every file is younger than 10 minutes.
    await openOwnTree(page, slug);
    await expect.poll(() => storageCalls).toEqual(['list']);

    // 11 minutes on, by the page's clock, the next opening removes that file alone.
    await page.clock.setFixedTime(Date.now() + 11 * 60_000);
    await reopenDrawer(page);
    await expect.poll(() => storageCalls.length).toBe(3);
    // One sweep at a time: had the first sweep removed anything, it would come before the second list.
    expect(storageCalls[1]).toBe('list');
    expect(storageCalls[2]).toContain(orphan);
    expect(storageCalls[2]).not.toContain(row.thumb_path);
    expect((await treeFiles(treeId)).map((f) => f.name).sort()).toEqual([row.thumb_path, row.full_path].sort());
  });
});

test.describe('writing on a photo', () => {
  test('the note counts as you type and names the characters it cannot use', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page, { rows: 1 });
    await openOwnTree(page, slug);
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();

    await noteField(page).fill('Hi 😀 あ 한');
    await expect(drawer(page).getByText('8 / 80')).toBeVisible();
    await expect(drawer(page).getByText('Can’t use 😀 あ 한. Emoji, kana and hangul aren’t supported.')).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();

    await noteField(page).fill('a'.repeat(81));
    await expect(drawer(page).getByText('81 / 80')).toBeVisible();
    await expect(drawer(page).getByText('1 character too many.')).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();

    await noteField(page).fill('圣诞快乐, Mom!');
    await signatureField(page).fill('Kun');
    await expect(drawer(page).getByText(/Can’t use|too many/)).toHaveCount(0);
    // The back of the card, as visitors will read it.
    await drawer(page).getByRole('button', { name: 'Show the back of the card' }).click();
    await expect(drawer(page).locator('[data-card-back]')).toHaveText('圣诞快乐, Mom!\n -- Kun', { useInnerText: true });
    await saveButton(page).click();
    await toast(page, 'Saved');
    // Saved, the editor folds away.
    await expect(noteField(page)).toHaveCount(0);
    expect((await photoRows(treeId))[0]).toMatchObject({ caption: '圣诞快乐, Mom!', signed_by: 'Kun' });

    // Emptied again: stored as null, not ''.
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    await noteField(page).fill('');
    await signatureField(page).fill('');
    await saveButton(page).click();
    await expect(noteField(page)).toHaveCount(0);
    await expect.poll(async () => (await photoRows(treeId))[0]).toMatchObject({ caption: null, signed_by: null });
  });

  test('a new photo with no note saves as it is, and Discard is there whenever the editor is', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page);
    await openOwnTree(page, slug);
    const patches: string[] = [];
    page.on('request', (r) => r.method() === 'PATCH' && r.url().includes('/rest/v1/photos') && patches.push(r.url()));
    await picker(page).setInputFiles(image('landscape.png'));
    await count(page, 1);

    // The photo just added opens in the editor, nothing written on it yet.
    const discard = drawer(page).getByRole('button', { name: 'Discard', exact: true });
    await expect(noteField(page)).toHaveValue('');
    await expect(saveButton(page)).toBeEnabled();
    await expect(discard).toBeEnabled();
    await saveButton(page).click();
    await toast(page, 'Saved');
    await expect(noteField(page)).toHaveCount(0);
    expect((await photoRows(treeId))[0]).toMatchObject({ caption: null, signed_by: null });
    // The photo already went up with no note: nothing more to write.
    expect(patches).toEqual([]);

    // Discard with nothing changed: the editor just folds away.
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    await expect(discard).toBeEnabled();
    await discard.click();
    await expect(noteField(page)).toHaveCount(0);

    // Discard after typing: the words go, nothing is written.
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    await noteField(page).fill('Oops');
    await discard.click();
    await expect(noteField(page)).toHaveCount(0);
    await expect(rows(page).first()).not.toContainText('not saved');
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    await expect(noteField(page)).toHaveValue('');

    // Words the database would refuse still hold Save back; Discard stays.
    await noteField(page).fill('😀');
    await expect(saveButton(page)).toBeDisabled();
    await expect(discard).toBeEnabled();
    await discard.click();
    await expect(noteField(page)).toHaveCount(0);
    expect(patches).toEqual([]);
    expect((await photoRows(treeId))[0].caption).toBeNull();
  });

  test('while a save is on its way Discard is off, and an edit made then stays in the box, unsaved, even one back to the saved words', async ({ page }) => {
    const { slug, treeId } = await ownerTree(page, { rows: 1, prefix: null });
    await openOwnTree(page, slug);
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    const caption = async () => (await photoRows(treeId))[0].caption;

    // More words typed while "Merry" is being saved.
    const discard = drawer(page).getByRole('button', { name: 'Discard', exact: true });
    let write = await holdFirst(page, `${SUPABASE_URL}/rest/v1/photos?*`, 'PATCH');
    await noteField(page).fill('Merry');
    await saveButton(page).click();
    await expect.poll(write.isHeld).toBe(true);
    // While the save is on its way, Discard cannot be pressed.
    await expect(discard).toBeDisabled();
    await noteField(page).fill('Merry Christmas');
    write.release();
    await toast(page, 'Saved');
    await expect(discard).toBeEnabled();
    await expect(noteField(page)).toHaveValue('Merry Christmas');
    await expect(drawer(page).getByText('Unsaved')).toBeVisible();
    expect(await caption()).toBe('Merry');
    await saveButton(page).click();
    await expect(drawer(page).getByText('Unsaved')).toHaveCount(0);
    await expect.poll(caption).toBe('Merry Christmas');

    // Back to the words it had before ("Merry Christmas") while "Merry" is being saved: still an edit.
    await expect(noteField(page)).toHaveCount(0);
    await drawer(page).getByRole('button', { name: 'Edit photo 1' }).click();
    write = await holdFirst(page, `${SUPABASE_URL}/rest/v1/photos?*`, 'PATCH');
    await noteField(page).fill('Merry');
    await saveButton(page).click();
    await expect.poll(write.isHeld).toBe(true);
    await noteField(page).fill('Merry Christmas');
    await expect(drawer(page).getByText('Unsaved')).toBeVisible();
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().startsWith(`${SUPABASE_URL}/rest/v1/photos`));
    write.release();
    await saved;
    expect(await caption()).toBe('Merry');
    await expect(noteField(page)).toHaveValue('Merry Christmas');
    await expect(drawer(page).getByText('Unsaved')).toBeVisible();
    await saveButton(page).click();
    await expect(drawer(page).getByText('Unsaved')).toHaveCount(0);
    await expect.poll(caption).toBe('Merry Christmas');
  });

  test('a new note shows on the tree at once, and visitors get it too', async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 6 });
    await openOwnTree(page, slug);
    // A note of its own on every photo, so whichever photo opens shows an edit.
    const note = (n: number) => `Merry Christmas, Mom! (${n})`;
    for (let n = 1; n <= 6; n++) {
      await drawer(page).getByRole('button', { name: `Edit photo ${n}` }).click();
      await noteField(page).fill(note(n));
      await signatureField(page).fill('Kun');
      await saveButton(page).click();
      await expect(rows(page).nth(n - 1)).toContainText(note(n));
      await expect(drawer(page).getByText('Unsaved')).toHaveCount(0);
    }

    // Same page, no reload: the photos on the tree already have the new backs.
    const n = await openAnyPhoto(page);
    await flipOpenPhoto(page);
    await expect(photoStatus(page)).toHaveText(`${note(n)} -- Kun`);

    // Visitors' pages read the tree through get_tree, as here.
    const forVisitors = await fetchRemoteTree(slug);
    expect(forVisitors.photos.map((p) => [p.message, p.signature])).toEqual([1, 2, 3, 4, 5, 6].map((i) => [note(i), 'Kun']));
  });
});

test.describe('arranging the tree', () => {
  test('dragging a row moves the photo, in one write that survives a reload', { tag: '@iphone' }, async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 3 });
    await openOwnTree(page, slug);
    expect(await rowNotes(page)).toEqual(['Row 1', 'Row 2', 'Row 3']);

    await dragRow(page, 0, 2);
    await expect.poll(() => rowNotes(page)).toEqual(['Row 2', 'Row 3', 'Row 1']);
    await toast(page, 'Order saved');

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
    await drawer(page).getByRole('button', { name: 'Keep' }).click();
    await count(page, 1);

    await drawer(page).getByRole('button', { name: 'Delete photo 1' }).click();
    await drawer(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await toast(page, 'Photo deleted');
    await count(page, 0);
    expect(await photoRows(treeId)).toEqual([]);
    await expect.poll(() => treeFiles(treeId)).toEqual([]);
  });

  test('the share link copies, and the name can be changed in place', async ({ page, context }) => {
    const { slug } = await ownerTree(page, { rows: 1 });
    await openOwnTree(page, slug);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const copy = drawer(page).getByRole('button', { name: 'Copy the link to this tree' });
    await copy.click();
    await expect(copy).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${NEW_BASE_URL}/t/${slug}`);

    const name = drawer(page).getByRole('textbox', { name: 'Who the tree is for' });
    await expect(name).toHaveValue('Mom');
    await name.fill('Grandma');
    await name.press('Enter');
    await toast(page, 'Saved');
    expect((await ownedTrees(owner!))[0].name).toBe('Grandma');
    await openOwnTree(page, slug);
    await expect(drawer(page).getByRole('textbox', { name: 'Who the tree is for' })).toHaveValue('Grandma');
  });

  test('the drawer ends with Delete this tree, which asks first, keeps the tree 30 days and can be undone', async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 1 });
    await openOwnTree(page, slug);
    await expect(drawer(page)).not.toContainText(/collaps/i);
    await drawer(page).getByRole('button', { name: 'Delete this tree' }).click();
    await expect(drawer(page).getByText('Delete this tree?')).toBeVisible();
    await expect(drawer(page)).toContainText('Delete keeps the tree for 30 days, so you can restore it until then; Delete permanently deletes it right now, photos and all, and it can’t be restored. A deleted tree still takes one of your 3 places for 30 days.');
    await expect(drawer(page).getByRole('button', { name: 'Delete permanently' })).toBeVisible();
    await drawer(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await toast(page, 'Tree deleted');
    await expect(drawer(page).getByText('You deleted this tree')).toBeVisible();
    await expect(drawer(page)).toContainText(`You can restore it until ${await lastRestoreDay(owner!, slug)}; after that it’s deleted for good.`);

    await drawer(page).getByRole('button', { name: 'Restore' }).click();
    await toast(page, 'Tree restored');
    await expect(drawer(page).getByRole('button', { name: 'Delete this tree' })).toBeVisible();
    expect((await fetchRemoteTree(slug)).photos).toHaveLength(1);
  });
});

test.describe('the tree follows the drawer', () => {
  /** The scene reports what it is doing on the <canvas> (see SceneProbe): read it, no pixels. */
  const scene = (page: Page) => page.locator('canvas');
  const rowIds = (page: Page) => rows(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-row')!));
  const cameraDistance = async (page: Page) => Number(await scene(page).getAttribute('data-camera-distance'));
  /** The heading and the Memories button step aside as one inert block (no Tab, no tap), not just hidden from view. */
  const headingInert = (page: Page) => page.getByText('Merry Christmas').evaluate((el) => !!el.closest('[inert]'));

  test('opening a photo in the drawer turns it to the camera, larger and framed in gold', async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 6 });
    await openOwnTree(page, slug);
    await expect(scene(page)).toHaveAttribute('data-focused-photo', '');

    for (const n of [4, 2]) {
      await drawer(page).getByRole('button', { name: `Edit photo ${n}` }).click();
      await expect(scene(page)).toHaveAttribute('data-focused-photo', String(n));
    }
    // Folding it away lets the photo go back to being one of many.
    await drawer(page).getByRole('button', { name: 'Edit photo 2' }).click();
    await expect(scene(page)).toHaveAttribute('data-focused-photo', '');
    // A computer has room beside the drawer: its camera stays where it was.
    expect(await cameraDistance(page)).toBe(30);
  });

  test('moving a photo in the drawer glides both photos to their new spots on the tree', async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 4 });
    await openOwnTree(page, slug);
    const before = await rowIds(page);
    await expect(scene(page)).toHaveAttribute('data-photo-slots', before.join(','));
    await expect(scene(page)).toHaveAttribute('data-photos-moving', '0');

    // Count every photo seen on its way, from before the move: a jump would show none.
    await scene(page).evaluate((canvas) => {
      const w = window as unknown as { maxMoving: number };
      w.maxMoving = 0;
      new MutationObserver(() => {
        w.maxMoving = Math.max(w.maxMoving, Number(canvas.getAttribute('data-photos-moving')));
      }).observe(canvas, { attributes: true, attributeFilter: ['data-photos-moving'] });
    });
    await rows(page).nth(0).getByRole('button', { name: /^Move photo/ }).press('ArrowDown');
    await toast(page, 'Order saved');
    const after = await rowIds(page);
    expect(after).toEqual([before[1], before[0], before[2], before[3]]);

    await expect(scene(page)).toHaveAttribute('data-photo-slots', after.join(','));
    await expect(scene(page)).toHaveAttribute('data-photos-moving', '0');
    expect(await page.evaluate(() => (window as unknown as { maxMoving: number }).maxMoving)).toBe(2);
  });

  test('on a phone the camera comes closer while the drawer is open, then goes back', { tag: '@iphone' }, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a phone only: on a computer the drawer sits beside the tree');
    const { slug } = await ownerTree(page, { rows: 3 });
    await page.goto(`/t/${slug}`);
    await expect(editButton(page)).toBeVisible();
    await expect.poll(() => cameraDistance(page)).toBe(30);

    await editButton(page).click();
    // The whole tree fills what the drawer leaves of the screen, and the heading steps aside for it.
    await expect.poll(() => cameraDistance(page)).toBeLessThan(17);
    await expect.poll(() => headingInert(page)).toBe(true);
    // A photo open in the drawer: closer still, at its height, turned to the camera.
    await drawer(page).getByRole('button', { name: 'Edit photo 2' }).click();
    await expect.poll(() => cameraDistance(page)).toBe(10);
    await expect(scene(page)).toHaveAttribute('data-focused-photo', '2');

    await hideButton(page).click();
    await expect.poll(() => cameraDistance(page)).toBe(30);
    await expect(scene(page)).toHaveAttribute('data-focused-photo', '');
    await expect.poll(() => headingInert(page)).toBe(false);
  });

  test('on a phone the owner\'s own zoom stops the camera moving, and closing the drawer still goes back to where it was', { tag: '@iphone' }, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a phone only: on a computer the camera stays where it was');
    const { slug } = await ownerTree(page, { rows: 3 });
    await page.goto(`/t/${slug}`);
    await expect.poll(() => cameraDistance(page)).toBe(30);
    await editButton(page).click();
    // The heading and its Memories button are out of reach (not just out of sight) while the drawer is open.
    expect(await headingInert(page)).toBe(true);
    await drawer(page).getByRole('button', { name: 'Edit photo 2' }).click();

    // The owner zooms out by hand while the camera is still on its way to the photo (a wheel turn on the
    // scene, which OrbitControls takes as the start of a zoom).
    await scene(page).evaluate((canvas) => {
      for (let i = 0; i < 5; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    });
    let previous = -1;
    await expect.poll(async () => {
      const now = await cameraDistance(page);
      const settled = now === previous;
      previous = now;
      return settled;
    }, { intervals: [250] }).toBe(true);
    // Not pulled back to 10 by the close-up.
    expect(previous).toBeGreaterThan(12);

    await hideButton(page).click();
    await expect.poll(() => cameraDistance(page)).toBe(30);
    expect(await headingInert(page)).toBe(false);
  });

  test('a photo opened in the drawer is found on the tree even after Memories scattered the photos', async ({ page }) => {
    const { slug } = await ownerTree(page, { rows: 6 });
    await openOwnTree(page, slug);
    const memories = page.getByRole('button', { name: 'Memories' });
    await memories.click();
    await expect(memories).toHaveAttribute('aria-pressed', 'true');

    await drawer(page).getByRole('button', { name: 'Edit photo 3' }).click();
    await expect(memories).toHaveAttribute('aria-pressed', 'false');
    await expect(scene(page)).toHaveAttribute('data-focused-photo', '3');
    await expect(scene(page)).toHaveAttribute('data-photos-moving', '0');
  });
});
