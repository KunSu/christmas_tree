import { expect, test } from '@playwright/test';
import { composeBackText } from '../src/tree/backText';
import { minnieTree } from './fixtures/minnie';
import { openAnyPhoto, openTree, photoStatus, tapAt, waitForZoomedFrame } from './support/scene';
import { fixtureTreeUrl } from './support/urls';

/** Visitor behaviour on the family tree rendered from injected data. */
test.beforeEach(async ({ page }) => {
  await openTree(page, fixtureTreeUrl('minnie'), minnieTree);
});

test('tree loads with its photos; a photo zooms, flips to its message and closes on an outside tap', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Merry Christmas' })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();

  await openAnyPhoto(page);
  await expect(photoStatus(page)).toHaveText(/^Photo \d+ of 18$/);
  await waitForZoomedFrame(page);

  const { width, height } = page.viewportSize()!;
  // The zoomed photo sits in the middle of the screen; tapping it flips it.
  await tapAt(page, width / 2, height / 2);
  const backTexts = minnieTree.photos.map((p) => composeBackText(p.message, p.signature));
  await expect.poll(async () => backTexts.includes((await photoStatus(page).textContent()) ?? '')).toBe(true);
  const shown = (await photoStatus(page).textContent())!;
  const photo = minnieTree.photos.find((p) => composeBackText(p.message, p.signature) === shown)!;
  if (photo.signature) expect(shown.endsWith(`\n -- ${photo.signature}`)).toBe(true);

  // Tapping the back flips it to the front again.
  await waitForZoomedFrame(page);
  await tapAt(page, width / 2, height / 2);
  await expect(photoStatus(page)).toHaveText(/^Photo \d+ of 18$/);

  // Anywhere outside the photo closes it.
  await tapAt(page, 12, height / 2);
  await expect(photoStatus(page)).toHaveText('');
});

test('Memories scatters the tree and gathers it again', async ({ page }) => {
  const memories = page.getByRole('button', { name: 'Memories' });
  await expect(memories).toHaveAttribute('aria-pressed', 'false');
  await memories.click();
  await expect(memories).toHaveAttribute('aria-pressed', 'true');
  await memories.click();
  await expect(memories).toHaveAttribute('aria-pressed', 'false');
});

test('music button plays and pauses the music', async ({ page }) => {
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
