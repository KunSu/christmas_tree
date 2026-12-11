/**
 * The Dashboard's two contracts.
 *
 * DashboardSnapshot: what the server-only loader reads from Supabase, already
 * stripped to the columns the numbers need. Never contains a tree slug, tree
 * name, notes, photo path, PIN, IP or user agent.
 *
 * DashboardView: what the pure metrics function makes of a snapshot for one
 * time window. Everything the UI shows comes from here or from the catalog;
 * the UI does no arithmetic of its own beyond formatting.
 */

import type { EventKey, MetricKey } from './catalog';

// ---------------------------------------------------------------- snapshot

export interface WishlistRow {
  firstName: string;
  lastName: string;
  email: string;
  /** ISO 3166-1 alpha-2, or null for rows from before the country column. */
  country: string | null;
  /** ISO timestamp. */
  createdAt: string;
}

export interface UserRow {
  id: string;
  /** Used only to recognise the automated tests' throwaway accounts; never shown. */
  email: string | null;
}

/** Trees made through the product: the imported ones are filtered out in the query. */
export interface TreeRow {
  id: string;
  ownerId: string;
  createdAt: string;
  deletedAt: string | null;
  /** Set once the purge has taken the tree: it no longer holds its owner's place. */
  purgeClaimedAt: string | null;
}

/** Photos of the trees in `trees` only. */
export interface PhotoRow {
  treeId: string;
}

export type SizesReading =
  | { state: 'ok'; dbBytes: number; storageBytes: number }
  /** The sizes function does not exist yet: the migration is not applied. */
  | { state: 'missing' }
  | { state: 'error' };

/** One Event name's reading from `christmas_tree.events_summary()`. */
export interface EventSummaryRow {
  name: string;
  /** Real (not is_test, not is_bot) Events in the last 7 days. */
  count7d: number;
  /** ISO timestamp of the newest real Event of this name, or null when there is none. */
  lastAt: string | null;
}

export interface TurnedAwayRow {
  /** LA calendar day, YYYY-MM-DD. */
  day: string;
  reason: 'server_busy' | 'too_frequent';
  count: number;
}

export type EventsSummaryReading =
  | { state: 'ok'; byName: EventSummaryRow[]; turnedAway: TurnedAwayRow[]; eventsBytes: number }
  /** The summary function does not exist yet: the migration is not applied. */
  | { state: 'missing' }
  | { state: 'error' };

// ------------------------------------------------- reading functions

/**
 * The Event-based numbers come from one database function per Dashboard
 * group (supabase/README.md, "Dashboard reading functions"). Each result type
 * below is the function's jsonb document key for key, as the database writes
 * it (snake_case); the server's reader checks a document against it
 * (./readings.ts) and Debug mode's generator (./debug.ts) builds the same, so
 * a change to one breaks the build until the other follows.
 */

/** One value per window. For Event-based numbers 'launch' starts on the recording start day. */
export type Windowed<T> = Record<WindowKey, T>;

/** One LA day of a 365-day series. */
export interface SeriesDay {
  /** YYYY-MM-DD. */
  day: string;
  /** null: before recording started (not recorded), never the same as 0. */
  count: number | null;
}

export interface PeopleAndClicks {
  /** Distinct Visitor IDs. */
  people: number;
  clicks: number;
}

/** `christmas_tree.dashboard_landing(p_today, p_internal_ids)`. */
export interface LandingResult {
  /** First recorded LA day, YYYY-MM-DD. */
  recording_start: string;
  visitors: Windowed<{ signed_out: number; signed_in: number; page_views: number }>;
  /** hero = the top button, footer = the bottom one. */
  sign_in_clicks: Windowed<{ hero: PeopleAndClicks; footer: PeopleAndClicks; all: PeopleAndClicks }>;
  /** Signed-out landing visitors who clicked sign in, of all signed-out landing visitors. */
  sign_in_rate: Windowed<{ clicked: number; visitors: number }>;
  /** Signed-out landing visitors per day. */
  visitors_daily: SeriesDay[];
}

