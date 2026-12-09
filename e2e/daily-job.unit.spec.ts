import { expect, test } from '@playwright/test';
import { runDailyJob, type CronRunProps, type DailyJobDeps } from '../src/server/dailyJob';

/**
 * The daily job (src/app/api/cron/keepalive/route.ts): wake the project, purge
 * the trees deleted 30 days ago, record one cron_run Event, then remove
 * Events older than 400 days. Fakes for every step; nothing leaves the process.
 */

function fakes(over: Partial<DailyJobDeps> = {}) {
  const calls: string[] = [];
  const recorded: CronRunProps[] = [];
  const deps: DailyJobDeps = {
    wakeUp: async () => {
      calls.push('wake');
      return true;
    },
    purge: async () => {
      calls.push('purge');
      return { purged: 2, failed: 0 };
    },
    record: async (props) => {
      calls.push('record');
      recorded.push(props);
    },
    purgeOldEvents: async () => {
      calls.push('retention');
    },
    log: () => {},
    ...over,
  };
  return { calls, recorded, deps };
}

test('a run records one cron_run with awake ok and the purge counts, then removes old Events', async () => {
  const { calls, recorded, deps } = fakes();
  expect(await runDailyJob(deps)).toEqual({ awake: true, purge: { purged: 2, failed: 0 } });
  expect(recorded).toEqual([{ awake_ok: true, purged: 2, purge_failed: 0 }]);
  expect(calls).toEqual(['wake', 'purge', 'record', 'retention']);
});

test('a failing purge still records its failed count', async () => {
  const { recorded, deps } = fakes({ purge: async () => ({ purged: 1, failed: 3 }) });
  expect(await runDailyJob(deps)).toEqual({ awake: true, purge: { purged: 1, failed: 3 } });
  expect(recorded).toEqual([{ awake_ok: true, purged: 1, purge_failed: 3 }]);
});

test('a purge that throws counts as one failure and is still recorded', async () => {
  const logged: unknown[][] = [];
  const { recorded, deps } = fakes({
    purge: async () => {
      throw new Error('storage unreachable');
    },
    log: (...a) => logged.push(a),
  });
  expect(await runDailyJob(deps)).toEqual({ awake: true, purge: { purged: 0, failed: 1 } });
  expect(recorded).toEqual([{ awake_ok: true, purged: 0, purge_failed: 1 }]);
  expect(logged).toHaveLength(1);
});

test('a project that did not wake is recorded as not awake', async () => {
  const { recorded, deps } = fakes({ wakeUp: async () => false });
  expect((await runDailyJob(deps)).awake).toBe(false);
  expect(recorded).toEqual([{ awake_ok: false, purged: 2, purge_failed: 0 }]);
});

test('failed recording or retention never changes the result', async () => {
  const logged: unknown[][] = [];
  const { deps } = fakes({
    record: async () => {
      throw new Error('log_event down');
    },
    purgeOldEvents: async () => {
      throw new Error('retention down');
    },
    log: (...a) => logged.push(a),
  });
  expect(await runDailyJob(deps)).toEqual({ awake: true, purge: { purged: 2, failed: 0 } });
  expect(logged).toHaveLength(2);
});
