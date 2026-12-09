import type { Page } from '@playwright/test';
import { createTestOwner, deleteTestOwner, signIn, type TestOwner } from './support/auth';
import { capturedEvents, capturedWrites, giveVisitorId, turnAwayNext, visitorIdOf } from './support/events';
import { fetchRemoteTree, serveStorageLocally } from './support/supabase';
import { expect, test } from './support/test';

/**
 * Events from the browser, as the database would get them: the fixture
 * server acts as Production for Events and captures each write instead of
 * sending it (e2e/fixtures/events.ts). Each test reads only the writes of its
 * own browser's Visitor ID.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A batch goes out 5 s after its first Event (src/events/sender.ts), plus room for a slow machine. */
const SENT_WITHIN = { timeout: 20_000 };

let owner: TestOwner | undefined;
test.afterEach(async () => {
  if (owner) await deleteTestOwner(owner);
  owner = undefined;
});

async function openLanding(page: Page) {
  await serveStorageLocally(page, await fetchRemoteTree('demo'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Make a Christmas tree for someone you love.' })).toBeVisible();
}

const pageViews = async (vid: string) => (await capturedEvents(vid)).filter((e) => e.name === 'page_view');

test('the landing page gives the browser a Visitor ID and records one page view, signed out', async ({ page, context }) => {
  await openLanding(page);
  const vid = await visitorIdOf(context);
  expect(vid).toMatch(UUID);

  await expect.poll(() => pageViews(vid!), SENT_WITHIN).toHaveLength(1);
  // Still one after the next flush would have gone.
  await page.waitForTimeout(6_000);
  const views = await pageViews(vid!);
  expect(views).toHaveLength(1);
  expect(views[0]).toMatchObject({
    name: 'page_view',
    props: { page: 'landing', signed_in: false },
    context: { source: 'browser', visitor_id: vid, user_id: null, domain_kind: 'main', is_test: true },
  });
  expect(Object.keys(views[0].props as object).sort()).toEqual(['page', 'signed_in']);
});

test('a signed-in owner\'s landing page view says so', async ({ page, context }) => {
  owner = await createTestOwner();
  await signIn(context, owner);
  await openLanding(page);
  const vid = (await visitorIdOf(context))!;
  await expect.poll(() => pageViews(vid), SENT_WITHIN).toHaveLength(1);
  const [view] = await pageViews(vid);
  expect(view.props).toEqual({ page: 'landing', signed_in: true });
  expect(view.context).toMatchObject({ user_id: owner.id, is_internal: false });
});

for (const reason of ['too_frequent', 'server_busy'] as const) {
  test(`a turned-away batch (${reason}) changes nothing on the page`, async ({ page, context }) => {
    const vid = await giveVisitorId(context);
    await turnAwayNext(vid, reason, 30);
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));

    await openLanding(page);
    await expect(page.getByText('Preparing for Christmas...')).toBeHidden();
    const url = page.url();
    const before = await page.locator('body').innerText();

    await expect.poll(async () => (await capturedWrites(vid)).filter((w) => !w.answer.ok).length, SENT_WITHIN).toBe(1);
    await page.waitForTimeout(1_000);

    expect(errors).toEqual([]);
    expect(page.url()).toBe(url);
    expect(await page.locator('body').innerText()).toBe(before);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Continue with Google' }).first()).toBeEnabled();
  });
}