/** `christmas_tree.dashboard_demo(p_today, p_internal_ids)`. */
export interface DemoResult {
  /** First recorded LA day, YYYY-MM-DD. */
  recording_start: string;
  /** Demo tree page visitors: from_landing had a view through the landing page's link in the window, other the rest. */
  visitors: Windowed<{ from_landing: number; other: number; all: number }>;
  /** "Make your own tree": only demo is the Demo tree's; the not-found and deleted pages are counted apart. */
  make_own_clicks: Windowed<{ demo: PeopleAndClicks; not_found: PeopleAndClicks; deleted: PeopleAndClicks }>;
  /** Demo tree visitors who clicked it there, of all Demo tree visitors. */
  make_own_rate: Windowed<{ clicked: number; visitors: number }>;
  /** Signed-out landing visitors who opened the Demo tree, of all signed-out landing visitors. */
  landing_to_demo_rate: Windowed<{ clicked: number; visitors: number }>;
  /** Demo tree visitors per day. */
  visitors_daily: SeriesDay[];
}

/** The four route templates a server error is recorded with (readings.ts `SERVER_ERROR_ROUTES`); anything else is 'other'. */
export type ServerErrorRoute = '/' | '/auth/callback' | '/start' | '/t/[slug]';

/** One failure kind of photo uploads: its stage and error code (null when none was sent). */
export interface UploadFailure {
  stage: string | null;
  error: string | null;
  count: number;
}

/** `christmas_tree.dashboard_health(p_today, p_internal_ids)`. "Now" is the end of p_today, or now while it lasts. */
export interface HealthResult {
  /** First recorded LA day, YYYY-MM-DD. */
  recording_start: string;
  /**
   * Grouped by each Visitor ID's first sign-in click in the window: succeeded
   * = signed in on the same Visitor ID within 30 minutes of it; in_progress =
   * not yet, and clicked less than 30 minutes ago; failed = failed sign-in
   * results (Events, not people).
   */
  sign_in: Windowed<{ clicked: number; succeeded: number; in_progress: number; failed: number }>;
  /** The current state (ISO timestamps). */
  daily_job: {
    last_run_at: string | null;
    /** The last run that woke the database. */
    last_awake_at: string | null;
    last_purged: number | null;
    last_purge_failed: number | null;
    /** Red: more than 26 hours without a successful wake-up. */
    awake_late: boolean;
    /** Yellow: the last run's clean-up failed. */
    purge_failing: boolean;
  };
  wishlist: Windowed<{ opens: number; ok: number; busy: number; full: number; failed: number }>;
  /** One attempt per file; failures most first. */
  photo_uploads: Windowed<{ attempts: number; failed: number; failures: UploadFailure[] }>;
  server_errors: Windowed<Record<ServerErrorRoute | 'other' | 'all', number>>;
  /** Server errors per day. */
  server_errors_daily: SeriesDay[];
}

/** The pages that show a 3D scene, as its Events name them. */
export type ScenePage = 'landing' | 'demo' | 'tree' | 'owner';
export type SceneDevice = 'mobile' | 'desktop';

/** One row of 3D scene attempts. */
export interface SceneAttempts {
  /** scene_start: every attempt, with or without a result. */
  starts: number;
  /** No WebGL. */
  unsupported: number;
  /** Not shown within 15 seconds. */
  not_ready: number;
  /** A start with no result (the page was left first). */
  no_result: number;
  /** Time to show it, of the shown ones; null when none was. */
  p50_ms: number | null;
  p90_ms: number | null;
}

