/**
 * Every Dashboard metric, group and planned event, in one place. The sidebar,
 * ⌘K search, hover cards, "待接入" states and the 指标定义 screen all render
 * from this file. It holds text only (no data), so client components may
 * import it.
 *
 * Keys are descriptive; the metrics document's codes stay out of code.
 */

export type GroupKey =
  | 'overview'
  | 'wishlist'
  | 'landing'
  | 'demo'
  | 'funnel'
  | 'health'
  | 'growth'
  | 'events'
  | 'definitions';

export interface GroupDef {
  key: GroupKey;
  /** URL segment under /dashboard; '' for the overview. */
  slug: string;
  /** Sidebar label. */
  label: string;
  /** Screen title and sidebar subtitle. */
  question: string;
}

export const GROUPS: readonly GroupDef[] = [
  { key: 'overview', slug: '', label: '概览', question: '今天要看什么？' },
  { key: 'wishlist', slug: 'wishlist', label: '等候名单', question: '谁在排队？在哪里？' },
  { key: 'landing', slug: 'landing', label: '首页', question: '有人来吗？有人点登录吗？' },
  { key: 'demo', slug: 'demo', label: '示例树', question: '示例树被看到了吗？带来 Owner 了吗？' },
  { key: 'funnel', slug: 'funnel', label: '新树主转化', question: '新访客在哪一步掉了？' },
  { key: 'health', slug: 'health', label: '健康', question: '有没有东西在悄悄坏掉？' },
  { key: 'growth', slug: 'growth', label: '增长', question: '礼物送到了吗？' },
  { key: 'events', slug: 'events', label: '记录接入', question: '数据从哪来？哪些还没接入？' },
  { key: 'definitions', slug: 'definitions', label: '指标定义', question: '每个数字是怎么算的？' },
];

export type EventKey =
  | 'page_view'
  | 'tree_view'
  | 'click_sign_in'
  | 'click_open_demo'
  | 'click_make_own'
  | 'auth_result'
  | 'wishlist_open'
  | 'wishlist_result'
  | 'tree_created'
  | 'photo_added'
  | 'tree_deleted'
  | 'tree_restored'
  | 'photo_upload'
  | 'copy_link'
  | 'pin_result'
  | 'scene_start'
  | 'scene_load'
  | 'server_error'
  | 'cron_run';

export interface EventDef {
  /** The event's code name, shown small and grey after the plain words. */
  key: EventKey;
  /** Plain words, e.g. "打开了一个页面". */
  label: string;
  /** Where it is recorded: 浏览器 / 服务端 / 数据库. */
  side: string;
  /** All planned events are 待接入 in this PR. */
  status: 'pending';
}

export type MetricKey =
  // 等候名单
  | 'wishlistPeople'
  | 'wishlistByCountry'
  | 'wishlistDailyJoins'
  // 首页
  | 'landingVisitors'
  | 'landingSignInClicks'
  | 'landingSignInRate'
  // 示例树
  | 'demoVisitors'
  | 'demoMakeOwnClicks'
  | 'demoMakeOwnRate'
  | 'landingToDemoRate'
  // 新树主转化
  | 'funnelArrived'
  | 'funnelClickedSignIn'
  | 'funnelSignedUp'
  | 'funnelFirstTree'
  | 'funnelFirstPhoto'
  | 'funnelDelivered'
  // 健康
  | 'signInSuccessRate'
  | 'capacity'
  | 'cronHealth'
  | 'wishlistRefusals'
  | 'photoUploadFailures'
  | 'serverErrors'
  // 增长
  | 'deliveredTrees'
  | 'emptyTreeRate'
  | 'sceneLoadFailures'
  | 'visitorsPerDeliveredTree'
  | 'pinFriction'
  | 'deletionSignals'
  | 'ceilings'
  | 'returningOwners';

export interface MetricDef {
  key: MetricKey;
  group: Exclude<GroupKey, 'overview' | 'events' | 'definitions'>;
  /** Plain Chinese name. */
  name: string;
  /** URL anchor (descriptive slug, no codes). */
  anchor: string;
  /** 重点: shown more prominently. */
  focus: boolean;
  /** 已有数据 (ready) or 待接入 (pending). */
  dataState: 'ready' | 'pending';
  /** A current state, labelled "当前" and unaffected by the window. */
  snapshot: boolean;
  /** One line, for hover cards and search. */
  definition: string;
  /** For the 指标定义 screen. */
  caveats: string[];
  /** Plain words: which table or which events. */
  source: string;
  /** Events this metric waits for (empty when ready from tables). */
  waitsFor: EventKey[];
}

const TODO = 'TODO';

function metric(
  key: MetricKey,
  group: MetricDef['group'],
  name: string,
  anchor: string,
  opts: Partial<Pick<MetricDef, 'focus' | 'snapshot' | 'waitsFor' | 'definition' | 'caveats' | 'source'>> & {
    dataState: MetricDef['dataState'];
  },
): MetricDef {
  return {
    key,
    group,
    name,
    anchor,
    focus: opts.focus ?? false,
    dataState: opts.dataState,
    snapshot: opts.snapshot ?? false,
    definition: opts.definition ?? TODO,
    caveats: opts.caveats ?? [],
    source: opts.source ?? TODO,
    waitsFor: opts.waitsFor ?? [],
  };
}

