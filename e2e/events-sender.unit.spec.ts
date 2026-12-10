import { expect, test } from '@playwright/test';
import { createSender, resultOf, type SendResult, type SenderClock, type OutgoingEvent } from '../src/events/sender';

/**
 * The browser's Event sender (src/events/sender.ts): batching, retries, drops
 * and slowing down, on a fake clock with a fake transport. No browser.
 */

/** A clock whose timers run only when the test moves time on. */
function fakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: SenderClock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => void timers.delete(id as number),
  };
  const settle = async () => {
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  /** Moves time on by `ms`, running each timer when its time comes. */
  async function advance(ms: number) {
    const end = now + ms;
    for (;;) {
      await settle();
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
    }
    now = end;
    await settle();
  }
  return { clock, advance, settle, now: () => now };
}

type Sent = { at: number; events: OutgoingEvent[]; keepalive: boolean };

/** A transport that answers each send with the next result in `answers` (then ok). */
type Answer = SendResult | 'throw' | 'hang';

function fakeTransport(clockNow: () => number, answers: Answer[] = []) {
  const sent: Sent[] = [];
  const transport = async (events: OutgoingEvent[], opts: { keepalive: boolean }): Promise<SendResult> => {
    sent.push({ at: clockNow(), events: [...events], keepalive: opts.keepalive });
    const next = answers.shift() ?? { kind: 'ok' };
    if (next === 'throw') throw new TypeError('Failed to fetch');
    if (next === 'hang') return new Promise<SendResult>(() => {});
    return next;
  };
  return { transport, sent };
}

const ev = (n: number): OutgoingEvent => ({ name: 'page_view', props: { n } });
const ns = (s: Sent) => s.events.map((e) => e.props?.n);

function setup(answers: Answer[] = []) {
  const c = fakeClock();
  const t = fakeTransport(c.now, answers);
  const sender = createSender({ transport: t.transport, clock: c.clock });
  return { ...c, ...t, sender };
}

test.describe('batching', () => {
  test('an Event goes out 5 s after it is recorded, not before', async () => {
    const { sender, sent, advance } = setup();
    sender.record(ev(1));
    await advance(4_999);
    expect(sent).toHaveLength(0);
    await advance(1);
    expect(sent.map(ns)).toEqual([[1]]);
    expect(sent[0].keepalive).toBe(false);
  });

  test('Events recorded within the 5 s go out together', async () => {
    const { sender, sent, advance } = setup();
    sender.record(ev(1));
    await advance(2_000);
    sender.record(ev(2));
    await advance(3_000);
    expect(sent.map(ns)).toEqual([[1, 2]]);
  });

  test('the 20th Event sends the batch at once', async () => {
    const { sender, sent, settle } = setup();
    for (let i = 1; i <= 19; i++) sender.record(ev(i));
    await settle();
    expect(sent).toHaveLength(0);
    sender.record(ev(20));
    await settle();
    expect(sent.map(ns)).toEqual([Array.from({ length: 20 }, (_, i) => i + 1)]);
  });

  test('nothing is sent while there is nothing to send', async () => {
    const { sender, sent, advance } = setup();
    sender.record(ev(1));
    await advance(60_000);
    expect(sent).toHaveLength(1);
  });

  test('the queue keeps at most 200 Events, dropping the oldest; a batch is at most 50', async () => {
    // Slowed down first, so nothing goes out while 230 are recorded.
    const { sender, sent, advance } = setup([{ kind: 'slow_down', retryAfterMs: 60_000 }]);
    sender.record(ev(0));
    await advance(5_000);
    expect(sent).toHaveLength(1);
    for (let i = 1; i <= 230; i++) sender.record(ev(i));
    await advance(30_000);
    expect(sent).toHaveLength(1);
    await advance(35_000);
    const after = sent.slice(1);
    expect(after.every((s) => s.events.length <= 50)).toBe(true);
    expect(after.flatMap(ns)).toEqual(Array.from({ length: 200 }, (_, i) => i + 31));
  });
});

