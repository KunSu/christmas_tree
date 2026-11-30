import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { Tree } from '../../src/tree/types';
import { FIXTURE_PHOTO_PREFIX } from '../fixtures/minnie';

const FIXTURE_IMAGE = readFileSync(join(__dirname, '../fixtures/images/landscape.png'));

/**
 * Open a tree page and wait until a visitor can use it: the loading screen is
 * gone and every thumbnail of the tree has been downloaded.
 */
export async function openTree(page: Page, url: string, tree: Tree) {
  // Fixture trees use site paths, real trees absolute Storage URLs.
  // Fixture photo paths exist nowhere on the site: answer them with the generated test image.
  await page.route(`**${FIXTURE_PHOTO_PREFIX}*`, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: FIXTURE_IMAGE, headers: { 'access-control-allow-origin': '*' } }),
  );
  const pending = new Set(tree.photos.map((p) => new URL(p.thumbUrl, url).href));
  page.on('requestfinished', async (req) => {
    if (pending.has(req.url()) && (await req.response())?.ok()) pending.delete(req.url());
  });
  await page.goto(url);
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden({ timeout: 90_000 });
  await expect.poll(() => pending.size, { message: 'thumbnails still loading', timeout: 60_000 }).toBe(0);
}

/** Tap/click at a viewport point, the way a visitor would on this device. */
export async function tapAt(page: Page, x: number, y: number) {
  const hasTouch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Screen-reader status line describing the opened photo (empty when none). */
export const photoStatus = (page: Page) => page.getByRole('status');

/**
 * Photos hang at random spots, so scan the tree area until a tap opens one.
 * Returns once a photo is zoomed in.
 */
export async function openAnyPhoto(page: Page) {
  const { width, height } = page.viewportSize()!;
  // The tree fills roughly the middle of the screen on both layouts.
  const xs = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65].map((f) => Math.round(width * f));
  const ys = Array.from({ length: 14 }, (_, i) => Math.round(height * (0.35 + i * 0.035)));
  // Photos finish appearing a moment after their textures load; keep scanning until one opens.
  await expect(async () => {
    for (const y of ys) {
      for (const x of xs) {
        await tapAt(page, x, y);
        try {
          await expect(photoStatus(page)).toHaveText(/^Photo \d+ of \d+$/, { timeout: 300 });
          return;
        } catch {
          // Not a photo here.
        }
      }
    }
    throw new Error('no photo found on the tree');
  }).toPass({ timeout: 120_000 });
}

/**
 * Wait until the zoomed photo has finished flying to the centre (its frame's
 * lower edge stops moving) and return the frame colour just inside that edge.
 * Every photo keeps a frame margin under the picture, so walking up the centre
 * column from the bottom of the screen, the first solid bright run is the frame.
 */
export async function waitForZoomedFrame(page: Page) {
  let previous = -1;
  let colour = { r: 0, g: 0, b: 0, y: -1 };
  await expect
    .poll(async () => {
      colour = await sampleFrame(page);
      const settled = colour.y > 0 && colour.y === previous;
      previous = colour.y;
      return settled;
    }, { timeout: 30_000, intervals: [250] })
    .toBe(true);
  return colour;
}

async function sampleFrame(page: Page) {
  const png = (await page.screenshot()).toString('base64');
  const { width } = page.viewportSize()!;
  return page.evaluate(
    async ({ png, width }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const scale = img.width / width;
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const x = Math.round(img.width / 2);
      // Three columns 20 px apart: the frame is a wide band, tree lights and
      // snowflakes are not.
      const columns = [-20, 0, 20].map((dx) => ctx.getImageData(x + Math.round(dx * scale), 0, 1, img.height).data);
      const bright = (y: number) =>
        columns.every((c) => Math.min(c[y * 4], c[y * 4 + 1], c[y * 4 + 2]) > 200);
      const run = Math.round(6 * scale);
      for (let y = img.height - 1 - run; y > 0; y--) {
        let solid = true;
        for (let k = 0; k < run && solid; k++) solid = bright(y - k);
        if (solid) {
          const sy = y - Math.round(8 * scale);
          const [r, g, b] = ctx.getImageData(x, sy, 1, 1).data;
          return { r, g, b, y };
        }
      }
      return { r: 0, g: 0, b: 0, y: -1 };
    },
    { png, width },
  );
}

/** Colour of one viewport pixel as it is on screen (canvas included). */
export async function pixelAt(page: Page, x: number, y: number) {
  const png = (await page.screenshot()).toString('base64');
  const { width } = page.viewportSize()!;
  return page.evaluate(
    async ({ png, width, x, y }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const scale = img.width / width;
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const [r, g, b] = ctx.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data;
      return { r, g, b };
    },
    { png, width, x, y },
  );
}
