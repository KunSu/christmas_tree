import 'server-only';
import { EVENTS, type EventKey } from './catalog';
import { addDays, laDay, median } from './metrics';
import type {
  DashboardSnapshot,
  DeliveredResult,
  DemoResult,
  FunnelCohort,
  FunnelPath,
  FunnelPathKey,
  FunnelResult,
  EventsSummaryReading,
  GrowthMoreResult,
  HealthResult,
  LandingResult,
  PeopleAndClicks,
  PhotoRow,
  ReadingResults,
  Readings,
  SceneAttempts,
  SceneDevice,
  ScenePage,
  SeriesDay,
  ServerErrorRoute,
  SizesReading,
  TreeRow,
  TurnedAwayRow,
  UserRow,
  WindowKey,
  Windowed,
  WishlistRow,
} from './types';

/**
 * Debug mode's sample data (GLOSSARY.md, "Debug mode"): a whole Dashboard
 * snapshot made up for one LA day, in the same types the loader reads, so the
 * same screens and calculations run on it. Server-only, and it reads nothing:
 * no database, no environment, no clock (the day comes in).
 *
 * A plausible year ending on that day: more people around Christmas, quiet
 * in summer, busier at weekends, a few days with nothing at all, and one
 * capacity item over 80%. Seeded by the day, so a day always gives the same
 * data. Nothing happens after 01:00 of that day, so no row is in the future
 * (bar the first hour after midnight) while the day stays the same.
 *
 * Each part of the snapshot draws from its own seeded stream (`streamFor`):
 * a new part (a reading function's result) gets a stream of its own and a
 * function here, and the numbers of every other part stay as they were.
 *
 * Every name is obviously made up and every e-mail is on `debug.example`, a
 * domain reserved for examples. This ships in every build, Production too:
 * it holds no real data and no secret.
 */

export const DEBUG_DOMAIN = 'debug.example';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MB = 1024 ** 2;
const GB = 1024 ** 3;
const YEAR_DAYS = 365;

// ---------------------------------------------------------------- seeding

type Rng = () => number;

/** FNV-1a, 32-bit. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, and the same everywhere. */
function mulberry32(seed: number): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One part's own stream for one day. */
const streamFor = (today: string, part: string): Rng => mulberry32(hash(`debug:${today}:${part}`));

const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));

function weighted<T>(rng: Rng, items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((n, [, w]) => n + w, 0);
  let r = rng() * total;
  for (const [item, w] of items) {
    r -= w;
    if (r < 0) return item;
  }
  return items[items.length - 1][0];
}

const pad4 = (n: number) => String(n).padStart(4, '0');