/** `christmas_tree.dashboard_growth_more(p_today, p_internal_ids)`: the growth group beside its Delivered trees. */
export interface GrowthMoreResult {
  /** First recorded LA day, YYYY-MM-DD. */
  recording_start: string;
  scene: Windowed<{ all: SceneAttempts; by_page: Record<ScenePage, Record<SceneDevice, SceneAttempts>> }>;
  /** Visitor x Tree pairs: saw the PIN page; of them, got it right; got the Tree locked. */
  pin: Windowed<{ shown: number; ok: number; locked: number }>;
  /** Counted Trees, not deleted, locked right now (from the table). */
  pin_locked_now: number;
  /** Delete, Delete permanently, the 30-day clean-up, Restore. */
  deletions: Windowed<{ soft: number; permanent: number; purge: number; restored: number }>;
  /** Owners whose first Tree is at least 7 days old; of them, active in the window on another day. */
  returning_owners: Windowed<{ eligible: number; returned: number }>;
}

/**
 * `christmas_tree.dashboard_delivered(p_today, p_internal_ids)`: the north
 * star, the growth group's first part. "At least 72 / 48 hours" is counted
 * to 00:00 LA of today.
 */
export interface DeliveredResult {
  /** First recorded LA day, YYYY-MM-DD. */
  recording_start: string;
  /** Trees first Delivered in the window, each once. */
  delivered: Windowed<number>;
  /** trees: made in the window at least 72 hours before today; delivered: of those, Delivered within 72 hours of being made. */
  within_72h: Windowed<{ trees: number; delivered: number }>;
  /** Of the Trees first Delivered in the window: how many, and the median of their non-Owner visitors (null without any). */
  visitors_per_tree: Windowed<{ trees: number; median: number | null }>;
  /** Now, not windowed: live Trees whose link was first copied at least 48 hours ago, and those of them nobody has opened. */
  unseen_after_copy: { copied: number; unseen: number };
  /** Newly Delivered trees per day. */
  delivered_daily: SeriesDay[];
}

/** One funnel step: people who reached it, and the median seconds since the step before (null without any). */
export interface FunnelStep {
  people: number;
  median_seconds: number | null;
}

/** The six steps of one path, from arriving on the landing page to the first Tree Delivered. */
export interface FunnelPath {
  /** Signed-out Visitor IDs whose first landing view in the window was that day. */
  arrived: number;
  clicked_sign_in: FunnelStep;
  /** Signed in to an account this sign-in created. */
  signed_up: FunnelStep;
  /** That account's first Tree. */
  first_tree: FunnelStep;
  /** That Tree's first photo. */
  first_photo: FunnelStep;
  /** That Tree Delivered, by the north star's rule. */
  delivered: FunnelStep;
}

/** straight: to the landing page; via_demo: the deciding landing view (the last at or before the sign-in click, else the arriving one) is the first after "Make your own tree" on the Demo tree earlier that LA day. */
export type FunnelPathKey = 'all' | 'straight' | 'via_demo';

/** The people who arrived on one LA day, with each step they reached within their 7 days. */
export interface FunnelCohort {
  day: string;
  arrived: number;
  clicked_sign_in: number;
  signed_up: number;
  first_tree: number;
  first_photo: number;
  delivered: number;
  /** Younger than 7 full days: not final. */
  in_progress: boolean;
}

/**
 * `christmas_tree.dashboard_funnel(p_today, p_internal_ids)`: the new-Owner
 * funnel. Every step counts within 7 days of arriving, after the step before.
 */
export interface FunnelResult {
  /** First recorded LA day, YYYY-MM-DD. */
  recording_start: string;
  steps: Windowed<Record<FunnelPathKey, FunnelPath>>;
  /** Oldest first; only days someone arrived. */
  cohorts: Windowed<FunnelCohort[]>;
  /** first_trees: step 4's people; copied: those whose link was copied within the same 7 days. */
  copied_link: Windowed<{ first_trees: number; copied: number }>;
}

/** Every reading function's result, by Dashboard group. A new function adds its key here. */
export interface ReadingResults {
  landing: LandingResult;
  demo: DemoResult;
  health: HealthResult;
  growth_more: GrowthMoreResult;
  delivered: DeliveredResult;
  funnel: FunnelResult;
}

