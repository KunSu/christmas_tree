import { expect, test, type Page } from '@playwright/test';
import { composeBackText } from '../src/tree/backText';
import type { Tree } from '../src/tree/types';
import { minnieTree } from './fixtures/minnie';
import { openAnyPhoto, openTree, photoStatus, tapAt, waitForZoomedFrame } from './support/scene';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { fixtureTreeUrl, treeUrl } from './support/urls';

/**
 * Visitor behaviour, the same on every tree: the family tree from injected
 * fixture data, and the real minnie and rose trees read from Supabase
 * (their pictures answered locally).
 */
const targets: { name: string; url: string; tree: () => Promise<Tree>; remote: boolean }[] = [
  { name: 'fixture minnie', url: fixtureTreeUrl('minnie'), tree: async () => minnieTree, remote: false },
  { name: '/t/minnie', url: treeUrl('minnie'), tree: () => fetchRemoteTree('minnie'), remote: true },
  { name: '/t/rose', url: treeUrl('rose'), tree: () => fetchRemoteTree('rose'), remote: true },
];

for (const target of targets) {
  test.describe(target.name, () => {
    let tree: Tree;

    async function open(page: Page) {
      tree = await target.tree();
      if (target.remote) await serveStorageLocally(page, tree);
      await openTree(page, target.url, tree);
    }

    test('tree loads with its photos; a photo zooms, flips to its message and closes on an outside tap', async ({ page }) => {
      await open(page);
      await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible();
      await expect(page.locator('canvas')).toBeVisible();

      const count = tree.photos.length;
      await openAnyPhoto(page);
      await expect(photoStatus(page)).toHaveText(new RegExp(`^Photo \\d+ of ${count}$`));
      await waitForZoomedFrame(page);

      const { width, height } = page.viewportSize()!;
      // The zoomed photo sits in the middle of the screen; tapping it flips it.
      await tapAt(page, width / 2, height / 2);
      const backTexts = tree.photos.map((p) => composeBackText(p.message, p.signature));
      await expect.poll(async () => backTexts.includes((await photoStatus(page).textContent()) ?? '')).toBe(true);
      const shown = (await photoStatus(page).textContent())!;
      const photo = tree.photos.find((p) => composeBackText(p.message, p.signature) === shown)!;
      if (photo.signature) expect(shown.endsWith(`\n -- ${photo.signature}`)).toBe(true);

      // Tapping the back flips it to the front again.
      await waitForZoomedFrame(page);
      await tapAt(page, width / 2, height / 2);
      await expect(photoStatus(page)).toHaveText(new RegExp(`^Photo \\d+ of ${count}$`));

      // Anywhere outside the photo closes it.
      await tapAt(page, 12, height / 2);
      await expect(photoStatus(page)).toHaveText('');
    });

    test('Memories scatters the tree and gathers it again', async ({ page }) => {
      await open(page);
      const memories = page.getByRole('button', { name: 'Memories' });
      await expect(memories).toHaveAttribute('aria-pressed', 'false');
      await memories.click();
      await expect(memories).toHaveAttribute('aria-pressed', 'true');
      await memories.click();
      await expect(memories).toHaveAttribute('aria-pressed', 'false');
    });

    test('music button plays and pauses the music', async ({ page }) => {
      await open(page);
      const isPaused = () => page.locator('video').evaluate((v: HTMLVideoElement) => v.paused);
      const play = page.getByRole('button', { name: 'Play music' });
      const pause = page.getByRole('button', { name: 'Pause music' });

      await play.click();
      await expect(pause).toBeVisible();
      expect(await isPaused()).toBe(false);

      await pause.click();
      await expect(play).toBeVisible();
      expect(await isPaused()).toBe(true);
    });
  });
}