/** A UUID that says what it is: `deb0000<kind>-…-<n>`. */
const debugId = (kind: 'a' | 'b', n: number) => `deb0000${kind}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

// ---------------------------------------------------------------- time

const LA_HOUR = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', hourCycle: 'h23' });

/** The instant `minute` minutes after midnight of an LA day. */
function laInstant(day: string, minute: number): number {
  // As if Pacific Standard Time (UTC−8); in daylight time the same wall clock is an hour earlier.
  const standard = Date.parse(`${day}T00:00:00Z`) + 8 * HOUR + minute * MINUTE;
  const sameClock = laDay(new Date(standard)) === day && Number(LA_HOUR.format(standard)) === Math.floor(minute / 60);
  return sameClock ? standard : standard - HOUR;
}

/** Nothing in the sample happens after this: 01:00 of the day it is made for. */
const cutoffOf = (today: string) => laInstant(today, 60);

/** A time on `day`: any minute, or within the first hour when `day` is today. */
const timeOn = (rng: Rng, day: string, today: string) => laInstant(day, day === today ? int(rng, 0, 59) : int(rng, 0, 1439));

/** The days of the year ending today, oldest first. */
const yearOf = (today: string) => Array.from({ length: YEAR_DAYS }, (_, i) => addDays(today, i - (YEAR_DAYS - 1)));

/**
 * How busy a day is: a peak around Christmas each December, quiet in
 * summer, busier at weekends.
 */
function busyness(day: string): number {
  const at = Date.parse(`${day}T00:00:00Z`);
  const year = new Date(at).getUTCFullYear();
  const fromPeak = Math.min(...[year - 1, year, year + 1].map((y) => Math.abs(at - Date.UTC(y, 11, 22)) / DAY));
  const weekday = new Date(at).getUTCDay();
  return (0.6 + 7 * Math.exp(-((fromPeak / 12) ** 2))) * (weekday === 0 || weekday === 6 ? 1.3 : 1);
}

/** How many things happen on `day` at a base rate: a few days have none at all. */
function countOn(rng: Rng, day: string, base: number): number {
  if (rng() < 0.05) return 0;
  return Math.round(base * busyness(day) * (0.5 + rng()));
}

// ---------------------------------------------------------------- Wish list

const FIRST_NAMES = ['Sample', 'Fake', 'Mock', 'Pretend'] as const;

const COUNTRIES: readonly (readonly [string | null, number])[] = [
  ['US', 3], ['GB', 4], ['CA', 3], ['DE', 2], ['FR', 2], ['JP', 2], ['AU', 2], ['BR', 1], ['IN', 1], ['MX', 1], [null, 0.5],
];

function wishlistOf(today: string): WishlistRow[] {
  const rng = streamFor(today, 'wishlist');
  const rows: WishlistRow[] = [];
  for (const day of yearOf(today)) {
    for (let k = countOn(rng, day, 3); k > 0; k--) {
      const n = pad4(rows.length + 1);
      const first = FIRST_NAMES[int(rng, 0, FIRST_NAMES.length - 1)];
      rows.push({
        firstName: first,
        lastName: `Person ${n}`,
        email: `${first.toLowerCase()}-${n}@${DEBUG_DOMAIN}`,
        country: weighted(rng, COUNTRIES),
        createdAt: new Date(timeOn(rng, day, today)).toISOString(),
      });
    }
  }
  return rows;
}

// ---------------------------------------------------------------- accounts, Trees, photos

/** The imported Trees' photos (Demo, family, Rose): in the site-wide photo count only. */
const IMPORTED_PHOTOS = 31;
/** A safety net under the 1500 site-wide photos, so that item never passes 80%. */
const PHOTO_BUDGET = 1100;
const TREE_PHOTO_LIMIT = 20;

function accountsOf(today: string): Pick<DashboardSnapshot, 'users' | 'trees' | 'photos'> {
  const rng = streamFor(today, 'accounts');
  const cutoff = cutoffOf(today);
  const users: UserRow[] = [];
  const trees: TreeRow[] = [];
  const photos: PhotoRow[] = [];
  const iso = (ms: number) => new Date(ms).toISOString();

  const addTree = (ownerId: string, createdAt: number) => {
    if (createdAt > cutoff) return;
    const id = debugId('b', trees.length + 1);
    let deletedAt: number | null = null;
    let purgeClaimedAt: number | null = null;
    if (rng() < 0.08) {
      deletedAt = createdAt + int(rng, 1, 20) * DAY + int(rng, 0, 23) * HOUR;
      if (deletedAt > cutoff) deletedAt = null;
      else if (deletedAt + 30 * DAY + 2 * HOUR <= cutoff) purgeClaimedAt = deletedAt + 30 * DAY + 2 * HOUR;
    }
    trees.push({ id, ownerId, createdAt: iso(createdAt), deletedAt: deletedAt === null ? null : iso(deletedAt), purgeClaimedAt: purgeClaimedAt === null ? null : iso(purgeClaimedAt) });

    // The purge takes a Tree's photos with it.
    if (purgeClaimedAt !== null || rng() >= 0.78) return;
    const count = rng() < 0.03 ? TREE_PHOTO_LIMIT : int(rng, 1, 3);
    let at = createdAt + (0.05 + rng() ** 2 * 30) * HOUR;
    for (let k = 0; k < count && at <= cutoff && photos.length < PHOTO_BUDGET; k++) {
      photos.push({ treeId: id });
      at += rng() * 48 * HOUR;
    }
  };

  for (const day of yearOf(today)) {
    for (let k = countOn(rng, day, 1.5); k > 0; k--) {
      const n = users.length + 1;
      const id = debugId('a', n);
      const signedUpAt = timeOn(rng, day, today);
      users.push({ id, email: `owner-${pad4(n)}@${DEBUG_DOMAIN}` });

      // Most make a first Tree, some long after signing up; a few make a second and a third.
      if (rng() >= 0.62) continue;
      const firstAt = signedUpAt + (0.1 + rng() ** 2 * 200) * HOUR;
      addTree(id, firstAt);
      if (rng() >= 0.18) continue;
      const secondAt = firstAt + int(rng, 1, 40) * DAY;
      addTree(id, secondAt);
      if (rng() >= 0.35) continue;
      addTree(id, secondAt + int(rng, 1, 20) * DAY);
    }
  }
  return { users, trees, photos };
}

// ---------------------------------------------------------------- sizes

/** File storage between 82% and 90% of its 1 GB: the one capacity item over 80%. */
function sizesOf(today: string): SizesReading & { state: 'ok' } {
  const rng = streamFor(today, 'sizes');
  return { state: 'ok', dbBytes: Math.round((90 + rng() * 60) * MB), storageBytes: Math.round((0.82 + rng() * 0.08) * GB) };
}

// ---------------------------------------------------------------- Events summary

/** Rough weekly volume per Event name; the rest get a handful. */
const WEEKLY: Partial<Record<EventKey, readonly [number, number]>> = {
  page_view: [2000, 4000],
  tree_view: [300, 700],
  scene_start: [400, 900],
  scene_load: [380, 880],
  click_sign_in: [60, 200],
  click_open_demo: [80, 250],
  auth_result: [50, 180],
};

function eventsSummaryOf(today: string): EventsSummaryReading {
  const rng = streamFor(today, 'events-summary');
  const cutoff = cutoffOf(today);
  const byName = EVENTS.map((e) => {
    const [lo, hi] = WEEKLY[e.key] ?? [5, 120];
    return { name: e.key, count7d: int(rng, lo, hi), lastAt: new Date(cutoff - int(rng, 1, 600) * MINUTE).toISOString() };
  });
  // A few days in the last 30 had visitors turned away; one always did.
  const turnedAway: TurnedAwayRow[] = [{ day: addDays(today, -3), reason: 'server_busy', count: int(rng, 5, 40) }];
  for (let i = 29; i >= 0; i--) {
    if (i === 3 || rng() >= 0.2) continue;
    turnedAway.push({ day: addDays(today, -i), reason: rng() < 0.5 ? 'server_busy' : 'too_frequent', count: int(rng, 1, 25) });
  }
  turnedAway.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return { state: 'ok', byName, turnedAway, eventsBytes: Math.round((25 + rng() * 20) * MB) };
}

// ---------------------------------------------------------------- reading functions

/**
 * The day recording started, in the sample: every reading function's
 * `recording_start`, so 上线以来 and the "not recorded" gap agree across
 * screens. 300 days before today (the spec's "about 300 days ago"), so every
 * 365-day Event trend draws its not-recorded gap before it.
 */
export const debugRecordingStart = (today: string): string => addDays(today, -300);

/** The three windows' first days, as the database's `_dashboard_windows`. */
function windowsOf(today: string): Windowed<string> {
  return { today, '7d': addDays(today, -6), launch: debugRecordingStart(today) };
}

/** One value per window, from the days each window covers. */
function perWindow<T>(today: string, value: (inWindow: (day: string) => boolean) => T): Windowed<T> {
  const from = windowsOf(today);
  const keys: WindowKey[] = ['today', '7d', 'launch'];
  return Object.fromEntries(keys.map((w) => [w, value((day) => day >= from[w] && day <= today)])) as Windowed<T>;
}

/** 365 days ending today, as the database's `_dashboard_series`: null before recording started. */
function seriesOf(today: string, countOnDay: (day: string) => number): SeriesDay[] {
  const start = debugRecordingStart(today);
  return yearOf(today).map((day) => ({ day, count: day < start ? null : countOnDay(day) }));
}

/** Distinct visitors among the rows the filter keeps. */
const distinct = <R extends { visitor: number }>(rows: readonly R[], keep: (r: R) => boolean) =>
  new Set(rows.filter(keep).map((r) => r.visitor)).size;

interface LandingRows {
  views: { day: string; visitor: number; signedIn: boolean }[];
  clicks: { day: string; visitor: number; placement: 'hero' | 'footer' }[];
}

/**
 * 首页: a sample year of landing views and sign-in clicks, as Events would
 * have them (a visitor is a number). Some people come back on later days;
 * signed-in people see no sign-in button, so only signed-out ones click.
 * Today has only its first hour. Other groups read these rows (the same
 * people go on to the Demo tree) but draw nothing from this stream.
 */
function landingRowsOf(today: string): LandingRows {
  const rng = streamFor(today, 'landing');
  const views: LandingRows['views'] = [];
  const clicks: LandingRows['clicks'] = [];
  let next = 1;
  let recent: number[] = [];
  for (const day of yearOf(today)) {
    if (day < debugRecordingStart(today)) continue;
    const share = day === today ? 1 / 24 : 1;
    const arriving = countOn(rng, day, 22);
    // A day with nothing: no one at all, not even people coming back.
    if (arriving === 0) continue;
    const newcomers = Array.from({ length: Math.round(arriving * share) }, () => next++);
    const returning = recent.filter(() => rng() < 0.015 * share);
    for (const visitor of [...newcomers, ...returning]) {
      for (let k = int(rng, 1, 3); k > 0; k--) views.push({ day, visitor, signedIn: false });
      if (rng() >= 0.09) continue;
      const placement = rng() < 0.72 ? 'hero' : 'footer';
      for (let k = rng() < 0.2 ? 2 : 1; k > 0; k--) clicks.push({ day, visitor, placement });
    }
    // Owners back on the landing page, signed in: a smaller crowd of their own.
    for (let k = Math.round(countOn(rng, day, 3) * share); k > 0; k--) views.push({ day, visitor: -int(rng, 1, 400), signedIn: true });
    recent = [...recent.slice(-600), ...newcomers];
  }
  return { views, clicks };
}

/** 首页, counted from its rows the way `dashboard_landing()` counts. */
function landingOf(today: string, { views, clicks }: LandingRows): LandingResult {
  const signedOutByDay = new Map<string, Set<number>>();
  for (const v of views) if (!v.signedIn) signedOutByDay.set(v.day, (signedOutByDay.get(v.day) ?? new Set()).add(v.visitor));
  const signedOutOn = (inWindow: (day: string) => boolean) =>
    new Set(views.filter((v) => !v.signedIn && inWindow(v.day)).map((v) => v.visitor));
  const people = (inWindow: (day: string) => boolean, placement?: 'hero' | 'footer'): PeopleAndClicks => {
    const rows = clicks.filter((c) => inWindow(c.day) && (!placement || c.placement === placement));
    return { people: distinct(rows, () => true), clicks: rows.length };
  };
  return {
    recording_start: debugRecordingStart(today),
    visitors: perWindow(today, (inWindow) => ({
      signed_out: signedOutOn(inWindow).size,
      signed_in: distinct(views, (v) => v.signedIn && inWindow(v.day)),
      page_views: views.filter((v) => inWindow(v.day)).length,
    })),
    sign_in_clicks: perWindow(today, (inWindow) => ({
      hero: people(inWindow, 'hero'),
      footer: people(inWindow, 'footer'),
      all: people(inWindow),
    })),
    sign_in_rate: perWindow(today, (inWindow) => {
      const visitors = signedOutOn(inWindow);
      return { clicked: distinct(clicks, (c) => inWindow(c.day) && visitors.has(c.visitor)), visitors: visitors.size };
    }),
    visitors_daily: seriesOf(today, (day) => signedOutByDay.get(day)?.size ?? 0),
  };
}

type MakeOwnPage = 'demo' | 'not_found' | 'deleted';

/**
 * 示例树: a sample year of Demo tree views and clicks, counted the way
 * `dashboard_demo()` counts. Some of the landing sample's people open the
 * Demo tree from it (signed in or not), others arrive directly; some of
 * either click "Make your own tree", and a few click the same button on a
 * not-found or deleted page. A day with no one on the landing page has no
 * one here either. Draws only from its own stream.
 */
function demoOf(today: string, landing: LandingRows): DemoResult {
  const rng = streamFor(today, 'demo');
  const views: { day: string; visitor: number; fromLanding: boolean }[] = [];
  const openDemo: { day: string; visitor: number; signedIn: boolean }[] = [];
  const makeOwn: { day: string; visitor: number; page: MakeOwnPage }[] = [];
  // Landing visitors are 1, 2, …; signed-in ones negative. Direct visitors start well above them.
  let next = 1_000_000;

  const landingByDay = new Map<string, { visitor: number; signedIn: boolean }[]>();
  for (const v of landing.views) {
    const onDay = landingByDay.get(v.day) ?? [];
    if (!onDay.some((o) => o.visitor === v.visitor)) onDay.push({ visitor: v.visitor, signedIn: v.signedIn });
    landingByDay.set(v.day, onDay);
  }

  for (const day of yearOf(today)) {
    const onLanding = landingByDay.get(day);
    if (!onLanding) continue;
    const share = day === today ? 1 / 24 : 1;
    const arrivals: number[] = [];
    for (const { visitor, signedIn } of onLanding) {
      if (rng() >= (signedIn ? 0.05 : 0.14)) continue;
      openDemo.push({ day, visitor, signedIn });
      // A few leave before the page is up: a click, no Demo tree view.
      if (rng() < 0.06) continue;
      for (let k = int(rng, 1, 2); k > 0; k--) views.push({ day, visitor, fromLanding: true });
      arrivals.push(visitor);
    }
    for (let k = Math.round(countOn(rng, day, 5) * share); k > 0; k--) {
      const visitor = next++;
      views.push({ day, visitor, fromLanding: false });
      arrivals.push(visitor);
    }
    for (const visitor of arrivals) {
      if (rng() >= 0.16) continue;
      for (let k = rng() < 0.25 ? 2 : 1; k > 0; k--) makeOwn.push({ day, visitor, page: 'demo' });
    }
    if (rng() < 0.12 * share) makeOwn.push({ day, visitor: next++, page: 'not_found' });
    if (rng() < 0.05 * share) makeOwn.push({ day, visitor: next++, page: 'deleted' });
  }

  const visitorsOn = (inWindow: (day: string) => boolean) => new Set(views.filter((v) => inWindow(v.day)).map((v) => v.visitor));
  const clicksOn = (inWindow: (day: string) => boolean, page: MakeOwnPage): PeopleAndClicks => {
    const rows = makeOwn.filter((c) => c.page === page && inWindow(c.day));
    return { people: distinct(rows, () => true), clicks: rows.length };
  };
  const byDay = new Map<string, Set<number>>();
  for (const v of views) byDay.set(v.day, (byDay.get(v.day) ?? new Set()).add(v.visitor));

  return {
    recording_start: debugRecordingStart(today),
    visitors: perWindow(today, (inWindow) => {
      const all = visitorsOn(inWindow);
      const fromLanding = new Set(views.filter((v) => v.fromLanding && inWindow(v.day)).map((v) => v.visitor));
      return { from_landing: fromLanding.size, other: all.size - fromLanding.size, all: all.size };
    }),
    make_own_clicks: perWindow(today, (inWindow) => ({
      demo: clicksOn(inWindow, 'demo'),
      not_found: clicksOn(inWindow, 'not_found'),
      deleted: clicksOn(inWindow, 'deleted'),
    })),
    make_own_rate: perWindow(today, (inWindow) => {
      const visitors = visitorsOn(inWindow);
      return { clicked: distinct(makeOwn, (c) => c.page === 'demo' && inWindow(c.day) && visitors.has(c.visitor)), visitors: visitors.size };
    }),
    landing_to_demo_rate: perWindow(today, (inWindow) => {
      const visitors = new Set(landing.views.filter((v) => !v.signedIn && inWindow(v.day)).map((v) => v.visitor));
      return { clicked: distinct(openDemo, (c) => !c.signedIn && inWindow(c.day) && visitors.has(c.visitor)), visitors: visitors.size };
    }),
    visitors_daily: seriesOf(today, (day) => byDay.get(day)?.size ?? 0),
  };
}

const UPLOAD_FAILURES: readonly (readonly [{ stage: string; error: string | null }, number])[] = [
  [{ stage: 'prepare', error: 'unsupported' }, 3],
  [{ stage: 'prepare', error: 'too-large' }, 2],
  [{ stage: 'prepare', error: 'unreadable' }, 1],
  [{ stage: 'upload', error: null }, 3],
  [{ stage: 'insert', error: 'tree_photo_limit' }, 1],
  [{ stage: 'insert', error: 'photo_files_missing' }, 1],
];

const ERROR_ROUTES: readonly (readonly [ServerErrorRoute | 'other', number])[] = [
  ['/', 2], ['/auth/callback', 1], ['/start', 1], ['/t/[slug]', 4], ['other', 1],
];

/**
 * 健康: a sample year of sign-in clicks and results, daily job runs, Wish
 * list opens and results, photo uploads and server errors, counted the way
 * `dashboard_health()` counts, with "now" the sample's cutoff (01:00 today).
 * Most sign-ins succeed within minutes; the daily job runs at 22:00 LA (the
 * cron's 06:00 UTC) and always wakes the database, and its last clean-up
 * failed: the screen's yellow state. No Wish list result is "full": the
 * sample's list is far from 10 000 rows.
 */
function healthOf(today: string): HealthResult {
  const rng = streamFor(today, 'health');
  const start = debugRecordingStart(today);
  const cutoff = cutoffOf(today);
  const clicks: { day: string; at: number; succeededAt: number | null }[] = [];
  const failedSignIns: string[] = [];
  const runs: { at: number; awake: boolean; purged: number; purgeFailed: number }[] = [];
  const wishlist: { day: string; kind: 'open' | 'ok' | 'busy' | 'full' | 'failed' }[] = [];
  const uploads: { day: string; failure: { stage: string; error: string | null } | null }[] = [];
  const errors: { day: string; route: ServerErrorRoute | 'other' }[] = [];

  for (const day of yearOf(today)) {
    if (day < start) continue;
    const share = day === today ? 1 / 24 : 1;
    const scaled = (base: number) => Math.round(countOn(rng, day, base) * share);

    for (let k = scaled(5); k > 0; k--) {
      const at = timeOn(rng, day, today);
      const succeeds = rng() < 0.88;
      clicks.push({ day, at, succeededAt: succeeds ? at + int(rng, 1, 12) * MINUTE : null });
      if (!succeeds && rng() < 0.5) failedSignIns.push(day);
    }

    if (day < today) {
      const old = Date.parse(`${day}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`) > 30 * DAY;
      runs.push({
        at: laInstant(day, 22 * 60) + int(rng, 1, 90) * 1000,
        awake: rng() >= 0.01,
        purged: old && rng() < 0.3 ? int(rng, 1, 2) : 0,
        purgeFailed: rng() < 0.03 ? 1 : 0,
      });
    }

    for (let k = scaled(5); k > 0; k--) {
      wishlist.push({ day, kind: 'open' });
      if (rng() >= 0.7) continue;
      // The site-wide 20-a-minute limit turns people away on the busiest days.
      const busyWeight = busyness(day) > 4 ? 12 : 2;
      wishlist.push({ day, kind: weighted(rng, [['ok', 90], ['busy', busyWeight], ['failed', 2]] as const) });
    }

    for (let k = scaled(4); k > 0; k--) uploads.push({ day, failure: rng() < 0.06 ? weighted(rng, UPLOAD_FAILURES) : null });

    if (rng() < 0.15 * share) for (let k = int(rng, 1, 3); k > 0; k--) errors.push({ day, route: weighted(rng, ERROR_ROUTES) });
  }

  // The last run woke the database, and its clean-up failed.
  const last = runs[runs.length - 1];
  last.awake = true;
  last.purgeFailed = int(rng, 1, 2);
  const lastAwake = runs.filter((r) => r.awake).at(-1)?.at ?? null;
  const startAt = laInstant(start, 0);
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

  const signedIn = (c: (typeof clicks)[number]) => c.succeededAt !== null && c.succeededAt <= cutoff;
  const countIn = <R extends { day: string }>(rows: readonly R[], inWindow: (day: string) => boolean, keep: (r: R) => boolean = () => true) =>
    rows.filter((r) => inWindow(r.day) && keep(r)).length;

  return {
    recording_start: start,
    sign_in: perWindow(today, (inWindow) => ({
      clicked: countIn(clicks, inWindow),
      succeeded: countIn(clicks, inWindow, signedIn),
      in_progress: countIn(clicks, inWindow, (c) => !signedIn(c) && c.at > cutoff - 30 * MINUTE),
      failed: failedSignIns.filter(inWindow).length,
    })),
    daily_job: {
      last_run_at: iso(last.at),
      last_awake_at: iso(lastAwake),
      last_purged: last.purged,
      last_purge_failed: last.purgeFailed,
      awake_late: cutoff > Math.max(lastAwake ?? startAt, startAt) + 26 * HOUR,
      purge_failing: last.purgeFailed > 0,
    },
    wishlist: perWindow(today, (inWindow) => ({
      opens: countIn(wishlist, inWindow, (r) => r.kind === 'open'),
      ok: countIn(wishlist, inWindow, (r) => r.kind === 'ok'),
      busy: countIn(wishlist, inWindow, (r) => r.kind === 'busy'),
      full: countIn(wishlist, inWindow, (r) => r.kind === 'full'),
      failed: countIn(wishlist, inWindow, (r) => r.kind === 'failed'),
    })),
    photo_uploads: perWindow(today, (inWindow) => {
      const failed = uploads.filter((u) => inWindow(u.day) && u.failure !== null).map((u) => u.failure!);
      const kinds = UPLOAD_FAILURES.map(([kind]) => ({ ...kind, count: failed.filter((f) => f === kind).length }))
        .filter((f) => f.count > 0)
        .sort((a, b) => b.count - a.count || a.stage.localeCompare(b.stage) || Number(a.error === null) - Number(b.error === null) || (a.error ?? '').localeCompare(b.error ?? ''));
      return { attempts: countIn(uploads, inWindow), failed: failed.length, failures: kinds };
    }),
    server_errors: perWindow(today, (inWindow) => {
      const of = (route: ServerErrorRoute | 'other') => countIn(errors, inWindow, (e) => e.route === route);
      return { '/': of('/'), '/auth/callback': of('/auth/callback'), '/start': of('/start'), '/t/[slug]': of('/t/[slug]'), other: of('other'), all: countIn(errors, inWindow) };
    }),
    server_errors_daily: seriesOf(today, (day) => errors.filter((e) => e.day === day).length),
  };
}

/** `percentile_cont` of ascending values, rounded to a whole ms as the database rounds it; null for none. */
function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const at = p * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return Math.round(sorted[lo] + (at - lo) * (sorted[hi] - sorted[lo]));
}

/** Rough daily 3D scene starts per page at a base rate. */
const SCENE_BASE: Record<ScenePage, number> = { landing: 22, demo: 8, tree: 18, owner: 4 };
const SCENE_PAGES = Object.keys(SCENE_BASE) as ScenePage[];

/**
 * 增长 beside the Delivered trees: a sample year of 3D scene attempts, PIN
 * pairs, deletes and Owners coming back, as Events would have them, counted
 * the way `dashboard_growth_more()` counts. Phones fail and load slower than
 * desktops; a few starts never report. Today has only its first hour.
 */
function growthMoreOf(today: string): GrowthMoreResult {
  const rng = streamFor(today, 'growth-more');
  const start = debugRecordingStart(today);
  const days = yearOf(today).filter((day) => day >= start);
  const share = (day: string) => (day === today ? 1 / 24 : 1);
  const many = (day: string, base: number) => Math.round(countOn(rng, day, base) * share(day));
  /** Under one a day: rounding would leave none outside December, so the fraction is a chance. */
  const few = (day: string, base: number) => {
    const expected = base * busyness(day) * share(day);
    return Math.floor(expected) + (rng() < expected % 1 ? 1 : 0);
  };

  type Attempt = { day: string; page: ScenePage; device: SceneDevice; result: 'ok' | 'unsupported' | 'not_ready_15s' | null; ms: number };
  const attempts: Attempt[] = [];
  const pins: { day: string; ok: boolean; locked: boolean }[] = [];
  const deletions: { day: string; kind: 'soft' | 'permanent' | 'purge' | 'restored' }[] = [];
  const owners: { first: string; back: string[] }[] = [];
  for (const day of days) {
    for (const page of SCENE_PAGES) {
      for (let k = many(day, SCENE_BASE[page]); k > 0; k--) {
        const device: SceneDevice = rng() < 0.6 ? 'mobile' : 'desktop';
        const r = rng();
        const result =
          r < 0.02 ? 'unsupported' : r < (device === 'mobile' ? 0.07 : 0.04) ? 'not_ready_15s' : r < (device === 'mobile' ? 0.11 : 0.07) ? null : 'ok';
        const ms = result === 'not_ready_15s' ? 15_000 : Math.round((device === 'mobile' ? 900 : 500) + rng() ** 2 * 7000);
        attempts.push({ day, page, device, result, ms });
      }
    }
    for (let k = many(day, 4); k > 0; k--) {
      const ok = rng() < 0.8;
      pins.push({ day, ok, locked: !ok && rng() < 0.3 });
    }
    for (const [kind, base] of [['soft', 0.4], ['permanent', 0.2], ['purge', 0.15], ['restored', 0.1]] as const) {
      for (let k = few(day, base); k > 0; k--) deletions.push({ day, kind });
    }
    for (let k = many(day, 1.5); k > 0; k--) {
      const back: string[] = [];
      if (rng() < 0.4) {
        for (let n = int(rng, 1, 4), at = day; n > 0; n--) {
          at = addDays(at, int(rng, 1, 30));
          if (at <= today) back.push(at);
        }
      }
      owners.push({ first: day, back });
    }
  }

  const sceneRow = (rows: readonly Attempt[]): SceneAttempts => {
    const shown = rows.filter((a) => a.result === 'ok').map((a) => a.ms).sort((a, b) => a - b);
    return {
      starts: rows.length,
      unsupported: rows.filter((a) => a.result === 'unsupported').length,
      not_ready: rows.filter((a) => a.result === 'not_ready_15s').length,
      no_result: rows.filter((a) => a.result === null).length,
      p50_ms: percentile(shown, 0.5),
      p90_ms: percentile(shown, 0.9),
    };
  };
  const eligible = owners.filter((o) => o.first <= addDays(today, -7));
  return {
    recording_start: start,
    scene: perWindow(today, (inWindow) => {
      const rows = attempts.filter((a) => inWindow(a.day));
      const ofPage = (page: ScenePage) => ({
        mobile: sceneRow(rows.filter((a) => a.page === page && a.device === 'mobile')),
        desktop: sceneRow(rows.filter((a) => a.page === page && a.device === 'desktop')),
      });
      return { all: sceneRow(rows), by_page: { landing: ofPage('landing'), demo: ofPage('demo'), tree: ofPage('tree'), owner: ofPage('owner') } };
    }),
    pin: perWindow(today, (inWindow) => {
      const rows = pins.filter((p) => inWindow(p.day));
      return { shown: rows.length, ok: rows.filter((p) => p.ok).length, locked: rows.filter((p) => p.locked).length };
    }),
    pin_locked_now: int(rng, 1, 3),
    deletions: perWindow(today, (inWindow) => {
      const of = (kind: (typeof deletions)[number]['kind']) => deletions.filter((d) => d.kind === kind && inWindow(d.day)).length;
      return { soft: of('soft'), permanent: of('permanent'), purge: of('purge'), restored: of('restored') };
    }),
    returning_owners: perWindow(today, (inWindow) => ({
      eligible: eligible.length,
      returned: eligible.filter((o) => o.back.some(inWindow)).length,
    })),
  };
}

/**
 * 被送达的树: a sample year of Trees, as their Events would have them (made,
 * link first copied, first opened by someone other than the Owner, how many
 * people opened it, deleted since), counted the way `dashboard_delivered()`
 * counts. Most links go out within a day and most are opened soon after;
 * some never are. A first view is cut to the hour, as tree views are stored,
 * and anything after 01:00 today has not happened yet: that is "now", which
 * the 72 and 48 hours are counted to.
 */
function deliveredOf(today: string): DeliveredResult {
  const rng = streamFor(today, 'delivered');
  const cutoff = cutoffOf(today);
  const start = debugRecordingStart(today);
  const trees: { madeAt: number; madeDay: string; copiedAt: number | null; deliveredAt: number | null; visitors: number; deleted: boolean }[] = [];
  for (const day of yearOf(today)) {
    if (day < start) continue;
    for (let k = Math.round(countOn(rng, day, 1.6) * (day === today ? 1 / 24 : 1)); k > 0; k--) {
      const madeAt = timeOn(rng, day, today);
      const copiedAt = rng() < 0.7 ? madeAt + (0.1 + rng() ** 2 * 40) * HOUR : null;
      // Opened after the link went out (or, without a copy, shared some other way).
      const opened = copiedAt !== null ? rng() < 0.82 : rng() < 0.15;
      const openedAt = opened ? (copiedAt ?? madeAt) + (0.2 + rng() ** 3 * 150) * HOUR : null;
      const deliveredAt = openedAt === null ? null : Math.floor(openedAt / HOUR) * HOUR;
      trees.push({
        madeAt,
        madeDay: day,
        copiedAt: copiedAt !== null && copiedAt <= cutoff ? copiedAt : null,
        deliveredAt: deliveredAt !== null && deliveredAt <= cutoff ? deliveredAt : null,
        visitors: 1 + Math.floor(rng() ** 2.5 * 9),
        deleted: rng() < 0.06,
      });
    }
  }

  const delivered = trees.filter((t) => t.deliveredAt !== null).map((t) => ({ ...t, day: laDay(new Date(t.deliveredAt!)) }));
  const perDay = new Map<string, number>();
  for (const t of delivered) perDay.set(t.day, (perDay.get(t.day) ?? 0) + 1);
  const cohort = trees.filter((t) => t.madeAt + 72 * HOUR <= cutoff);
  const copied = trees.filter((t) => !t.deleted && t.copiedAt !== null && t.copiedAt + 48 * HOUR <= cutoff);
  return {
    recording_start: start,
    delivered: perWindow(today, (inWindow) => delivered.filter((t) => inWindow(t.day)).length),
    within_72h: perWindow(today, (inWindow) => {
      const made = cohort.filter((t) => inWindow(t.madeDay));
      return { trees: made.length, delivered: made.filter((t) => t.deliveredAt !== null && t.deliveredAt <= t.madeAt + 72 * HOUR).length };
    }),
    visitors_per_tree: perWindow(today, (inWindow) => {
      const shown = delivered.filter((t) => inWindow(t.day));
      return { trees: shown.length, median: median(shown.map((t) => t.visitors)) };
    }),
    unseen_after_copy: { copied: copied.length, unseen: copied.filter((t) => t.deliveredAt === null).length },
    delivered_daily: seriesOf(today, (day) => perDay.get(day) ?? 0),
  };
}

interface Journey {
  /** The first landing view of each LA day the visitor came, oldest first. */
  visits: { day: string; at: number }[];
  /** Sign-in clicks, oldest first. */
  clicks: number[];
  /** "Make your own tree" on the Demo tree, or null. */
  demoAt: number | null;
  /** The landing view that button led back to, when it came after the first visit's; else null. */
  backAt: number | null;
  signUpAt: number | null;
  treeAt: number | null;
  photoAt: number | null;
  copiedAt: number | null;
  /** The first view by someone other than the Owner, cut to the hour as tree views are stored. */
  openedAt: number | null;
}

/**
 * Last touch, as `dashboard_funnel()` infers it: the visitor's last landing view at or before
 * `until` (the sign-in click, or the arrival) came from the Demo tree when it is the first
 * landing view after "Make your own tree" there, earlier on that view's LA day.
 */
function viaDemoOf(j: Journey, until: number): boolean {
  const demoAt = j.demoAt;
  const views = [...j.visits.map((v) => v.at), ...(j.backAt === null ? [] : [j.backAt])].filter((at) => at <= until);
  if (demoAt === null || views.length === 0) return false;
  const last = Math.max(...views);
  const firstAfter = views.every((at) => at === last || at < demoAt);
  return demoAt < last && firstAfter && laDay(new Date(demoAt)) === laDay(new Date(last));
}

/**
 * 新树主转化: the landing sample's signed-out visitors (the same people, on
 * the same days, with the same sign-in clicks) followed through the funnel,
 * as Events would have them, counted the way `dashboard_funnel()` counts.
 * About half of those who click make a new account, most of those a first
 * Tree, most of those a photo, and most of those Trees are opened; some came
 * through the Demo tree first. Nothing after 01:00 today has happened, so the
 * last 7 days' groups are still in progress. Draws only from its own stream.
 */
function funnelOf(today: string, landing: LandingRows): FunnelResult {
  const rng = streamFor(today, 'funnel');
  const cutoff = cutoffOf(today);
  const happened = (at: number | null) => (at !== null && at <= cutoff ? at : null);

  const journeys = new Map<number, Journey>();
  for (const v of landing.views) {
    if (v.signedIn) continue;
    const j = journeys.get(v.visitor) ?? { visits: [], clicks: [], demoAt: null, backAt: null, signUpAt: null, treeAt: null, photoAt: null, copiedAt: null, openedAt: null };
    if (!j.visits.some((x) => x.day === v.day)) j.visits.push({ day: v.day, at: timeOn(rng, v.day, today) });
    journeys.set(v.visitor, j);
  }
  for (const c of landing.clicks) {
    const j = journeys.get(c.visitor)!;
    const visit = j.visits.find((x) => x.day === c.day)!;
    const at = happened(visit.at + int(rng, 1, 20) * MINUTE);
    if (at !== null) j.clicks.push(at);
  }
  for (const j of journeys.values()) {
    j.clicks.sort((a, b) => a - b);
    // The usual way through the Demo tree: from the landing page to the Demo tree, "Make your own
    // tree" there, back to the landing page, then sign in (some click sign in before going back).
    // Others open the Demo tree first and arrive on the landing page from that button.
    if (rng() < 0.1) {
      if (rng() < 0.6) {
        j.demoAt = happened(j.visits[0].at + int(rng, 1, 10) * MINUTE);
        j.backAt = j.demoAt === null ? null : happened(j.demoAt + MINUTE);
      } else {
        j.demoAt = j.visits[0].at - int(rng, 1, 10) * MINUTE;
      }
    }
    if (j.clicks.length === 0 || rng() >= 0.55) continue;
    j.signUpAt = happened(j.clicks[0] + int(rng, 1, 6) * MINUTE);
    if (j.signUpAt === null || rng() >= 0.7) continue;
    j.treeAt = happened(j.signUpAt + (0.05 + rng() ** 2 * 200) * HOUR);
    if (j.treeAt === null) continue;
    j.photoAt = rng() < 0.8 ? happened(j.treeAt + (0.05 + rng() ** 2 * 30) * HOUR) : null;
    j.copiedAt = rng() < 0.7 ? happened(j.treeAt + (0.1 + rng() ** 2 * 40) * HOUR) : null;
    if (rng() < 0.75) j.openedAt = happened(Math.floor(((j.photoAt ?? j.treeAt) + (0.2 + rng() ** 3 * 150) * HOUR) / HOUR) * HOUR);
  }

  const seconds = (from: number, to: number) => Math.max(0, (to - from) / 1000);
  type Step = Exclude<keyof FunnelPath, 'arrived'>;
  const STEPS: readonly Step[] = ['clicked_sign_in', 'signed_up', 'first_tree', 'first_photo', 'delivered'];
  /** Each visitor arriving in the window, with the time of each step they reached (in order, within 7 days). */
  const reachedIn = (inWindow: (day: string) => boolean) => {
    const rows: { day: string; viaDemo: boolean; copied: boolean; times: (number | null)[] }[] = [];
    for (const j of journeys.values()) {
      const arrival = j.visits.find((x) => inWindow(x.day));
      if (!arrival) continue;
      const until = arrival.at + 7 * DAY;
      const within = (at: number | null, after: number | null) => (after !== null && at !== null && at >= after && at <= until ? at : null);
      const clicked = j.clicks.find((c) => c >= arrival.at && c <= until) ?? null;
      const signedUp = within(j.signUpAt, clicked);
      const tree = within(j.treeAt, signedUp);
      const photo = within(j.photoAt, tree);
      // Not before the photo, though in its hour counts: tree views are cut to the hour.
      const delivered = within(j.openedAt, photo === null ? null : Math.floor(photo / HOUR) * HOUR);
      rows.push({
        day: arrival.day,
        viaDemo: viaDemoOf(j, clicked ?? arrival.at),
        copied: within(j.copiedAt, tree) !== null,
        times: [arrival.at, clicked, signedUp, tree, photo, delivered],
      });
    }
    return rows;
  };
  const pathOf = (rows: ReturnType<typeof reachedIn>): FunnelPath => {
    const path = { arrived: rows.length } as FunnelPath;
    STEPS.forEach((step, i) => {
      const reached = rows.filter((r) => r.times[i + 1] !== null);
      path[step] = { people: reached.length, median_seconds: median(reached.map((r) => seconds(r.times[i]!, r.times[i + 1]!))) };
    });
    return path;
  };
  const PATHS: readonly FunnelPathKey[] = ['all', 'straight', 'via_demo'];
  const inProgressFrom = addDays(today, -7);

  return {
    recording_start: debugRecordingStart(today),
    steps: perWindow(today, (inWindow) => {
      const rows = reachedIn(inWindow);
      const of = (key: FunnelPathKey) => rows.filter((r) => key === 'all' || (key === 'via_demo') === r.viaDemo);
      return Object.fromEntries(PATHS.map((key) => [key, pathOf(of(key))])) as Record<FunnelPathKey, FunnelPath>;
    }),
    cohorts: perWindow(today, (inWindow) => {
      const byDay = new Map<string, FunnelCohort>();
      for (const r of reachedIn(inWindow)) {
        const c = byDay.get(r.day) ?? {
          day: r.day,
          arrived: 0,
          clicked_sign_in: 0,
          signed_up: 0,
          first_tree: 0,
          first_photo: 0,
          delivered: 0,
          in_progress: r.day >= inProgressFrom,
        };
        c.arrived += 1;
        STEPS.forEach((step, i) => {
          if (r.times[i + 1] !== null) c[step] += 1;
        });
        byDay.set(r.day, c);
      }
      return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    }),
    copied_link: perWindow(today, (inWindow) => {
      const firstTrees = reachedIn(inWindow).filter((r) => r.times[3] !== null);
      return { first_trees: firstTrees.length, copied: firstTrees.filter((r) => r.copied).length };
    }),
  };
}

/**
 * Every reading function's result for one LA day, as the database would
 * answer it: what Debug mode shows, and what the test-only fetch hook answers
 * the real reading path with (e2e/fixtures/dashboard.ts).
 */
export function debugReadings(today: string): ReadingResults {
  const landing = landingRowsOf(today);
  return { landing: landingOf(today, landing), demo: demoOf(today, landing), health: healthOf(today), growth_more: growthMoreOf(today), delivered: deliveredOf(today), funnel: funnelOf(today, landing) };
}

// ---------------------------------------------------------------- the snapshot

/** The whole sample snapshot for one LA day (YYYY-MM-DD). */
export function debugSnapshot(today: string): DashboardSnapshot {
  const wishlist = wishlistOf(today);
  const { users, trees, photos } = accountsOf(today);
  const results = debugReadings(today);
  const readings = Object.fromEntries(
    Object.entries(results).map(([key, result]) => [key, { state: 'ok', result }]),
  ) as Readings;
  return {
    wishlist,
    users,
    trees,
    photos,
    sitePhotoCount: photos.length + IMPORTED_PHOTOS,
    sizes: sizesOf(today),
    eventsSummary: eventsSummaryOf(today),
    readings,
  };
}