export const METRICS: readonly MetricDef[] = [
  metric('wishlistPeople', 'wishlist', '名单明细', 'people', { dataState: 'ready', snapshot: true }),
  metric('wishlistByCountry', 'wishlist', '按国家人数', 'by-country', { dataState: 'ready', snapshot: true }),
  metric('wishlistDailyJoins', 'wishlist', '每日新增', 'daily-joins', { dataState: 'ready' }),

  metric('landingVisitors', 'landing', '首页访客', 'visitors', { dataState: 'pending', waitsFor: ['page_view'] }),
  metric('landingSignInClicks', 'landing', '点登录', 'sign-in-clicks', { dataState: 'pending', waitsFor: ['click_sign_in'] }),
  metric('landingSignInRate', 'landing', '登录点击率', 'sign-in-rate', { dataState: 'pending', waitsFor: ['page_view', 'click_sign_in'] }),

  metric('demoVisitors', 'demo', '示例树访客', 'visitors', { dataState: 'pending', waitsFor: ['page_view'] }),
  metric('demoMakeOwnClicks', 'demo', '点“做一棵自己的树”', 'make-own-clicks', { dataState: 'pending', waitsFor: ['click_make_own'] }),
  metric('demoMakeOwnRate', 'demo', '示例树点击率', 'make-own-rate', { dataState: 'pending', waitsFor: ['page_view', 'click_make_own'] }),
  metric('landingToDemoRate', 'demo', '首页到示例树', 'from-landing', { dataState: 'pending', waitsFor: ['page_view', 'click_open_demo'] }),

  metric('funnelArrived', 'funnel', '到达首页', 'arrived', { dataState: 'pending', waitsFor: ['page_view'] }),
  metric('funnelClickedSignIn', 'funnel', '点登录', 'clicked-sign-in', { dataState: 'pending', waitsFor: ['click_sign_in'] }),
  metric('funnelSignedUp', 'funnel', '注册成功', 'signed-up', { dataState: 'ready' }),
  metric('funnelFirstTree', 'funnel', '建第一棵树', 'first-tree', { dataState: 'ready' }),
  metric('funnelFirstPhoto', 'funnel', '加第一张照片', 'first-photo', { dataState: 'ready' }),
  metric('funnelDelivered', 'funnel', '被送达', 'delivered', { dataState: 'pending', waitsFor: ['tree_view'] }),

  metric('signInSuccessRate', 'health', '登录成功率', 'sign-in-success', { dataState: 'pending', focus: true, waitsFor: ['click_sign_in', 'auth_result'] }),
  metric('capacity', 'health', '容量水位', 'capacity', { dataState: 'ready', focus: true, snapshot: true }),
  metric('cronHealth', 'health', '每日定时任务', 'daily-job', { dataState: 'pending', waitsFor: ['cron_run'] }),
  metric('wishlistRefusals', 'health', '等候名单被拒', 'wishlist-refusals', { dataState: 'pending', focus: true, waitsFor: ['wishlist_open', 'wishlist_result'] }),
  metric('photoUploadFailures', 'health', '照片上传失败率', 'upload-failures', { dataState: 'pending', waitsFor: ['photo_upload'] }),
  metric('serverErrors', 'health', '服务端错误', 'server-errors', { dataState: 'pending', waitsFor: ['server_error'] }),

  metric('deliveredTrees', 'growth', '被送达的树', 'delivered-trees', { dataState: 'pending', focus: true, waitsFor: ['tree_view', 'tree_created'] }),
  metric('emptyTreeRate', 'growth', '空树率', 'empty-trees', { dataState: 'ready', focus: true, snapshot: true }),
  metric('sceneLoadFailures', 'growth', '3D 加载失败率', 'scene-failures', { dataState: 'pending', waitsFor: ['scene_start', 'scene_load'] }),
  metric('visitorsPerDeliveredTree', 'growth', '每棵送达树的访客', 'visitors-per-tree', { dataState: 'pending', waitsFor: ['tree_view', 'copy_link'] }),
  metric('pinFriction', 'growth', 'PIN 摩擦', 'pin-friction', { dataState: 'pending', waitsFor: ['pin_result'] }),
  metric('deletionSignals', 'growth', '删除信号', 'deletions', { dataState: 'pending', waitsFor: ['tree_deleted', 'tree_restored'] }),
  metric('ceilings', 'growth', '触顶', 'ceilings', { dataState: 'ready', snapshot: true }),
  metric('returningOwners', 'growth', '回访 Owner', 'returning-owners', { dataState: 'pending', waitsFor: ['photo_added', 'copy_link', 'page_view'] }),
];

export const EVENTS: readonly EventDef[] = [];

/** 通用口径: time zone, windows, UV, PV, CTR, environment, internal traffic, bots, host, device. */
export const GENERAL_RULES: readonly { term: string; text: string }[] = [];

export const METRIC_BY_KEY: Readonly<Record<MetricKey, MetricDef>> = Object.fromEntries(
  METRICS.map((m) => [m.key, m]),
) as Record<MetricKey, MetricDef>;

export function groupBySlug(slug: string): GroupDef | undefined {
  return GROUPS.find((g) => g.slug === slug);
}

export function metricsOf(group: GroupKey): MetricDef[] {
  return METRICS.filter((m) => m.group === group);
}