test.describe('when a batch does not get through', () => {
  for (const failure of [{ kind: 'retry' } as const, 'throw' as const]) {
    const why = failure === 'throw' ? 'a network failure' : 'server_busy';
    test(`${why}: the batch is kept and tried at most twice more, backing off, then dropped`, async () => {
      const { sender, sent, advance } = setup([failure, failure, failure]);
      sender.record(ev(1));
      await advance(5_000);
      await advance(60_000);
      expect(sent.map(ns)).toEqual([[1], [1], [1]]);
      // Each wait is longer than the one before.
      const waits = [sent[1].at - sent[0].at, sent[2].at - sent[1].at];
      expect(waits[0]).toBeGreaterThanOrEqual(5_000);
      expect(waits[1]).toBeGreaterThan(waits[0]);
    });

    test(`${why} once: the next try gets it through, and later Events flow again`, async () => {
      const { sender, sent, advance } = setup([failure]);
      sender.record(ev(1));
      await advance(5_000);
      await advance(10_000);
      expect(sent.map(ns)).toEqual([[1], [1]]);
      sender.record(ev(2));
      await advance(5_000);
      expect(sent.map(ns)).toEqual([[1], [1], [2]]);
    });
  }

  test('too_frequent: the batch is dropped and nothing goes out for the retry-after time', async () => {
    const { sender, sent, advance } = setup([{ kind: 'slow_down', retryAfterMs: 30_000 }]);
    sender.record(ev(1));
    await advance(5_000);
    sender.record(ev(2));
    for (let i = 3; i <= 25; i++) sender.record(ev(i)); // even past 20
    await advance(29_000);
    expect(sent.map(ns)).toEqual([[1]]);
    await advance(1_000);
    expect(sent).toHaveLength(2);
    expect(ns(sent[1])).not.toContain(1);
    expect(ns(sent[1])[0]).toBe(2);
  });

  test('a refused batch (bad body) is dropped, never resent', async () => {
    const { sender, sent, advance } = setup([{ kind: 'drop' }]);
    sender.record(ev(1));
    await advance(60_000);
    expect(sent.map(ns)).toEqual([[1]]);
  });

  test('recording never throws, even when the transport throws on the spot', async () => {
    const c = fakeClock();
    const sender = createSender({
      transport: () => {
        throw new Error('sync throw');
      },
      clock: c.clock,
    });
    for (let i = 1; i <= 25; i++) expect(() => sender.record(ev(i))).not.toThrow();
    await c.advance(60_000);
  });
});

