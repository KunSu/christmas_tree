/**
 * The browser's Event sender, apart from the browser: an in-memory queue sent
 * in batches to `POST /api/sync`. The page-facing API (src/events/client.ts)
 * wires it to `fetch` and the page's hide events; the unit specs drive it on
 * a fake clock.
 *
 *   - The queue holds at most 200 Events; the oldest go first.
 *   - A batch goes out 5 s after the first Event waiting, at once when 20 are
 *     waiting, and everything goes when the page is hidden (keepalive).
 *     A batch is at most 50 Events (the endpoint's limit).
 *   - server_busy, a server failure or a network failure: the batch is kept
 *     and tried on later flushes, each wait twice the one before, at most
 *     2 more tries, then dropped. The same holds for a batch sent while the
 *     page is hidden (hidden is not always gone: another tab).
 *   - too_frequent: the batch is dropped and nothing goes out for the
 *     retry-after time.
 *   - A refused batch (bad body) is dropped.
 *
 * It never throws into the page and never makes anyone wait.
 */

export interface OutgoingEvent {
  name: string;
  props?: Record<string, string | number | boolean>;
  slug?: string;
  tree_id?: string;
}

export type SendResult =
  | { kind: 'ok' }
  | { kind: 'retry' }
  | { kind: 'drop' }
  | { kind: 'slow_down'; retryAfterMs: number };

export type Transport = (events: OutgoingEvent[], opts: { keepalive: boolean }) => Promise<SendResult>;

export interface SenderClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface Sender {
  record(event: OutgoingEvent): void;
  /** The page is being hidden or left: send everything now, with keepalive. */
  flushOnHide(): void;
}

export const QUEUE_MAX = 200;
export const BATCH_AT = 20;
export const BATCH_MAX = 50;
export const FLUSH_MS = 5_000;
/** The first send plus at most 2 more tries. */
const MAX_ATTEMPTS = 3;
const DEFAULT_SLOW_DOWN_MS = 60_000;

interface Batch {
  events: OutgoingEvent[];
  attempts: number;
  notBefore: number;
}

export function createSender({ transport, clock }: { transport: Transport; clock: SenderClock }): Sender {
  const queue: OutgoingEvent[] = [];
  /** Batches to try again, oldest failure first. */
  const retries: Batch[] = [];
  let inFlight = false;
  let slowUntil = 0;
  let timer: unknown = null;

  const send = (events: OutgoingEvent[], keepalive: boolean): Promise<SendResult> => {
    try {
      return transport(events, { keepalive }).catch((): SendResult => ({ kind: 'retry' }));
    } catch {
      return Promise.resolve({ kind: 'retry' });
    }
  };

  const clearTimer = () => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  };

  /** Arms the one timer for the next flush that could send something. */
  const schedule = () => {
    if (timer !== null || inFlight || (retries.length === 0 && queue.length === 0)) return;
    const now = clock.now();
    let delay = FLUSH_MS;
    if (now < slowUntil) delay = slowUntil - now;
    else if (retries.length > 0) delay = Math.max(0, retries[0].notBefore - now);
    timer = clock.setTimeout(() => {
      timer = null;
      flush();
    }, delay);
  };

  const canSendNow = () => !inFlight && clock.now() >= slowUntil && retries.length === 0;

  const settle = (batch: Batch, result: SendResult) => {
    if (result.kind === 'slow_down') slowUntil = clock.now() + result.retryAfterMs;
    if (result.kind === 'retry' && batch.attempts < MAX_ATTEMPTS) {
      retries.push({ ...batch, notBefore: clock.now() + FLUSH_MS * 2 ** (batch.attempts - 1) });
    }
  };

  function flush() {
    if (inFlight) return;
    const now = clock.now();
    if (now < slowUntil) return schedule();
    let batch: Batch;
    if (retries.length > 0) {
      if (now < retries[0].notBefore) return schedule();
      const next = retries.shift()!;
      batch = { ...next, attempts: next.attempts + 1 };
    } else if (queue.length > 0) {
      batch = { events: queue.splice(0, BATCH_MAX), attempts: 1, notBefore: 0 };
    } else {
      return;
    }
    clearTimer();
    inFlight = true;
    void send(batch.events, false).then((result) => {
      inFlight = false;
      settle(batch, result);
      if (queue.length >= BATCH_AT && canSendNow()) flush();
      else schedule();
    });
  }

  return {
    record(event) {
      try {
        queue.push(event);
        if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
        if (queue.length >= BATCH_AT && canSendNow()) flush();
        else schedule();
      } catch {
        // Recording never breaks the page.
      }
    },
    flushOnHide() {
      try {
        if (clock.now() < slowUntil) return;
        const batches: Batch[] = retries.splice(0).map((b) => ({ ...b, attempts: b.attempts + 1 }));
        while (queue.length > 0) batches.push({ events: queue.splice(0, BATCH_MAX), attempts: 1, notBefore: 0 });
        if (batches.length === 0) return;
        clearTimer();
        // The page may be gone before these answer; if it is still there, a
        // failed batch is kept for a later flush like any other.
        for (const batch of batches) {
          void send(batch.events, true).then((result) => {
            settle(batch, result);
            schedule();
          });
        }
      } catch {
        // Recording never breaks the page.
      }
    },
  };
}

/** What the endpoint's answer means for the batch. */
export async function resultOf(response: Response): Promise<SendResult> {
  if (response.ok) return { kind: 'ok' };
  if (response.status === 429) {
    let body: { reason?: unknown; retry_after?: unknown } | null;
    try {
      body = (await response.json()) as { reason?: unknown; retry_after?: unknown } | null;
    } catch {
      return { kind: 'retry' };
    }
    if (body?.reason !== 'too_frequent') return { kind: 'retry' };
    const hint = [body.retry_after, Number(response.headers.get('retry-after') ?? NaN)].find(
      (s): s is number => typeof s === 'number' && Number.isFinite(s) && s > 0,
    );
    return { kind: 'slow_down', retryAfterMs: hint ? hint * 1000 : DEFAULT_SLOW_DOWN_MS };
  }
  if (response.status >= 400 && response.status < 500) return { kind: 'drop' };
  return { kind: 'retry' };
}