export type ReadingKey = keyof ReadingResults;

/** A reading function's read, in the same three states as the sizes and the Events summary. */
export type Reading<T> =
  | { state: 'ok'; result: T }
  /** The function does not exist yet: its migration is not applied. */
  | { state: 'missing' }
  | { state: 'error' };

export type Readings = { [K in ReadingKey]: Reading<ReadingResults[K]> };

export interface DashboardSnapshot {
  wishlist: WishlistRow[];
  users: UserRow[];
  trees: TreeRow[];
  photos: PhotoRow[];
  /** Every photo row on the site, imported trees included: what the 1500 limit counts. */
  sitePhotoCount: number;
  sizes: SizesReading;
  eventsSummary: EventsSummaryReading;
  /** The reading functions' results, each read on its own: one failing marks only its own metrics. */
  readings: Readings;
}

export type LoadResult =
  | { state: 'ok'; snapshot: DashboardSnapshot }
  /** SUPABASE_SECRET_KEY (or the project URL) is not set on the server. */
  | { state: 'no-secret-key' }
  | { state: 'error' };

// ---------------------------------------------------------------- view

/** Global time window. Applies to flow numbers only. */
export type WindowKey = 'today' | '7d' | 'launch';

/** none = fine (no colour); warn = yellow; alert = red. Always shown with an icon and a word. */
export type Status = 'none' | 'warn' | 'alert';

export interface AttentionItem {
  metric: MetricKey;
  status: Exclude<Status, 'none'>;
  /** 关注项: plain label of what is flagged, e.g. "照片（全站）". */
  label: string;
  /** 读数: the reading, e.g. "1 230 / 1 500（82%）". */
  reading: string;
  /** 发生了什么: one sentence. */
  what: string;
}

export interface WishlistDisplayRow {
  firstName: string;
  lastName: string;
  email: string;
  countryCode: string | null;
  /** English name from the countries list, or "Unknown". */
  countryName: string;
  joinedAt: string;
}

export interface CountryRow {
  /** null = Unknown. */
  code: string | null;
  name: string;
  count: number;
  /** 0..1 of the total. */
  share: number;
  /** Joined in the last 7 LA days including today. */
  new7d: number;
  /** True for US: highlighted and flagged. */
  flagged: boolean;
}

export interface DayCount {
  /** LA calendar day, YYYY-MM-DD. */
  day: string;
  count: number;
}

export type CapacityKey = 'sitePhotos' | 'wishlistRows' | 'fileStorage' | 'database';

export interface CapacityItem {
  key: CapacityKey;
  label: string;
  /** null when it cannot be read (sizes missing or failed). */
  used: number | null;
  limit: number;
  unit: 'count' | 'bytes';
  /** used / limit, or null when unreadable. */
  ratio: number | null;
  status: Status;
  /** Set when used is null: "迁移未应用" or "读取失败". */
  unreadableReason?: string;
  /** Database row only: how much of it is the Events table (null when the Events summary cannot be read). */
  eventsBytes?: number | null;
}

/** The "记录接入" screen's row for one Event name: catalog text plus live counts. */
export interface EventStatusRow {
  key: EventKey;
  label: string;
  side: string;
  /** Real Events in the last 7 days. */
  count7d: number;
  /** ISO timestamp, or null when none arrived yet. */
  lastAt: string | null;
  /** count7d > 0. */
  arriving: boolean;
}

export interface EventsView {
  /** All 19 Event names, in the catalog's order. */
  perName: EventStatusRow[];
  /** Last 30 LA days, oldest first. */
  turnedAway: TurnedAwayRow[];
  /** The Events table's size; null when the summary function is missing or failed to read. */
  eventsBytes: number | null;
  /** Set when eventsBytes is null: "迁移未应用" or "读取失败". */
  unreadableReason?: string;
}