test.describe('when the page is hidden', () => {
  test('everything queued goes out at once with keepalive', async () => {
    const { sender, sent, settle } = setup();
    for (let i = 1; i <= 3; i++) sender.record(ev(i));
    sender.flushOnHide();
    await settle();
    expect(sent.map(ns)).toEqual([[1, 2, 3]]);
    expect(sent[0].keepalive).toBe(true);
  });

  test('more than 50 go out in batches of 50, even while a batch is still on its way', async () => {
    const { sender, sent, advance, settle } = setup(['hang']);
    sender.record(ev(0));
    await advance(5_000); // on its way, never answered: nothing else is sent meanwhile
    for (let i = 1; i <= 120; i++) sender.record(ev(i));
    await settle();
    expect(sent).toHaveLength(1);
    sender.flushOnHide();
    await settle();
    expect(sent.slice(1).map((s) => [s.events.length, s.keepalive])).toEqual([
      [50, true],
      [50, true],
      [20, true],
    ]);
    expect(sent.slice(1).flatMap(ns)).toEqual(Array.from({ length: 120 }, (_, i) => i + 1));
  });

  test('a batch waiting to be retried goes too', async () => {
    const { sender, sent, advance, settle } = setup([{ kind: 'retry' }]);
    sender.record(ev(1));
    await advance(5_000);
    sender.record(ev(2));
    sender.flushOnHide();
    await settle();
    expect(sent.slice(1).flatMap(ns).sort()).toEqual([1, 2]);
  });

  test('while slowed down, nothing goes out', async () => {
    const { sender, sent, advance, settle } = setup([{ kind: 'slow_down', retryAfterMs: 30_000 }]);
    sender.record(ev(1));
    await advance(5_000);
    sender.record(ev(2));
    sender.flushOnHide();
    await settle();
    expect(sent).toHaveLength(1);
  });

  test('with nothing queued, nothing is sent', async () => {
    const { sender, sent, settle } = setup();
    sender.flushOnHide();
    await settle();
    expect(sent).toHaveLength(0);
  });

  // Hidden is not always gone (another tab): what fails then is tried again later, like any batch.
  for (const failure of [{ kind: 'retry' } as const, 'throw' as const]) {
    const why = failure === 'throw' ? 'a network failure' : 'server_busy';
    test(`${why} while hidden: the batch is kept and tried at most twice more on later flushes`, async () => {
      const { sender, sent, advance, settle } = setup([failure, failure, failure]);
      sender.record(ev(1));
      sender.flushOnHide();
      await settle();
      await advance(60_000);
      expect(sent.map(ns)).toEqual([[1], [1], [1]]);
      expect(sent.map((s) => s.keepalive)).toEqual([true, false, false]);
    });

    test(`${why} while hidden once: the next flush gets it through`, async () => {
      const { sender, sent, advance, settle } = setup([failure]);
      sender.record(ev(1));
      sender.flushOnHide();
      await settle();
      await advance(10_000);
      expect(sent.map(ns)).toEqual([[1], [1]]);
    });
  }

  test('a retried batch that fails again while hidden keeps its count of tries', async () => {
    const { sender, sent, advance, settle } = setup([{ kind: 'retry' }, { kind: 'retry' }, { kind: 'retry' }]);
    sender.record(ev(1));
    await advance(5_000); // try 1 fails
    sender.flushOnHide(); // try 2, hidden, fails
    await settle();
    await advance(60_000); // try 3 fails, then dropped
    expect(sent.map(ns)).toEqual([[1], [1], [1]]);
    expect(sent.map((s) => s.keepalive)).toEqual([false, true, false]);
  });

  test('several batches failing while hidden are each kept and tried again', async () => {
    const { sender, sent, advance, settle } = setup([{ kind: 'retry' }, { kind: 'retry' }, { kind: 'retry' }]);
    sender.record(ev(0));
    await advance(5_000); // [0] fails: while it waits, nothing else is sent
    for (let i = 1; i <= 60; i++) sender.record(ev(i));
    sender.flushOnHide(); // [0] fails again, [1..50] fails, [51..60] gets through
    await settle();
    await advance(60_000);
    const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => i + from);
    expect(sent.map(ns)).toEqual([[0], [0], range(1, 50), range(51, 60), [0], range(1, 50)]);
  });
});

test.describe('resultOf: what an answer means', () => {
  const answer = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status, headers });

  test('204 is ok', async () => {
    expect(await resultOf(answer(204))).toEqual({ kind: 'ok' });
  });
  test('429 too_frequent slows down for retry_after seconds', async () => {
    expect(await resultOf(answer(429, { reason: 'too_frequent', retry_after: 12 }))).toEqual({ kind: 'slow_down', retryAfterMs: 12_000 });
  });
  test('429 too_frequent without a usable hint falls back to Retry-After, then to a minute', async () => {
    expect(await resultOf(answer(429, { reason: 'too_frequent' }, { 'retry-after': '7' }))).toEqual({ kind: 'slow_down', retryAfterMs: 7_000 });
    expect(await resultOf(answer(429, { reason: 'too_frequent' }))).toEqual({ kind: 'slow_down', retryAfterMs: 60_000 });
  });
  test('429 server_busy is tried again', async () => {
    expect(await resultOf(answer(429, { reason: 'server_busy', retry_after: 3 }))).toEqual({ kind: 'retry' });
  });
  test('a 429 that cannot be read is tried again', async () => {
    expect(await resultOf(new Response('not json', { status: 429 }))).toEqual({ kind: 'retry' });
  });
  test('400 and 403 are dropped (sending again cannot help)', async () => {
    expect(await resultOf(answer(400))).toEqual({ kind: 'drop' });
    expect(await resultOf(answer(403))).toEqual({ kind: 'drop' });
  });
  test('a server failure is tried again', async () => {
    expect(await resultOf(answer(503))).toEqual({ kind: 'retry' });
    expect(await resultOf(answer(500))).toEqual({ kind: 'retry' });
  });
});
