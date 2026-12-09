import { recordEvent, type BrowserEventName, type EventProps } from './client';

/** The pages that show a 3D scene, as scene_start and scene_load name them. */
export type ScenePage = 'landing' | 'demo' | 'tree' | 'owner';

/** How an attempt went: shown, never can be (no WebGL), or still not shown 15 s after it started. */
export type SceneResult = 'ok' | 'unsupported' | 'not_ready_15s';

/** The scene's own limit, separate from any page-wide loading screen's. */
export const NOT_READY_MS = 15_000;

export interface SceneClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface SceneAttempt {
  /** Reports how the attempt went; only the first result counts. */
  finish(result: Exclude<SceneResult, 'not_ready_15s'>): void;
  /** The scene left the page: no result, no timer. */
  stop(): void;
}

const browserClock: SceneClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

/**
 * Starts one scene attempt: records scene_start now, and exactly one
 * scene_load with the same attempt id when it is shown, turns out
 * unsupported, or is still not shown after NOT_READY_MS (whichever comes
 * first; anything later is ignored).
 */
export function startSceneAttempt(
  page: ScenePage,
  {
    clock = browserClock,
    record = recordEvent,
    newId = () => crypto.randomUUID(),
  }: { clock?: SceneClock; record?: (name: BrowserEventName, props?: EventProps) => void; newId?: () => string } = {},
): SceneAttempt {
  const attemptId = newId();
  const startedAt = clock.now();
  let done = false;
  record('scene_start', { page, attempt_id: attemptId });

  const end = (result: SceneResult) => {
    if (done) return;
    done = true;
    clock.clearTimeout(timer);
    const ms = Math.min(600_000, Math.max(0, Math.round(clock.now() - startedAt)));
    record('scene_load', { page, attempt_id: attemptId, result, ms });
  };
  const timer = clock.setTimeout(() => end('not_ready_15s'), NOT_READY_MS);

  return {
    finish: end,
    stop: () => {
      done = true;
      clock.clearTimeout(timer);
    },
  };
}
