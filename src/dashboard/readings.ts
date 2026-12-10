/**
 * The Dashboard's reading functions (supabase/README.md, "Dashboard reading
 * functions"): one database function per group, each answering one jsonb
 * document whose type is in ./types.ts (`ReadingResults`). This file says,
 * per group, which function to call and how to check its document; the
 * loader (./load.ts) reads every one of them in parallel, the test-only fetch
 * hook (e2e/fixtures/dashboard.ts) answers every one of them from Debug
 * mode's generator (./debug.ts). Adding a function: its key in
 * `ReadingResults`, its name in `READING_FUNCTIONS`, its check in
 * `READING_CHECKS`, and its part in the generator.
 *
 * Pure: no data, no secret. Server code and tests import it.
 */

import type {
  DeliveredResult,
  DemoResult,
  FunnelCohort,
  FunnelPath,
  FunnelResult,
  FunnelStep,
  GrowthMoreResult,
  HealthResult,
  LandingResult,
  ReadingKey,
  ReadingResults,
  SceneAttempts,
  ServerErrorRoute,
  WindowKey,
} from './types';

/** The database function behind each group (schema christmas_tree). */
export const READING_FUNCTIONS: { readonly [K in ReadingKey]: string } = {
  landing: 'dashboard_landing',
  demo: 'dashboard_demo',
  health: 'dashboard_health',
  growth_more: 'dashboard_growth_more',
  delivered: 'dashboard_delivered',
  funnel: 'dashboard_funnel',
};

export const READING_KEYS = Object.keys(READING_FUNCTIONS) as ReadingKey[];

/** Every reading function takes the same two arguments. */
export interface ReadingArgs {
  /** The LA day the server considers today, YYYY-MM-DD. */
  p_today: string;
  /** The Internal account ids (the Dashboard allowlist). */
  p_internal_ids: string[];
}

export const readingArgs = (today: string, internalIds: readonly string[]): ReadingArgs => ({
  p_today: today,
  p_internal_ids: [...internalIds],
});

/**
 * What a database function's error means for its reading: 'missing' (not
 * applied yet) only when the function itself is not there, PostgREST's
 * PGRST202 or Postgres's undefined_function (42883); anything else, a column
 * or table missing inside it included, is 'error' (读取失败).
 */
export const errorState = (error: { code?: string | null; message: string }): 'missing' | 'error' =>
  error.code === 'PGRST202' || error.code === '42883' ? 'missing' : 'error';

// ---------------------------------------------------------------- checks

/** Whether a value has the expected shape. */
export type Check = (value: unknown) => boolean;

/** One check per key, for every key of T: a key added to a result type must get its check. */
export type Checks<T> = { readonly [K in keyof T]-?: Check };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const isCount: Check = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;

export const isDay: Check = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** An object with exactly these keys, each passing its check. */
export function shape<T>(checks: Checks<T>): Check {
  const keys = Object.keys(checks) as (keyof T & string)[];
  return (v) =>
    isRecord(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => k in v && (checks[k] as Check)(v[k]));
}

const WINDOW_KEYS: readonly WindowKey[] = ['today', '7d', 'launch'];

/** The three windows, each passing `inner`. */
export const windowed = (inner: Check): Check =>
  shape<Record<WindowKey, unknown>>(Object.fromEntries(WINDOW_KEYS.map((w) => [w, inner])) as Checks<Record<WindowKey, unknown>>);

const isSeriesDay = shape<{ day: string; count: number | null }>({ day: isDay, count: (v) => v === null || isCount(v) });

/** 365 consecutive LA days, oldest first. */
export const isSeries: Check = (v) =>
  Array.isArray(v) &&
  v.length === 365 &&
  v.every(isSeriesDay) &&
  v.every((d, i) => i === 0 || Date.parse(`${d.day}T00:00:00Z`) - Date.parse(`${v[i - 1].day}T00:00:00Z`) === 86_400_000);

const isPeopleAndClicks = shape<{ people: number; clicks: number }>({ people: isCount, clicks: isCount });

const isLanding = shape<LandingResult>({
  recording_start: isDay,
  visitors: windowed(shape<LandingResult['visitors']['today']>({ signed_out: isCount, signed_in: isCount, page_views: isCount })),
  sign_in_clicks: windowed(
    shape<LandingResult['sign_in_clicks']['today']>({ hero: isPeopleAndClicks, footer: isPeopleAndClicks, all: isPeopleAndClicks }),
  ),
  sign_in_rate: windowed(shape<LandingResult['sign_in_rate']['today']>({ clicked: isCount, visitors: isCount })),
  visitors_daily: isSeries,
});

const isClickRate = shape<{ clicked: number; visitors: number }>({ clicked: isCount, visitors: isCount });

const isDemo = shape<DemoResult>({
  recording_start: isDay,
  visitors: windowed(shape<DemoResult['visitors']['today']>({ from_landing: isCount, other: isCount, all: isCount })),
  make_own_clicks: windowed(
    shape<DemoResult['make_own_clicks']['today']>({ demo: isPeopleAndClicks, not_found: isPeopleAndClicks, deleted: isPeopleAndClicks }),
  ),
  make_own_rate: windowed(isClickRate),
  landing_to_demo_rate: windowed(isClickRate),
  visitors_daily: isSeries,
});

/** The route templates a server error is recorded with, in the order the screen lists them. */
export const SERVER_ERROR_ROUTES: readonly ServerErrorRoute[] = ['/', '/auth/callback', '/start', '/t/[slug]'];

