import { expect, test, type Page } from '@playwright/test';
import { minnieTree } from './fixtures/minnie';
import type { Tree } from '../src/tree/types';
import { openAnyPhoto, openTree, waitForZoomedFrame } from './support/scene';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { fixtureTreeUrl, treeUrl } from './support/urls';

/**
 * The style preset alone decides frame colour, heading size and fonts.
 * `minnie-rose` is the family tree with the rose preset, so any difference to
 * `minnie` comes from the preset. The real trees at /t/minnie and /t/rose must
 * show their own preset.
 */
/** Heading font size in px: classic is text-4xl/sm:text-5xl/md:text-6xl, rose text-xl/sm:text-2xl/md:text-3xl. */
const TITLE_PX: Record<string, { classic: number; rose: number }> = {
  'desktop-chromium': { classic: 60, rose: 30 },
  'iphone-webkit': { classic: 36, rose: 20 },
};

async function render(page: Page, url: string, tree: Tree = minnieTree) {
  const fontRequests: string[] = [];
  page.on('request', (r) => {
    if (/LXGWWenKai/i.test(r.url())) fontRequests.push(r.url());
  });
  await openTree(page, url, tree);
  const title = await page.getByRole('heading', { name: 'Merry Christmas' }).evaluate((h) => {
    const cs = getComputedStyle(h);
    return { fontSize: parseFloat(cs.fontSize), fontFamily: cs.fontFamily };
  });
  await openAnyPhoto(page);
  const frame = await waitForZoomedFrame(page);
  return { title, frame, fontRequests };
}

async function renderRemote(page: Page, slug: string) {
  const tree = await fetchRemoteTree(slug);
  await serveStorageLocally(page, tree);
  return render(page, treeUrl(slug), tree);
}

type Rendered = Awaited<ReturnType<typeof render>>;

function expectClassic({ title, frame, fontRequests }: Rendered, project: string) {
  expect(title.fontSize).toBe(TITLE_PX[project].classic);
  expect(title.fontFamily).toContain('LXGW WenKai');
  expect(fontRequests.length, 'WenKai font files requested').toBeGreaterThan(0);
  // #ffdddd: red channel clearly above blue.
  expect(frame.r - frame.b, JSON.stringify(frame)).toBeGreaterThan(8);
}

function expectRose({ title, frame, fontRequests }: Rendered, project: string) {
  expect(title.fontSize).toBe(TITLE_PX[project].rose);
  expect(title.fontFamily).not.toContain('WenKai');
  expect(fontRequests, 'no WenKai font file may load').toEqual([]);
  // #ffffff: neutral and bright.
  expect(Math.max(frame.r, frame.g, frame.b) - Math.min(frame.r, frame.g, frame.b), JSON.stringify(frame)).toBeLessThanOrEqual(4);
  expect(Math.min(frame.r, frame.g, frame.b), JSON.stringify(frame)).toBeGreaterThan(240);
}

test('classic preset: pink frame, large heading, LXGW WenKai', async ({ page }, info) => {
  expectClassic(await render(page, fixtureTreeUrl('minnie')), info.project.name);
});

test('rose preset: white frame, small heading, no LXGW WenKai', async ({ page }, info) => {
  expectRose(await render(page, fixtureTreeUrl('minnie-rose')), info.project.name);
});

test('/t/minnie shows the classic preset', async ({ page }, info) => {
  expectClassic(await renderRemote(page, 'minnie'), info.project.name);
});

test('/t/rose shows the rose preset', async ({ page }, info) => {
  expectRose(await renderRemote(page, 'rose'), info.project.name);
});
