import { expect, test, type Page } from '@playwright/test';
import { minnieTree } from './fixtures/minnie';
import { openAnyPhoto, openTree, waitForZoomedFrame } from './support/scene';
import { fixtureTreeUrl } from './support/urls';

/**
 * The style preset alone decides frame colour, heading size and fonts.
 * `minnie-rose` is the family tree with the rose preset, so any difference to
 * `minnie` comes from the preset.
 */
/** Heading font size in px: classic is text-4xl/sm:text-5xl/md:text-6xl, rose text-xl/sm:text-2xl/md:text-3xl. */
const TITLE_PX: Record<string, { classic: number; rose: number }> = {
  'desktop-chromium': { classic: 60, rose: 30 },
  'iphone-webkit': { classic: 36, rose: 20 },
};

async function render(page: Page, fixture: string) {
  const fontRequests: string[] = [];
  page.on('request', (r) => {
    if (/LXGWWenKai/i.test(r.url())) fontRequests.push(r.url());
  });
  await openTree(page, fixtureTreeUrl(fixture), minnieTree);
  const title = await page.getByRole('heading', { name: 'Merry Christmas' }).evaluate((h) => {
    const cs = getComputedStyle(h);
    return { fontSize: parseFloat(cs.fontSize), fontFamily: cs.fontFamily };
  });
  await openAnyPhoto(page);
  const frame = await waitForZoomedFrame(page);
  return { title, frame, fontRequests };
}

test('classic preset: pink frame, large heading, LXGW WenKai', async ({ page }, info) => {
  const { title, frame, fontRequests } = await render(page, 'minnie');
  expect(title.fontSize).toBe(TITLE_PX[info.project.name].classic);
  expect(title.fontFamily).toContain('LXGW WenKai');
  expect(fontRequests.length, 'WenKai font files requested').toBeGreaterThan(0);
  // #ffdddd: red channel clearly above blue.
  expect(frame.r - frame.b, JSON.stringify(frame)).toBeGreaterThan(8);
});

test('rose preset: white frame, small heading, no LXGW WenKai', async ({ page }, info) => {
  const { title, frame, fontRequests } = await render(page, 'minnie-rose');
  expect(title.fontSize).toBe(TITLE_PX[info.project.name].rose);
  expect(title.fontFamily).not.toContain('WenKai');
  expect(fontRequests, 'no WenKai font file may load').toEqual([]);
  // #ffffff: neutral and bright.
  expect(Math.max(frame.r, frame.g, frame.b) - Math.min(frame.r, frame.g, frame.b), JSON.stringify(frame)).toBeLessThanOrEqual(4);
  expect(Math.min(frame.r, frame.g, frame.b), JSON.stringify(frame)).toBeGreaterThan(240);
});
