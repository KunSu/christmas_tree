import { expect, test } from '@playwright/test';
import { capturedServerWrites } from './support/events';

/**
 * Server errors (src/instrumentation.ts) in the fixture build, which loads
 * the test-only hook (src/instrumentation.e2e.ts) and must keep both: its
 * fixture answers and the production onRequestError. The slug `e2ebroken`
 * is answered by the fixture get_tree with a database error, so its Tree
 * page throws on the server. Server Events carry no Visitor ID, so the test
 * reads every server_error captured after it started and keeps the Tree
 * page's.
 */

// One after the other: each reads every Tree page error after its start.
test.describe.configure({ mode: 'serial' });

const latestSeq = async () => Math.max(0, ...(await capturedServerWrites('server_error')).map((w) => w.seq));

test('a thrown error on a Tree page is one server_error with the route template and no slug', async ({ request }) => {
  const before = await latestSeq();
  const res = await request.get('/t/e2ebroken');
  expect(res.status()).toBe(500);

  const treePageErrors = async () =>
    (await capturedServerWrites('server_error')).filter(
      (w) => w.seq > before && w.events.some((e) => e.props?.route === '/t/[slug]'),
    );
  await expect.poll(async () => (await treePageErrors()).length, { timeout: 10_000 }).toBe(1);
  // Still one once anything else the request set off has had time to land.
  await new Promise((r) => setTimeout(r, 2_000));
  const writes = await treePageErrors();
  expect(writes).toHaveLength(1);

  const [write] = writes;
  expect(write.answer).toEqual({ ok: true, accepted: 1 });
  expect(write.events).toEqual([{ name: 'server_error', props: { route: '/t/[slug]', error_type: 'Error' } }]);
  expect(write.context).toEqual({
    source: 'server',
    visitor_id: null,
    user_id: null,
    env: 'e2e',
    domain_kind: null,
    device: null,
    is_bot: false,
    is_internal: false,
    is_test: true,
  });
  expect(write.schema).toBe('christmas_tree');
  expect(write.secretKey).toBe(true);
  // Nothing of the address or the error's message (which names the slug).
  expect(JSON.stringify(write)).not.toMatch(/e2ebroken|get_tree|fixture failure/);
});

test('the fixture build still loads its test hook: fixture slugs are answered, and a normal page records no error', async ({ request }) => {
  const before = await latestSeq();
  const res = await request.get('/t/e2edeleted');
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain('This tree is no longer here');
  await new Promise((r) => setTimeout(r, 1_000));
  const after = (await capturedServerWrites('server_error')).filter((w) => w.seq > before);
  expect(after.filter((w) => w.events.some((e) => e.props?.route === '/t/[slug]'))).toEqual([]);
});
