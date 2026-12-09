import { createClient } from '@supabase/supabase-js';
import { eventsMode, type EventsMode } from '../events/mode';
import { recordServerEvent } from '../events/server';
import { purgeForCron } from './purgeDeletedTrees';

export interface CronRunProps {
  awake_ok: boolean;
  purged: number;
  purge_failed: number;
}

/** The daily job's steps, each its own call so a test can stand in for any. */
export interface DailyJobDeps {
  /** One cheap read with the publishable key: true when the project answered. */
  wakeUp(): Promise<boolean>;
  /** The purge of trees deleted more than 30 days ago (never throws in practice; a throw counts as one failure). */
  purge(): Promise<{ purged: number; failed: number }>;
  /** Records the run as one cron_run Event. */
  record(props: CronRunProps): Promise<void>;
  /** Removes Events and their counters older than 400 days (`christmas_tree.purge_old_events`). */
  purgeOldEvents(): Promise<void>;
  log: (...args: unknown[]) => void;
}

/**
 * One daily run: wake the project, purge deleted trees, record the run, then
 * remove Events past their 400 days. Only waking up decides the caller's
 * answer; the other steps log their failures and never throw.
 */
export async function runDailyJob(deps: DailyJobDeps): Promise<{ awake: boolean; purge: { purged: number; failed: number } }> {
  const awake = await deps.wakeUp().catch(() => false);
  const purge = await deps.purge().catch((e: unknown) => {
    deps.log('purge of deleted trees failed', e);
    return { purged: 0, failed: 1 };
  });
  try {
    await deps.record({ awake_ok: awake, purged: purge.purged, purge_failed: purge.failed });
  } catch (e) {
    deps.log('recording the daily job failed', e);
  }
  try {
    await deps.purgeOldEvents();
  } catch (e) {
    deps.log('removing old Events failed', e);
  }
  return { awake, purge };
}

/**
 * The real steps, over the Data API (publishable key to wake up, secret key
 * for the rest). Retention runs only in Production, like every other Events
 * write: elsewhere it is skipped, and a fixture build refuses it outright so
 * its tests never reach the shared database's Events.
 */
export function dailyJobDeps({
  url,
  publishableKey,
  secretKey,
  log = console.error,
  mode = eventsMode(),
  fixtureBuild = process.env.E2E_FIXTURES === '1',
  fetch: fetchImpl,
}: {
  url: string;
  publishableKey: string;
  secretKey: string | undefined;
  log?: (...args: unknown[]) => void;
  mode?: EventsMode;
  fixtureBuild?: boolean;
  /** Stands in for the network in tests (retention only). */
  fetch?: typeof fetch;
}): DailyJobDeps {
  return {
    async wakeUp() {
      const res = await fetch(`${url}/rest/v1/rpc/get_tree`, {
        method: 'POST',
        headers: { apikey: publishableKey, 'Content-Profile': 'christmas_tree', 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'demo' }),
        cache: 'no-store',
      }).catch(() => null);
      return Boolean(res?.ok);
    },
    purge: () => purgeForCron({ url, secretKey, log }),
    record: (props) => recordServerEvent('cron_run', { ...props }),
    async purgeOldEvents() {
      if (mode !== 'production') return;
      if (fixtureBuild) throw new Error('fixture build: Events retention never runs against the database');
      if (!secretKey) throw new Error('SUPABASE_SECRET_KEY is not set');
      const admin = createClient(url, secretKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
      });
      const { error } = await admin.schema('christmas_tree').rpc('purge_old_events');
      if (error) throw new Error(`purge_old_events failed: ${error.message}`);
    },
    log,
  };
}
