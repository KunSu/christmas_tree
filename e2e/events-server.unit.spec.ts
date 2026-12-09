import { expect, test } from '@playwright/test';
import { recordServerEvent, type ServerEventDeps } from '../src/events/server';
import type { EventContext, IncomingEvent } from '../src/events/sync';

/**
 * Server-side Events (src/events/server.ts): what reaches `log_event`, and
 * that recording never throws into the caller. A fake writer; nothing leaves
 * the process.
 */

const OWNER = '11111111-2222-4333-8444-555555555555';
const VID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function fake(mode: ServerEventDeps['mode'], answer: () => Promise<unknown> = async () => ({ ok: true, accepted: 1 })) {
  const calls: { events: IncomingEvent[]; context: EventContext }[] = [];
  const deps: ServerEventDeps = {
    mode,
    ownerIds: [OWNER],
    write: async (events, context) => {
      calls.push({ events, context });
      return (await answer()) as Awaited<ReturnType<ServerEventDeps['write']>>;
    },
  };
  return { calls, deps };
}

test('writes one server Event with the who and no browser tags', async () => {
  const { calls, deps } = fake('production');
  await recordServerEvent('auth_result', { result: 'ok' }, { visitorId: VID, userId: OWNER.toUpperCase() }, deps);
  expect(calls).toEqual([
    {
      events: [{ name: 'auth_result', props: { result: 'ok' } }],
      context: {
        source: 'server',
        visitor_id: VID,
        user_id: OWNER,
        env: 'production',
        domain_kind: null,
        device: null,
        is_bot: false,
        is_internal: true,
        is_test: false,
      },
    },
  ]);
});

test('an account outside the allowlist is not internal; the e2e mode tags test', async () => {
  const { calls, deps } = fake('e2e');
  await recordServerEvent('cron_run', { awake_ok: true, purged: 0, purge_failed: 0 }, { userId: 'aaaaaaaa-0000-4000-a000-00000000000a' }, deps);
  expect(calls[0].context).toMatchObject({ is_internal: false, is_test: true, env: 'e2e', visitor_id: null });
});

test('outside Production nothing is written', async () => {
  const { calls, deps } = fake('off');
  await recordServerEvent('server_error', { route: '/', error_type: 'Error' }, {}, deps);
  expect(calls).toEqual([]);
});

test('a failing or turned-away write never throws into the caller', async () => {
  const failing = fake('production', async () => {
    throw new Error('down');
  });
  await expect(recordServerEvent('cron_run', { awake_ok: true }, {}, failing.deps)).resolves.toBeUndefined();
  const busy = fake('production', async () => ({ ok: false, reason: 'server_busy', retry_after: 3 }));
  await expect(recordServerEvent('cron_run', { awake_ok: true }, {}, busy.deps)).resolves.toBeUndefined();
});
