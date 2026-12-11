import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * One browser E2E run per machine at a time. Every tree page renders nonstop
 * on the GPU, so two worktrees testing at once slow each other into timeouts
 * that look like real failures (load 100+ on a 10-core Mac). A second run
 * waits here until the first ends. Unit-only runs (`--project=unit`) skip it.
 *
 * The lock is a directory (mkdir is atomic) holding the owner's PID; a lock
 * whose PID is gone is taken over. E2E_NO_LOCK=1 skips it.
 */
const LOCK = join(homedir(), '.cache', 'christmas-tree-e2e.lock');
const isWorker = process.env.TEST_WORKER_INDEX !== undefined;
const unitOnly = process.argv.some((a) => a === '--project=unit') ||
  process.argv.some((a, i) => a === '--project' && process.argv[i + 1] === 'unit');

function owner(): number | null {
  try {
    return Number(readFileSync(join(LOCK, 'pid'), 'utf8')) || null;
  } catch {
    return null;
  }
}

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

if (!isWorker && !unitOnly && !process.env.E2E_NO_LOCK && !process.env.E2E_LOCK_HELD) {
  mkdirSync(join(homedir(), '.cache'), { recursive: true });
  let told = false;
  for (;;) {
    try {
      mkdirSync(LOCK);
      writeFileSync(join(LOCK, 'pid'), String(process.pid));
      break;
    } catch {
      const pid = owner();
      // No pid file 10 s after the directory was made: its maker died between the two steps.
      const made = statSync(LOCK, { throwIfNoEntry: false })?.mtimeMs;
      const orphan = pid === null && made !== undefined && Date.now() - made > 10_000;
      if ((pid !== null && !alive(pid)) || orphan) {
        rmSync(LOCK, { recursive: true, force: true });
        continue;
      }
      if (!told) {
        console.log(`E2E: another run (pid ${pid ?? '?'}) holds ${LOCK}; waiting for it to finish.`);
        told = true;
      }
      sleep(2000);
    }
  }
  process.env.E2E_LOCK_HELD = '1';
  process.on('exit', () => {
    if (owner() === process.pid) rmSync(LOCK, { recursive: true, force: true });
  });
}
