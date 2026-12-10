import { expect, test } from '@playwright/test';
import { NOT_READY_MS, startSceneAttempt, type SceneClock } from '../src/events/sceneLoad';
import type { EventProps } from '../src/events/client';

/**
 * One 3D scene attempt (src/events/sceneLoad.ts): a scene_start, then exactly
 * one scene_load with the same attempt id, whatever happens after. Fake clock,
 * fake recorder. The browser flows are in e2e/events-owner.spec.ts.
 */

function fakeClock() {
  let now = 1_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: SceneClock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => void timers.delete(id as number),
  };
  function advance(ms: number) {
    const end = now + ms;
    for (const [id, t] of [...timers.entries()].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > end) continue;
      timers.delete(id);
      now = t.at;
      t.fn();
    }
    now = end;
  }
  return { clock, advance, pending: () => timers.size };
}

function setup(page: 'landing' | 'demo' | 'tree' | 'owner' = 'tree') {
  const recorded: { name: string; props: EventProps }[] = [];
  const time = fakeClock();
  const attempt = startSceneAttempt(page, {
    clock: time.clock,
    record: (name, props) => recorded.push({ name, props: props! }),
    newId: () => '0b6d6a3e-5e0f-4c43-9d2a-6f1f7d1b2c3a',
  });
  return { attempt, recorded, ...time };
}

test('a start records scene_start with the page and a fresh attempt id', () => {
  const { recorded } = setup('owner');
  expect(recorded).toEqual([{ name: 'scene_start', props: { page: 'owner', attempt_id: '0b6d6a3e-5e0f-4c43-9d2a-6f1f7d1b2c3a' } }]);
});

test('a scene that shows records ok with its load time, once', () => {
  const { attempt, recorded, advance, pending } = setup('landing');
  advance(2_345);
  attempt.finish('ok');
  attempt.finish('ok');
  advance(NOT_READY_MS);
  expect(recorded.slice(1)).toEqual([
    { name: 'scene_load', props: { page: 'landing', attempt_id: '0b6d6a3e-5e0f-4c43-9d2a-6f1f7d1b2c3a', result: 'ok', ms: 2_345 } },
  ]);
  expect(pending()).toBe(0);
});

test('no WebGL records unsupported, and nothing more', () => {
  const { attempt, recorded, advance } = setup('demo');
  advance(12);
  attempt.finish('unsupported');
  attempt.finish('ok');
  advance(NOT_READY_MS);
  expect(recorded.slice(1)).toEqual([
    { name: 'scene_load', props: { page: 'demo', attempt_id: '0b6d6a3e-5e0f-4c43-9d2a-6f1f7d1b2c3a', result: 'unsupported', ms: 12 } },
  ]);
});

test('not shown 15 s after the start records not_ready_15s; showing later records nothing more', () => {
  const { attempt, recorded, advance } = setup('tree');
  advance(NOT_READY_MS - 1);
  expect(recorded).toHaveLength(1);
  advance(1);
  attempt.finish('ok');
  expect(recorded.slice(1)).toEqual([
    { name: 'scene_load', props: { page: 'tree', attempt_id: '0b6d6a3e-5e0f-4c43-9d2a-6f1f7d1b2c3a', result: 'not_ready_15s', ms: 15_000 } },
  ]);
});

test('a scene taken off the page before it went either way records no result and leaves no timer', () => {
  const { attempt, recorded, advance, pending } = setup();
  advance(500);
  attempt.stop();
  advance(NOT_READY_MS);
  attempt.finish('ok');
  expect(recorded.map((e) => e.name)).toEqual(['scene_start']);
  expect(pending()).toBe(0);
});
