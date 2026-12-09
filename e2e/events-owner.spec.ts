import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { createTestOwner, createTrees, deleteTestOwner, signIn, type TestOwner } from './support/auth';
import { drawer, openOwnTree } from './support/drawer';
import { capturedEvents, giveVisitorId } from './support/events';
import { removeOwnerFiles, serveAnyStorageLocally, visitorPage } from './support/photos';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { expect, test } from './support/test';

/**
 * Ticket 03's Events, as the browser sends them to the endpoint (captured by
 * the fixture server, never written): each photo upload attempt, copying the
 * Share link, and each 3D scene start with its one result.
 */

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const image = (name: string) => join(__dirname, 'fixtures/images', name);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A batch goes out 5 s after its first Event (src/events/sender.ts), plus room for a slow machine. */
const SENT_WITHIN = { timeout: 20_000 };
/** The scene's own limit (src/events/sceneLoad.ts). */
const NOT_READY_MS = 15_000;

let owner: TestOwner | undefined;
test.afterEach(async () => {
  if (!owner) return;
  await removeOwnerFiles(owner);
  await deleteTestOwner(owner);
  owner = undefined;
});

const named = async (vid: string, name: string) => (await capturedEvents(vid)).filter((e) => e.name === name);

/** A signed-in owner with one tree "Mom", in a browser with a known Visitor ID. */
async function ownerTree(page: Page) {
  const vid = await giveVisitorId(page.context());
  owner = await createTestOwner();
  const [{ slug, id: treeId }] = await createTrees(owner, ['Mom']);
  await signIn(page.context(), owner);
  await serveAnyStorageLocally(page);
  return { vid, slug, treeId };
}

/** Makes WebGL unavailable in every page of the context, as on a browser without it. */
async function withoutWebGL(context: BrowserContext) {
  await context.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/i.test(type) ? null : (getContext as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof getContext;
  });
}

/** The one scene_start and the scene_loads of its attempt. */
async function sceneOf(vid: string) {
  const starts = await named(vid, 'scene_start');
  const loads = await named(vid, 'scene_load');
  return { starts, loads };
}

test('each photo upload attempt sends one Event: ok, or failed with its stage and raw code', async ({ page }) => {
  const { vid, slug } = await ownerTree(page);
  await openOwnTree(page, slug);
  // Storage refuses the first file it is sent (the second picked: the first never gets that far).
  let refused = false;
  await page.route(`${SUPABASE_URL}/storage/v1/object/christmas-tree/**`, async (route) => {
    if (route.request().method() !== 'POST' || refused) return route.fallback();
    refused = true;
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }),
    });
  });

  await page.getByTestId('photo-picker').setInputFiles([
    { name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 0xff) },
    { name: 'landscape.png', mimeType: 'image/png', buffer: readFileSync(image('landscape.png')) },
    { name: 'landscape.webp', mimeType: 'image/webp', buffer: readFileSync(image('landscape.webp')) },
  ]);
  await expect(drawer(page).getByLabel('1 of 20 photos')).toBeVisible();

  await expect.poll(async () => (await named(vid, 'photo_upload')).length, SENT_WITHIN).toBe(3);
  const uploads = await named(vid, 'photo_upload');
  expect(uploads.map((e) => e.props)).toEqual([
    { result: 'failed', stage: 'prepare', error_code: 'too-large' },
    { result: 'failed', stage: 'upload', error_code: '403' },
    { result: 'ok' },
  ]);
  // Nothing about the tree or the file goes with them; the user comes from the session.
  for (const e of uploads) {
    expect(Object.keys(e).sort()).toEqual(['context', 'name', 'props']);
    expect(e.context).toMatchObject({ user_id: owner!.id });
  }
});

test('copying the Share link sends the tree id and nothing else about the tree', async ({ page, context }) => {
  const { vid, slug, treeId } = await ownerTree(page);
  await openOwnTree(page, slug);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await drawer(page).getByRole('button', { name: 'Copy the link to this tree' }).click();
  await expect(drawer(page).getByRole('button', { name: 'Copy the link to this tree' })).toHaveText('Copied');

  await expect.poll(async () => (await named(vid, 'copy_link')).length, SENT_WITHIN).toBe(1);
  const [copy] = await named(vid, 'copy_link');
  const { context: written, ...event } = copy;
  expect(event).toEqual({ name: 'copy_link', tree_id: treeId });
  expect(written).toMatchObject({ user_id: owner!.id });
  expect(JSON.stringify(copy)).not.toContain(slug);
  expect(JSON.stringify(copy)).not.toContain('Mom');
});

test('a scene start is followed by exactly one result of the same attempt, ok, with its load time', async ({ page, context }) => {
  const vid = await giveVisitorId(context);
  const opened = Date.now();
  await serveStorageLocally(page, await fetchRemoteTree('demo'));
  await page.goto('/');
  await expect(page.getByText('Preparing for Christmas...')).toBeHidden();

  await expect.poll(async () => (await sceneOf(vid)).loads.length, SENT_WITHIN).toBe(1);
  // Past the scene's own 15 s and one more flush: still one result.
  await page.waitForTimeout(Math.max(0, opened + NOT_READY_MS + 6_000 - Date.now()));
  const { starts, loads } = await sceneOf(vid);
  expect(starts).toHaveLength(1);
  expect(loads).toHaveLength(1);
  expect(starts[0].props).toEqual({ page: 'landing', attempt_id: expect.stringMatching(UUID) });
  expect(loads[0].props).toEqual({ page: 'landing', attempt_id: starts[0].props!.attempt_id, result: 'ok', ms: expect.any(Number) });
  const ms = loads[0].props!.ms as number;
  expect(Number.isInteger(ms) && ms > 0 && ms < NOT_READY_MS).toBe(true);
});

test('a browser without WebGL reports the scene unsupported', async ({ page, context }) => {
  const vid = await giveVisitorId(context);
  await withoutWebGL(context);
  await serveStorageLocally(page, await fetchRemoteTree('demo'));
  await page.goto('/t/demo');

  await expect.poll(async () => (await sceneOf(vid)).loads.length, SENT_WITHIN).toBe(1);
  const { starts, loads } = await sceneOf(vid);
  expect(starts.map((e) => e.props)).toEqual([{ page: 'demo', attempt_id: expect.stringMatching(UUID) }]);
  expect(loads[0].props).toMatchObject({ page: 'demo', attempt_id: starts[0].props!.attempt_id, result: 'unsupported' });
});

test('the owner\'s page and a visitor\'s tree each name their page', async ({ page, browser }) => {
  const { vid, slug } = await ownerTree(page);
  await openOwnTree(page, slug);
  await expect.poll(async () => (await sceneOf(vid)).loads.map((e) => [e.props!.page, e.props!.result]), SENT_WITHIN).toEqual([['owner', 'ok']]);

  const visitor = await visitorPage(browser);
  const visitorVid = await giveVisitorId(visitor.context());
  await visitor.goto(`/t/${slug}`);
  await expect.poll(async () => (await sceneOf(visitorVid)).loads.map((e) => [e.props!.page, e.props!.result]), SENT_WITHIN).toEqual([['tree', 'ok']]);
  expect((await sceneOf(visitorVid)).starts.map((e) => e.props!.page)).toEqual(['tree']);
  await visitor.context().close();
});
