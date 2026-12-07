import { expect, type Locator, type Page } from '@playwright/test';
import type { Tree } from '../../src/tree/types';

/** Gone once the scene's assets have loaded. */
export const loadingScreen = (page: Page) => page.getByText('Preparing for Christmas...');

/**
 * Open a tree page and wait until a visitor can use it: the loading screen is
 * gone and every thumbnail of the tree has been downloaded.
 */
export async function openTree(page: Page, url: string, tree: Tree) {
  const pending = new Set(tree.photos.map((p) => p.thumbUrl));
  page.on('requestfinished', async (req) => {
    if (pending.has(req.url()) && (await req.response())?.ok()) pending.delete(req.url());
  });
  await page.goto(url);
  await expect(loadingScreen(page)).toBeHidden();
  await expect.poll(() => pending.size, { message: 'thumbnails still loading' }).toBe(0);
}

/** Tap/click at a viewport point, the way a visitor would on this device. */
export async function tapAt(page: Page, x: number, y: number) {
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Screen-reader status line describing the opened photo (empty when none). */
export const photoStatus = (page: Page) => page.getByRole('status');
const PHOTO_FRONT = /^Photo (\d+) of (\d+)$/;

/** The 3D scene's box: the owner's page leaves room for the drawer, a visitor's tree is the whole screen. */
async function sceneBox(page: Page) {
  const scene = page.locator('[data-scene]');
  return (await scene.count()) ? (await scene.boundingBox())! : { x: 0, y: 0, ...page.viewportSize()! };
}

/**
 * Photos hang at random spots, so tap across the tree until one opens and
 * return its number in hanging order. The status line changes in the same
 * event as the tap, so each miss costs one tap.
 */
export async function openAnyPhoto(page: Page): Promise<number> {
  const box = await sceneBox(page);
  const xs = Array.from({ length: 17 }, (_, i) => Math.round(box.x + box.width * (0.3 + i * 0.025)));
  const ys = Array.from({ length: 23 }, (_, i) => Math.round(box.y + box.height * (0.3 + i * 0.025)));
  let opened = 0;
  // Photos finish appearing a moment after their textures load; keep scanning until one opens.
  await expect(async () => {
    for (const y of ys) {
      for (const x of xs) {
        await tapAt(page, x, y);
        const match = (await photoStatus(page).textContent())?.match(PHOTO_FRONT);
        if (match) {
          opened = Number(match[1]);
          return;
        }
      }
    }
    throw new Error('no photo found on the tree');
  }).toPass();
  return opened;
}

/**
 * Wait until the open photo has finished flying to the centre of the scene
 * (its frame's lower edge stops moving) and return the frame colour just
 * inside that edge. Every photo keeps a frame margin under the picture, so
 * walking up the centre column from the bottom, the first solid bright run is
 * the frame.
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
    }, { intervals: [250] })
    .toBe(true);
  return colour;
}

/** Tap the open photo (centre of the scene) once it has settled; it turns over. */
export async function flipOpenPhoto(page: Page) {
  await waitForZoomedFrame(page);
  const box = await sceneBox(page);
  await tapAt(page, box.x + box.width / 2, box.y + box.height / 2);
}

/** A screenshot for the page to decode (a canvas reads the PNG), with the viewport width to scale by. */
async function screenshotPixels(page: Page) {
  return { png: (await page.screenshot()).toString('base64'), width: page.viewportSize()!.width };
}

async function sampleFrame(page: Page) {
  const box = await sceneBox(page);
  return page.evaluate(
    async ({ png, width, centreX }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const scale = img.width / width;
      const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const x = Math.round(centreX * scale);
      // Three columns 20 px apart: the frame is a wide band, tree lights and snowflakes are not.
      const columns = [-20, 0, 20].map((dx) => ctx.getImageData(x + Math.round(dx * scale), 0, 1, img.height).data);
      const bright = (y: number) => columns.every((c) => Math.min(c[y * 4], c[y * 4 + 1], c[y * 4 + 2]) > 200);
      const run = Math.round(6 * scale);
      for (let y = img.height - 1 - run; y > 0; y--) {
        let solid = true;
        for (let k = 0; k < run && solid; k++) solid = bright(y - k);
        if (solid) {
          const [r, g, b] = ctx.getImageData(x, y - Math.round(8 * scale), 1, 1).data;
          return { r, g, b, y };
        }
      }
      return { r: 0, g: 0, b: 0, y: -1 };
    },
    { ...(await screenshotPixels(page)), centreX: box.x + box.width / 2 },
  );
}

/** Colour of one viewport pixel as it is on screen (canvas included). */
export async function pixelAt(page: Page, x: number, y: number) {
  return page.evaluate(
    async ({ png, width, x, y }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const scale = img.width / width;
      const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const [r, g, b] = ctx.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data;
      return { r, g, b };
    },
    { ...(await screenshotPixels(page)), x, y },
  );
}

/**
 * The lowest viewport row (px) the tree itself reaches: the last row with a
 * few gold or red pixels, in a screenshot with the `mask`ed overlays painted
 * over (their frosted glass would show the tree's colours through).
 */
export async function lowestTreeRow(page: Page, mask: Locator[]) {
  const png = (await page.screenshot({ mask, maskColor: '#000000' })).toString('base64');
  return page.evaluate(
    async ({ png, width }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const scale = img.width / width;
      const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      for (let y = img.height - 1; y >= 0; y--) {
        let warm = 0;
        for (let x = 0; x < img.width; x++) {
          const o = (y * img.width + x) * 4;
          if (data[o] > 140 && data[o] - data[o + 2] > 80) warm++;
        }
        if (warm >= 6) return y / scale;
      }
      return -1;
    },
    { png, width: page.viewportSize()!.width },
  );
}
