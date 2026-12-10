import { COUNTRIES } from '../lib/countries';
import { EVENTS } from './catalog';
import { SERVER_ERROR_ROUTES } from './readings';
import type {
  AttentionItem,
  CapacityItem,
  CapacityKey,
  CountryRow,
  DashboardSnapshot,
  DashboardView,
  DayCount,
  DeliveredResult,
  DeliveredView,
  DemoResult,
  DemoView,
  GrowthMoreResult,
  GrowthMoreView,
  EventsView,
  FunnelCohort,
  HealthEventsView,
  HealthResult,
  LandingResult,
  LandingView,
  PhotoRow,
  Readable,
  Reading,
  SceneAttempts,
  SceneDevice,
  ScenePage,
  SceneView,
  Status,
  TreeRow,
  WindowKey,
  WishlistRow,
} from './types';

export const LAUNCH_DAY = '2026-12-06';
export const DEFAULT_WINDOW: WindowKey = '7d';

const WINDOWS: readonly WindowKey[] = ['today', '7d', 'launch'];

/** The `?window=` search parameter; anything else is the default. */
export function parseWindow(raw: string | string[] | undefined): WindowKey {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return WINDOWS.find((w) => w === value) ?? DEFAULT_WINDOW;
}

export interface ComputeOptions {
  /** The site owner's accounts (the allowlist): left out of every number. */
  internalIds: readonly string[];
  /** Supabase project ref, for the usage page link; null if unknown. */
  projectRef: string | null;
}

// ---------------------------------------------------------------- LA days

const LA_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The Los Angeles calendar day of an instant, YYYY-MM-DD (DST handled by Intl). */
export function laDay(at: Date | string): string {
  return LA_DAY.format(typeof at === 'string' ? new Date(at) : at);
}

/** Calendar arithmetic on YYYY-MM-DD, independent of any time zone. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** First day of the window, inclusive; the window always ends today. */
function windowStart(window: WindowKey, today: string): string {
  if (window === 'today') return today;
  if (window === '7d') return addDays(today, -6);
  return LAUNCH_DAY;
}

// ---------------------------------------------------------------- who counts

/** The automated tests' throwaway e-mails (owners and Wish list rows). */
const TEST_EMAIL = /^e2e-.*@example\.com$/i;

const isTestEmail = (email: string | null | undefined) => Boolean(email && TEST_EMAIL.test(email));

const COUNTRY_NAME = new Map(COUNTRIES.map((c) => [c.code, c.name]));
const UNKNOWN_COUNTRY = 'Unknown';
const FLAGGED_COUNTRY = 'US';

const countryName = (code: string | null) => (code ? (COUNTRY_NAME.get(code) ?? code) : UNKNOWN_COUNTRY);

/**
 * The users, trees and photos that count: everything of the tests' throwaway
 * accounts and of the site owner's own (internal) accounts is left out. The
 * imported trees are not in the snapshot at all.
 */