/** Why a reading function's numbers are not shown. */
export type UnreadableReason = '迁移未应用' | '读取失败';

/**
 * An Event-based group's numbers for the window, or why they cannot be read:
 * a missing or failed reading function marks its own metrics unreadable,
 * never zero.
 */
export type Readable<T> = ({ state: 'ok' } & T) | { state: 'unreadable'; reason: UnreadableReason };

export interface LandingView {
  /** 'launch' (上线以来) starts here for these numbers. */
  recordingStart: string;
  visitors: { signedOut: number; signedIn: number; pageViews: number };
  signInClicks: { hero: PeopleAndClicks; footer: PeopleAndClicks; all: PeopleAndClicks };
  /** rate = clicked / visitors, null when nobody visited. */
  signInRate: { clicked: number; visitors: number; rate: number | null };
  /** Signed-out landing visitors, the 365 LA days ending today, oldest first. Not affected by the window. */
  visitorsDaily: SeriesDay[];
}

/** A click-through rate: rate = clicked / visitors, null when nobody visited. */
export interface RateOf {
  clicked: number;
  visitors: number;
  rate: number | null;
}

export interface DemoView {
  /** 'launch' (上线以来) starts here for these numbers. */
  recordingStart: string;
  visitors: { fromLanding: number; other: number; all: number };
  makeOwnClicks: { demo: PeopleAndClicks; notFound: PeopleAndClicks; deleted: PeopleAndClicks };
  /** Over all Demo tree visitors. */
  makeOwnRate: RateOf;
  /** Over signed-out landing visitors. */
  landingToDemoRate: RateOf;
  /** Demo tree visitors, the 365 LA days ending today, oldest first. Not affected by the window. */
  visitorsDaily: SeriesDay[];
}

/** 健康's Event-based numbers for the window (the daily job is the current state). */
export interface HealthEventsView {
  /** 'launch' (上线以来) starts here for these numbers. */
  recordingStart: string;
  /** rate = succeeded / (clicked − inProgress), null when none is settled yet. */
  signIn: { clicked: number; succeeded: number; inProgress: number; notSucceeded: number; failed: number; rate: number | null };
  dailyJob: {
    lastRunAt: string | null;
    lastAwakeAt: string | null;
    lastPurged: number | null;
    lastPurgeFailed: number | null;
    /** The wake-up part: red when late. */
    awake: Extract<Status, 'none' | 'alert'>;
    /** The clean-up part: yellow when it failed. */
    purge: Extract<Status, 'none' | 'warn'>;
  };
  /** turnedAway = busy + full: real people refused, with no trace in the table. */
  wishlist: { opens: number; ok: number; busy: number; full: number; failed: number; turnedAway: number };
  /** rate = failed / attempts, null without attempts. */
  uploads: { attempts: number; failed: number; rate: number | null; failures: UploadFailure[] };
  /** The four route templates in order, then 'other'. */
  serverErrors: { byRoute: { route: ServerErrorRoute | 'other'; count: number }[]; all: number; daily: SeriesDay[] };
}

/** A row of 3D scene attempts for the screen. */
export interface SceneView {
  starts: number;
  unsupported: number;
  notReady: number;
  noResult: number;
  /** (unsupported + notReady) / starts, null when nothing started. */
  failureRate: number | null;
  p50Ms: number | null;
  p90Ms: number | null;
}

export interface GrowthMoreView {
  /** 'launch' (上线以来) starts here for these numbers. */
  recordingStart: string;
  scene: { all: SceneView; rows: ({ page: ScenePage; device: SceneDevice } & SceneView)[] };
  /** okRate = ok / shown, null when nobody saw a PIN page. */
  pin: { shown: number; ok: number; locked: number; okRate: number | null };
  /** 当前: not affected by the window. */
  pinLockedNow: number;
  deletions: { soft: number; permanent: number; purge: number; restored: number };
  /** rate = returned / eligible, null when no Owner is eligible yet. */
  returningOwners: { eligible: number; returned: number; rate: number | null };
}

