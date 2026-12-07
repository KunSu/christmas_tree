import type { Page, Route } from '@playwright/test';
import { expect, test } from './support/test';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';

/**
 * The landing page's full-screen loading screen: there from the first paint,
 * gone (fading out) once the page and its 3D tree have loaded, or after the
 * longest wait. The scene's HDR is held back with page.route to keep the tree
 * loading.
 */

const LOADING = (page: Page) => page.getByText('Preparing for Christmas...');
const HDR = '**/st_fagans_interior_1k.hdr';
/** The page gives up waiting after 15 s (PAGE_LOAD_TIMEOUT_MS in PageLoader.tsx). */
const GIVE_UP_MS = 15_000;

/** Hold the requests matching `url` until `release()`; `first` settles when the first one arrives. */
async function hold(page: Page, url: string) {
  const held: Route[] = [];
  let arrived!: () => void;
  const first = new Promise<void>((resolve) => (arrived = resolve));
  await page.route(url, (route) => {
    held.push(route);
    arrived();
  });
  return {
    first,
    release: async () => {
      await page.unroute(url);
      await Promise.all(held.splice(0).map((route) => route.fallback()));
    },
  };
}

async function covers(page: Page) {
  const viewport = page.viewportSize()!;
  const box = (await page.locator('.fixed.inset-0', { has: LOADING(page) }).boundingBox())!;
  expect(box).toMatchObject({ x: 0, y: 0, width: viewport.width, height: viewport.height });
}

const bodyOverflow = (page: Page) => page.evaluate(() => getComputedStyle(document.body).overflowY);

/** The landing page with everything loaded but the 3D tree. */
async function openWhileTreeLoads(page: Page) {
  await serveStorageLocally(page, await fetchRemoteTree('demo'));
  const environment = await hold(page, HDR);
  await page.goto('/', { waitUntil: 'commit' });
  // Drawn by the server: visible before the page has loaded anything else.
  await expect(LOADING(page)).toBeVisible();
  await environment.first;
  await page.waitForLoadState('load');
  // The loader has heard about the page's images, styles and fonts (it reads document.fonts once the window has loaded).
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  return environment;
}

/** Opacity of the loading screen on every frame until it is gone. */
const sampleOpacity = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const values: number[] = [];
        const tick = () => {
          const el = [...document.querySelectorAll<HTMLElement>('.fixed.inset-0')].find((e) => e.textContent?.includes('Preparing for Christmas'));
          if (!el) return resolve(values);
          values.push(Number(getComputedStyle(el).opacity));
          requestAnimationFrame(tick);
        };
        tick();
      }),
  );

test('the loading screen covers the first screen while the 3D tree loads, then fades out onto the page', async ({ page }) => {
  const environment = await openWhileTreeLoads(page);
  // The page itself is in, the tree is not: still covered, and the page does not scroll (it scrolls again the moment the loader is done).
  await expect(LOADING(page)).toBeVisible();
  await covers(page);
  expect(await bodyOverflow(page)).toBe('hidden');

  const sampling = sampleOpacity(page);
  await environment.release();
  const seen = await sampling;
  expect(seen[0]).toBe(1);
  expect(seen.some((v) => v > 0.05 && v < 0.95)).toBe(true);
  await expect(LOADING(page)).toBeHidden();
  await expect(page.locator('canvas')).toBeVisible();
  expect(await bodyOverflow(page)).toBe('auto');
  await expect(page.getByRole('heading', { name: 'Make a Christmas tree for someone you love.' })).toBeInViewport();
});

test('a tree that never loads does not keep the page hidden past the longest wait', async ({ page }) => {
  const start = Date.now();
  await openWhileTreeLoads(page); // never released
  await expect(LOADING(page)).toBeHidden({ timeout: GIVE_UP_MS + 10_000 });
  expect(Date.now() - start).toBeGreaterThanOrEqual(GIVE_UP_MS - 1000);
  // The page is usable: the sentence and the scroll are there.
  await expect(page.getByRole('heading', { name: 'Make a Christmas tree for someone you love.' })).toBeVisible();
  expect(await bodyOverflow(page)).toBe('auto');
});
