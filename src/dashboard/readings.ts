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

import type { DemoResult, LandingResult, ReadingKey, ReadingResults, WindowKey } from './types';

/** The database function behind each group (schema christmas_tree). */
export const READING_FUNCTIONS: { readonly [K in ReadingKey]: string } = {
  landing: 'dashboard_landing',
  demo: 'dashboard_demo',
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

/** A document of the wrong shape is a failed read, never a partial one. */
export const READING_CHECKS: { readonly [K in ReadingKey]: (doc: unknown) => doc is ReadingResults[K] } = {
  landing: (doc): doc is LandingResult => isLanding(doc),
  demo: (doc): doc is DemoResult => isDemo(doc),
};