const isTimestamp: Check = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const orNull = (inner: Check): Check => (v) => v === null || inner(v);
const isBoolean: Check = (v) => typeof v === 'boolean';
const isText: Check = (v) => typeof v === 'string';

const isHealth = shape<HealthResult>({
  recording_start: isDay,
  sign_in: windowed(shape<HealthResult['sign_in']['today']>({ clicked: isCount, succeeded: isCount, in_progress: isCount, failed: isCount })),
  daily_job: shape<HealthResult['daily_job']>({
    last_run_at: orNull(isTimestamp),
    last_awake_at: orNull(isTimestamp),
    last_purged: orNull(isCount),
    last_purge_failed: orNull(isCount),
    awake_late: isBoolean,
    purge_failing: isBoolean,
  }),
  wishlist: windowed(shape<HealthResult['wishlist']['today']>({ opens: isCount, ok: isCount, busy: isCount, full: isCount, failed: isCount })),
  photo_uploads: windowed(
    shape<HealthResult['photo_uploads']['today']>({
      attempts: isCount,
      failed: isCount,
      failures: (v) =>
        Array.isArray(v) &&
        v.every(shape<HealthResult['photo_uploads']['today']['failures'][number]>({ stage: orNull(isText), error: orNull(isText), count: isCount })),
    }),
  ),
  server_errors: windowed(
    shape<HealthResult['server_errors']['today']>({
      '/': isCount,
      '/auth/callback': isCount,
      '/start': isCount,
      '/t/[slug]': isCount,
      other: isCount,
      all: isCount,
    }),
  ),
  server_errors_daily: isSeries,
});

const isCountOrNull: Check = (v) => v === null || isCount(v);

const isSceneAttempts = shape<SceneAttempts>({
  starts: isCount,
  unsupported: isCount,
  not_ready: isCount,
  no_result: isCount,
  p50_ms: isCountOrNull,
  p90_ms: isCountOrNull,
});

const isSceneDevices = shape<GrowthMoreResult['scene']['today']['by_page']['landing']>({ mobile: isSceneAttempts, desktop: isSceneAttempts });

const isGrowthMore = shape<GrowthMoreResult>({
  recording_start: isDay,
  scene: windowed(
    shape<GrowthMoreResult['scene']['today']>({
      all: isSceneAttempts,
      by_page: shape<GrowthMoreResult['scene']['today']['by_page']>({
        landing: isSceneDevices,
        demo: isSceneDevices,
        tree: isSceneDevices,
        owner: isSceneDevices,
      }),
    }),
  ),
  pin: windowed(shape<GrowthMoreResult['pin']['today']>({ shown: isCount, ok: isCount, locked: isCount })),
  pin_locked_now: isCount,
  deletions: windowed(
    shape<GrowthMoreResult['deletions']['today']>({ soft: isCount, permanent: isCount, purge: isCount, restored: isCount }),
  ),
  returning_owners: windowed(shape<GrowthMoreResult['returning_owners']['today']>({ eligible: isCount, returned: isCount })),
});

const isMedian: Check = (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);

const isDelivered = shape<DeliveredResult>({
  recording_start: isDay,
  delivered: windowed(isCount),
  within_72h: windowed(shape<DeliveredResult['within_72h']['today']>({ trees: isCount, delivered: isCount })),
  visitors_per_tree: windowed(shape<DeliveredResult['visitors_per_tree']['today']>({ trees: isCount, median: isMedian })),
  unseen_after_copy: shape<DeliveredResult['unseen_after_copy']>({ copied: isCount, unseen: isCount }),
  delivered_daily: isSeries,
});

const isFunnelStep = shape<FunnelStep>({ people: isCount, median_seconds: isMedian });

const isFunnelPath = shape<FunnelPath>({
  arrived: isCount,
  clicked_sign_in: isFunnelStep,
  signed_up: isFunnelStep,
  first_tree: isFunnelStep,
  first_photo: isFunnelStep,
  delivered: isFunnelStep,
});

const isFunnelCohort = shape<FunnelCohort>({
  day: isDay,
  arrived: isCount,
  clicked_sign_in: isCount,
  signed_up: isCount,
  first_tree: isCount,
  first_photo: isCount,
  delivered: isCount,
  in_progress: isBoolean,
});

const isFunnel = shape<FunnelResult>({
  recording_start: isDay,
  steps: windowed(shape<FunnelResult['steps']['today']>({ all: isFunnelPath, straight: isFunnelPath, via_demo: isFunnelPath })),
  cohorts: windowed((v) => Array.isArray(v) && v.every(isFunnelCohort)),
  copied_link: windowed(shape<FunnelResult['copied_link']['today']>({ first_trees: isCount, copied: isCount })),
});

/** A document of the wrong shape is a failed read, never a partial one. */
export const READING_CHECKS: { readonly [K in ReadingKey]: (doc: unknown) => doc is ReadingResults[K] } = {
  landing: (doc): doc is LandingResult => isLanding(doc),
  demo: (doc): doc is DemoResult => isDemo(doc),
  health: (doc): doc is HealthResult => isHealth(doc),
  growth_more: (doc): doc is GrowthMoreResult => isGrowthMore(doc),
  delivered: (doc): doc is DeliveredResult => isDelivered(doc),
  funnel: (doc): doc is FunnelResult => isFunnel(doc),
};