export interface DeliveredView {
  /** 'launch' (上线以来) starts here for these numbers. */
  recordingStart: string;
  /** Newly Delivered in the window. */
  delivered: number;
  /** Newly Delivered today, whatever the window. */
  today: number;
  /** Every Delivered tree since recording started, whatever the window. */
  total: number;
  /** rate = delivered / trees, null when no Tree made in the window is 72 hours old. */
  within72h: { trees: number; delivered: number; rate: number | null };
  visitorsPerTree: { trees: number; median: number | null };
  /** 当前: not affected by the window. */
  unseenAfterCopy: { copied: number; unseen: number };
  /** The 365 LA days ending today, oldest first. Not affected by the window. */
  deliveredDaily: SeriesDay[];
}

/** One funnel step for the screen. */
export interface FunnelStepView {
  metric: MetricKey;
  people: number;
  /** people / the step before's people; null on the first step or when nobody reached the one before. */
  conversion: number | null;
  /** Median hours since the step before; null on the first step or when nobody reached this one. */
  medianHours: number | null;
}

export interface FunnelView {
  /** 'launch' (上线以来) starts here for these numbers. */
  recordingStart: string;
  /** The six steps in order, for everyone and per path. */
  paths: { all: FunnelStepView[]; straight: FunnelStepView[]; viaDemo: FunnelStepView[] };
  /** By arrival day, oldest first. */
  cohorts: {
    day: string;
    arrived: number;
    clickedSignIn: number;
    signedUp: number;
    firstTree: number;
    firstPhoto: number;
    delivered: number;
    inProgress: boolean;
  }[];
  /** rate = copied / firstTrees, null without a first Tree. */
  copiedLink: { firstTrees: number; copied: number; rate: number | null };
}

export interface DashboardView {
  window: WindowKey;
  /** ISO timestamp of `now`. */
  generatedAt: string;
  /** Today's LA day. */
  today: string;
  /** '2026-12-06'. */
  launchDay: string;

  /** Status of every metric that has one; a missing key means 'none'. */
  statuses: Partial<Record<MetricKey, Status>>;
  /** Red first, then yellow. */
  attention: AttentionItem[];

  wishlist: {
    /** Newest first. */
    rows: WishlistDisplayRow[];
    total: number;
    /** By count, descending; the total row is `total`. */
    byCountry: CountryRow[];
    usCount: number;
    /** Joins inside the window. */
    joinsInWindow: number;
    /** The 365 LA days ending today, oldest first. */
    daily: DayCount[];
  };

  health: {
    emptyTrees: {
      /** Trees created at least 24 h ago and not deleted. */
      eligible: number;
      /** Of those, with no photo. */
      empty: number;
      /** empty / eligible, or null when eligible is 0. */
      rate: number | null;
    };
    capacity: CapacityItem[];
    /** Supabase usage page for download traffic, or null if the project ref is unknown. */
    egressUrl: string | null;
    ceilings: {
      treesAtPhotoLimit: number;
      ownersAtTreeLimit: number;
      medianPhotosPerTree: number | null;
    };
  };

  /** 新树主转化, from `dashboard_funnel()`. */
  funnel: Readable<FunnelView>;

  /** Not affected by the window: always the last 7 (by_name) and 30 (turned_away) days. */
  events: EventsView;

  /** 首页, from `dashboard_landing()`. */
  landing: Readable<LandingView>;

  /** 示例树, from `dashboard_demo()`. */
  demo: Readable<DemoView>;
  /** 健康's Event-based numbers, from `dashboard_health()`. */
  healthEvents: Readable<HealthEventsView>;

  /** 增长 beside the Delivered trees, from `dashboard_growth_more()`. */
  growthMore: Readable<GrowthMoreView>;

  /** 被送达的树 (the north star), from `dashboard_delivered()`. */
  delivered: Readable<DeliveredView>;
}