function countedData(snapshot: DashboardSnapshot, internalIds: readonly string[]) {
  const internal = new Set(internalIds.map((id) => id.toLowerCase()));
  const excluded = new Set<string>(internal);
  for (const u of snapshot.users) if (isTestEmail(u.email)) excluded.add(u.id.toLowerCase());

  const users = snapshot.users.filter((u) => !excluded.has(u.id.toLowerCase()));
  const trees = snapshot.trees.filter((t) => !excluded.has(t.ownerId.toLowerCase()));
  const treeIds = new Set(trees.map((t) => t.id));
  const photos = snapshot.photos.filter((p) => treeIds.has(p.treeId));
  return { users, trees, photos };
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------- trees

/** The database's limits (supabase/migrations): photos per tree, and trees per owner. */
const TREE_PHOTO_LIMIT = 20;
const OWNER_TREE_LIMIT = 3;
/** A deleted tree keeps its owner's place this long. */
const DELETED_KEEPS_PLACE = 30 * DAY;

function treesHealth(trees: readonly TreeRow[], photos: readonly PhotoRow[], now: number) {
  const photosPerTree = new Map<string, number>();
  for (const p of photos) photosPerTree.set(p.treeId, (photosPerTree.get(p.treeId) ?? 0) + 1);
  const live = trees.filter((t) => t.deletedAt === null);

  const eligible = live.filter((t) => now - Date.parse(t.createdAt) >= DAY);
  const empty = eligible.filter((t) => !photosPerTree.has(t.id)).length;

  // As create_tree counts: not claimed by the purge, and not deleted or
  // deleted in the last 30 days.
  const placesPerOwner = new Map<string, number>();
  for (const t of trees) {
    if (t.purgeClaimedAt !== null) continue;
    if (t.deletedAt !== null && now - Date.parse(t.deletedAt) > DELETED_KEEPS_PLACE) continue;
    placesPerOwner.set(t.ownerId, (placesPerOwner.get(t.ownerId) ?? 0) + 1);
  }

  return {
    emptyTrees: { eligible: eligible.length, empty, rate: eligible.length ? empty / eligible.length : null },
    ceilings: {
      treesAtPhotoLimit: live.filter((t) => (photosPerTree.get(t.id) ?? 0) >= TREE_PHOTO_LIMIT).length,
      ownersAtTreeLimit: [...placesPerOwner.values()].filter((n) => n >= OWNER_TREE_LIMIT).length,
      medianPhotosPerTree: median(live.map((t) => photosPerTree.get(t.id) ?? 0)),
    },
  };
}

// ---------------------------------------------------------------- funnel

/** How long after sign-up a first tree, and its first photo, still count. */
const FUNNEL_WINDOW = 7 * DAY;

/**
 * Steps 3 to 5 of the new-Owner funnel, estimated from the tables. A lower
 * bound: photos and trees are hard-deleted, so looking back loses some.
 */
function funnelOf(
  counted: ReturnType<typeof countedData>,
  today: string,
  inWindow: (day: string) => boolean,
): DashboardView['funnel'] {
  const firstTree = new Map<string, TreeRow>();
  for (const t of counted.trees) {
    const seen = firstTree.get(t.ownerId);
    if (!seen || Date.parse(t.createdAt) < Date.parse(seen.createdAt)) firstTree.set(t.ownerId, t);
  }
  const firstPhotoAt = new Map<string, number>();
  for (const p of counted.photos) {
    const at = Date.parse(p.createdAt);
    if (at < (firstPhotoAt.get(p.treeId) ?? Infinity)) firstPhotoAt.set(p.treeId, at);
  }

  const cohorts = new Map<string, FunnelCohort>();
  const hoursToTree: number[] = [];
  const hoursToPhoto: number[] = [];
  for (const u of counted.users) {
    const day = laDay(u.createdAt);
    if (!inWindow(day)) continue;
    const cohort = cohorts.get(day) ?? {
      day,
      signedUp: 0,
      madeFirstTree: 0,
      addedFirstPhoto: 0,
      // Final once its last sign-up's 7 days are over: one at 23:59 on day D
      // has until D+7 23:59, so the cohort is final from D+8.
      inProgress: addDays(day, 8) > today,
    };
    cohorts.set(day, cohort);
    cohort.signedUp += 1;

    const signedUpAt = Date.parse(u.createdAt);
    const t = firstTree.get(u.id);
    if (!t) continue;
    const treeAt = Date.parse(t.createdAt);
    if (treeAt - signedUpAt > FUNNEL_WINDOW) continue;
    cohort.madeFirstTree += 1;
    hoursToTree.push((treeAt - signedUpAt) / HOUR);

    const photoAt = firstPhotoAt.get(t.id);
    if (photoAt === undefined || photoAt - signedUpAt > FUNNEL_WINDOW) continue;
    cohort.addedFirstPhoto += 1;
    hoursToPhoto.push((photoAt - treeAt) / HOUR);
  }

  const list = [...cohorts.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  const sum = (key: 'signedUp' | 'madeFirstTree' | 'addedFirstPhoto') => list.reduce((n, c) => n + c[key], 0);
  return {
    cohorts: list,
    totals: { signedUp: sum('signedUp'), madeFirstTree: sum('madeFirstTree'), addedFirstPhoto: sum('addedFirstPhoto') },
    medianHoursToFirstTree: median(hoursToTree),
    medianHoursToFirstPhoto: median(hoursToPhoto),
  };
}

// ---------------------------------------------------------------- Wish list

function wishlistOf(rows: readonly WishlistRow[], today: string, inWindow: (day: string) => boolean): DashboardView['wishlist'] {
  const people = rows
    .filter((r) => !isTestEmail(r.email))
    .map((r) => ({ row: r, at: Date.parse(r.createdAt), day: laDay(r.createdAt) }))
    .sort((a, b) => b.at - a.at);

  const weekStart = addDays(today, -6);
  const countries = new Map<string | null, CountryRow>();
  const perDay = new Map<string, number>();
  for (const { row, day } of people) {
    const c = countries.get(row.country) ?? {
      code: row.country,
      name: countryName(row.country),
      count: 0,
      share: 0,
      new7d: 0,
      flagged: row.country === FLAGGED_COUNTRY,
    };
    c.count += 1;
    if (day >= weekStart && day <= today) c.new7d += 1;
    countries.set(row.country, c);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  const total = people.length;
  const byCountry = [...countries.values()]
    .map((c) => ({ ...c, share: c.count / total }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'));

  const daily: DayCount[] = [];
  for (let i = 364; i >= 0; i--) {
    const day = addDays(today, -i);
    daily.push({ day, count: perDay.get(day) ?? 0 });
  }

  return {
    rows: people.map(({ row }) => ({
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      countryCode: row.country,
      countryName: countryName(row.country),
      joinedAt: row.createdAt,
    })),
    total,
    byCountry,
    usCount: countries.get(FLAGGED_COUNTRY)?.count ?? 0,
    joinsInWindow: people.filter((p) => inWindow(p.day)).length,
    daily,
  };
}

// ---------------------------------------------------------------- capacity

const MB = 1024 ** 2;
const GB = 1024 ** 3;

/** Supabase free plan for the whole project, and the site's own limits. */
const LIMITS = { sitePhotos: 1500, wishlistRows: 10_000, fileStorage: GB, database: 500 * MB } as const;

const LABELS: Record<CapacityKey, string> = {
  sitePhotos: '照片（全站）',
  wishlistRows: '等候名单行数',
  fileStorage: '文件存储',
  database: '数据库',
};

/** Yellow from 80%, red from 100%. Integer comparison, so 80% is exactly 80%. */
function capacityStatus(used: number, limit: number): Status {
  if (used >= limit) return 'alert';
  if (used * 5 >= limit * 4) return 'warn';
  return 'none';
}

function capacityOf(snapshot: DashboardSnapshot): CapacityItem[] {
  const counted = (key: 'sitePhotos' | 'wishlistRows', used: number): CapacityItem => ({
    key,
    label: LABELS[key],
    used,
    limit: LIMITS[key],
    unit: 'count',
    ratio: used / LIMITS[key],
    status: capacityStatus(used, LIMITS[key]),
  });
  const sized = (key: 'fileStorage' | 'database', used: number | null): CapacityItem => {
    if (used === null) {
      const unreadableReason = snapshot.sizes.state === 'missing' ? '迁移未应用' : '读取失败';
      return { key, label: LABELS[key], used: null, limit: LIMITS[key], unit: 'bytes', ratio: null, status: 'warn', unreadableReason };
    }
    return { key, label: LABELS[key], used, limit: LIMITS[key], unit: 'bytes', ratio: used / LIMITS[key], status: capacityStatus(used, LIMITS[key]) };
  };
  const sizes = snapshot.sizes.state === 'ok' ? snapshot.sizes : null;
  // The Events table is part of the database: its row says how much.
  const eventsBytes = snapshot.eventsSummary.state === 'ok' ? snapshot.eventsSummary.eventsBytes : null;
  return [
    counted('sitePhotos', snapshot.sitePhotoCount),
    counted('wishlistRows', snapshot.wishlist.length),
    sized('fileStorage', sizes ? sizes.storageBytes : null),
    { ...sized('database', sizes ? sizes.dbBytes : null), eventsBytes },
  ];
}

/** 1230 → "1 230". */
const grouped = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

function formatAmount(value: number, unit: CapacityItem['unit']): string {
  if (unit === 'count') return grouped(value);
  if (value < GB) return `${grouped(value / MB)} MB`;
  return `${Number((value / GB).toFixed(2))} GB`;
}

function capacityReading(item: CapacityItem): string {
  if (item.used === null) return `读不到（${item.unreadableReason}）`;
  const percent = Math.floor((item.used * 100) / item.limit);
  return `${formatAmount(item.used, item.unit)} / ${formatAmount(item.limit, item.unit)}（${percent}%）`;
}

function capacityWhat(item: CapacityItem): string {
  if (item.used === null) {
    return item.unreadableReason === '迁移未应用'
      ? `读用量的数据库函数还没部署（迁移未应用），${item.label}的用量暂时读不出来。`
      : `这次读${item.label}的用量时出错了，数字暂时没有。`;
  }
  return item.status === 'alert'
    ? `${item.label}已经到了上限，新的写入会被悄悄挡住。`
    : `${item.label}已用到上限的 80% 以上，再涨就会挡住用户。`;
}

// ---------------------------------------------------------------------- events

/**
 * The "记录接入" screen's data: every catalog Event name with its live count
 * (0 and no last_at when the name has no real Events yet, or when the
 * summary function is missing or failed), the turned-away counts, and the
 * Events table's size. Not affected by the window: the summary function's
 * own fixed 7- and 30-day lookbacks are what the screen shows.
 */
function eventsOf(snapshot: DashboardSnapshot): EventsView {
  const reading = snapshot.eventsSummary;
  const byName = new Map(reading.state === 'ok' ? reading.byName.map((r) => [r.name, r] as const) : []);
  const perName = EVENTS.map((e) => {
    const row = byName.get(e.key);
    const count7d = row?.count7d ?? 0;
    return { key: e.key, label: e.label, side: e.side, count7d, lastAt: row?.lastAt ?? null, arriving: count7d > 0 };
  });
  const turnedAway = reading.state === 'ok' ? reading.turnedAway : [];
  const eventsBytes = reading.state === 'ok' ? reading.eventsBytes : null;
  const unreadableReason = reading.state === 'missing' ? '迁移未应用' : reading.state === 'error' ? '读取失败' : undefined;
  return { perName, turnedAway, eventsBytes, unreadableReason };
}

// ---------------------------------------------------------------- reading functions

/**
 * A reading function's result for the screen: `show` picks the window's
 * numbers; a missing or failed function is unreadable, with the reason,
 * never zero. Every Event-based group goes through here.
 */
export function readableOf<T, V>(reading: Reading<T>, show: (result: T) => V): Readable<V> {
  if (reading.state === 'ok') return { state: 'ok', ...show(reading.result) };
  return { state: 'unreadable', reason: reading.state === 'missing' ? '迁移未应用' : '读取失败' };
}

/** part / whole, or null when the whole is 0. */
const rateOf = (part: number, whole: number) => (whole > 0 ? part / whole : null);

function landingOf(result: LandingResult, window: WindowKey): LandingView {
  const visitors = result.visitors[window];
  const rate = result.sign_in_rate[window];
  return {
    recordingStart: result.recording_start,
    visitors: { signedOut: visitors.signed_out, signedIn: visitors.signed_in, pageViews: visitors.page_views },
    signInClicks: result.sign_in_clicks[window],
    signInRate: { clicked: rate.clicked, visitors: rate.visitors, rate: rateOf(rate.clicked, rate.visitors) },
    visitorsDaily: result.visitors_daily,
  };
}

function demoOf(result: DemoResult, window: WindowKey): DemoView {
  const visitors = result.visitors[window];
  const clicks = result.make_own_clicks[window];
  const rate = ({ clicked, visitors }: { clicked: number; visitors: number }) => ({ clicked, visitors, rate: rateOf(clicked, visitors) });
  return {
    recordingStart: result.recording_start,
    visitors: { fromLanding: visitors.from_landing, other: visitors.other, all: visitors.all },
    makeOwnClicks: { demo: clicks.demo, notFound: clicks.not_found, deleted: clicks.deleted },
    makeOwnRate: rate(result.make_own_rate[window]),
    landingToDemoRate: rate(result.landing_to_demo_rate[window]),
    visitorsDaily: result.visitors_daily,
  };
}

function healthEventsOf(result: HealthResult, window: WindowKey): HealthEventsView {
  const signIn = result.sign_in[window];
  const settled = signIn.clicked - signIn.in_progress;
  const wishlist = result.wishlist[window];
  const uploads = result.photo_uploads[window];
  const errors = result.server_errors[window];
  const job = result.daily_job;
  return {
    recordingStart: result.recording_start,
    signIn: {
      clicked: signIn.clicked,
      succeeded: signIn.succeeded,
      inProgress: signIn.in_progress,
      notSucceeded: settled - signIn.succeeded,
      failed: signIn.failed,
      rate: rateOf(signIn.succeeded, settled),
    },
    dailyJob: {
      lastRunAt: job.last_run_at,
      lastAwakeAt: job.last_awake_at,
      lastPurged: job.last_purged,
      lastPurgeFailed: job.last_purge_failed,
      awake: job.awake_late ? 'alert' : 'none',
      purge: job.purge_failing ? 'warn' : 'none',
    },
    wishlist: { ...wishlist, turnedAway: wishlist.busy + wishlist.full },
    uploads: { attempts: uploads.attempts, failed: uploads.failed, rate: rateOf(uploads.failed, uploads.attempts), failures: uploads.failures },
    serverErrors: {
      byRoute: [...SERVER_ERROR_ROUTES.map((route) => ({ route, count: errors[route] })), { route: 'other' as const, count: errors.other }],
      all: errors.all,
      daily: result.server_errors_daily,
    },
  };
}

/** "5 小时前", "3 天前". */
function ago(iso: string, now: Date): string {
  const hours = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / (60 * 60 * 1000)));
  return hours < 48 ? `${hours} 小时前` : `${Math.floor(hours / 24)} 天前`;
}

/** The daily job's two parts, each its own item: the wake-up red, the clean-up yellow. */
function dailyJobAttention(job: HealthEventsView['dailyJob'], now: Date): AttentionItem[] {
  const items: AttentionItem[] = [];
  if (job.awake === 'alert') {
    items.push({
      metric: 'cronHealth',
      status: 'alert',
      label: '每日定时任务：唤醒',
      reading: job.lastAwakeAt === null ? '还没有成功唤醒过' : `上次成功唤醒 ${ago(job.lastAwakeAt, now)}`,
      what: '超过 26 小时没有成功唤醒数据库：Supabase 免费项目闲置 7 天会暂停，全站跟着挂。',
    });
  }
  if (job.purge === 'warn') {
    items.push({
      metric: 'cronHealth',
      status: 'warn',
      label: '每日定时任务：清理',
      reading: `上次清理失败 ${grouped(job.lastPurgeFailed ?? 0)} 棵`,
      what: '最近一次清理有过期的树没删掉：它们和照片会一直占着全站照片上限和文件存储。',
    });
  }
  return items;
}

const SCENE_PAGES: readonly ScenePage[] = ['landing', 'demo', 'tree', 'owner'];
const SCENE_DEVICES: readonly SceneDevice[] = ['desktop', 'mobile'];

/** A failure is no WebGL or not shown within 15 seconds, over every start (one with no result included). */
function sceneOf(a: SceneAttempts): SceneView {
  return {
    starts: a.starts,
    unsupported: a.unsupported,
    notReady: a.not_ready,
    noResult: a.no_result,
    failureRate: rateOf(a.unsupported + a.not_ready, a.starts),
    p50Ms: a.p50_ms,
    p90Ms: a.p90_ms,
  };
}

function growthMoreOf(result: GrowthMoreResult, window: WindowKey): GrowthMoreView {
  const scene = result.scene[window];
  const pin = result.pin[window];
  const returning = result.returning_owners[window];
  return {
    recordingStart: result.recording_start,
    scene: {
      all: sceneOf(scene.all),
      // Only the pairs that started, so the table lists what happened.
      rows: SCENE_PAGES.flatMap((page) =>
        SCENE_DEVICES.filter((device) => scene.by_page[page][device].starts > 0).map((device) => ({
          page,
          device,
          ...sceneOf(scene.by_page[page][device]),
        })),
      ),
    },
    pin: { ...pin, okRate: rateOf(pin.ok, pin.shown) },
    pinLockedNow: result.pin_locked_now,
    deletions: result.deletions[window],
    returningOwners: { ...returning, rate: rateOf(returning.returned, returning.eligible) },
  };
}

function deliveredOf(result: DeliveredResult, window: WindowKey): DeliveredView {
  const within = result.within_72h[window];
  return {
    recordingStart: result.recording_start,
    delivered: result.delivered[window],
    today: result.delivered.today,
    total: result.delivered.launch,
    within72h: { trees: within.trees, delivered: within.delivered, rate: rateOf(within.delivered, within.trees) },
    visitorsPerTree: result.visitors_per_tree[window],
    unseenAfterCopy: result.unseen_after_copy,
    deliveredDaily: result.delivered_daily,
  };
}

// ---------------------------------------------------------------- view

const STATUS_RANK: Record<Status, number> = { none: 0, warn: 1, alert: 2 };

const worst = (statuses: Status[]): Status =>
  statuses.reduce<Status>((a, b) => (STATUS_RANK[b] > STATUS_RANK[a] ? b : a), 'none');

/** snapshot + window + now → everything the Dashboard shows. Pure. */
export function computeView(
  snapshot: DashboardSnapshot,
  window: WindowKey,
  now: Date,
  options: ComputeOptions,
): DashboardView {
  const today = laDay(now);
  const from = windowStart(window, today);
  const inWindow = (day: string) => day >= from && day <= today;

  const wishlist = wishlistOf(snapshot.wishlist, today, inWindow);
  const capacity = capacityOf(snapshot);
  const counted = countedData(snapshot, options.internalIds);
  const { emptyTrees, ceilings } = treesHealth(counted.trees, counted.photos, now.getTime());

  const statuses: DashboardView['statuses'] = {};
  const attention: AttentionItem[] = [];
  for (const item of capacity) {
    if (item.status === 'none') continue;
    attention.push({ metric: 'capacity', status: item.status, label: item.label, reading: capacityReading(item), what: capacityWhat(item) });
  }
  const capacityWorst = worst(capacity.map((c) => c.status));
  if (capacityWorst !== 'none') statuses.capacity = capacityWorst;
  if (wishlist.usCount > 0) {
    statuses.wishlistByCountry = 'warn';
    attention.push({
      metric: 'wishlistByCountry',
      status: 'warn',
      label: '等候名单里的美国用户',
      reading: `${grouped(wishlist.usCount)} 人`,
      what: `有 ${grouped(wishlist.usCount)} 位美国访客加入了等候名单：网站在美国已经开放，他们可能以为还没开。`,
    });
  }
  const healthEvents = readableOf(snapshot.readings.health, (r) => healthEventsOf(r, window));
  if (healthEvents.state === 'ok') {
    const job = healthEvents.dailyJob;
    const jobWorst = worst([job.awake, job.purge]);
    if (jobWorst !== 'none') statuses.cronHealth = jobWorst;
    attention.push(...dailyJobAttention(job, now));
  }
  // Red first, then yellow; otherwise in the order above (stable sort).
  attention.sort((a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status]);

  return {
    window,
    generatedAt: now.toISOString(),
    today,
    launchDay: LAUNCH_DAY,
    statuses,
    attention,
    wishlist,
    health: {
      emptyTrees,
      capacity,
      egressUrl: options.projectRef ? `https://supabase.com/dashboard/project/${encodeURIComponent(options.projectRef)}/usage` : null,
      ceilings,
    },
    funnel: funnelOf(counted, today, inWindow),
    events: eventsOf(snapshot),
    landing: readableOf(snapshot.readings.landing, (r) => landingOf(r, window)),
    demo: readableOf(snapshot.readings.demo, (r) => demoOf(r, window)),
    healthEvents,
    growthMore: readableOf(snapshot.readings.growth_more, (r) => growthMoreOf(r, window)),
    delivered: readableOf(snapshot.readings.delivered, (r) => deliveredOf(r, window)),
  };
}
