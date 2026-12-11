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
  /** Where it is recorded: 浏览器 / 服务端 / 数据库. Whether any arrived is the 记录接入 screen's live reading. */
  side: string;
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
  metric('wishlistPeople', 'wishlist', '名单明细', 'people', {
    dataState: 'ready',
    snapshot: true,
    definition: '等候名单的完整明细：姓、名、邮箱、国家，以及加入时间，按加入时间从新到旧排列。',
    caveats: ['这是个人信息，只在站点主人本人登录后才能看到，页面上没有任何导出或下载入口。'],
    source: '读取等候名单表。',
  }),
  metric('wishlistByCountry', 'wishlist', '按国家人数', 'by-country', {
    dataState: 'ready',
    snapshot: true,
    definition: '按国家统计等候名单的人数、占比和近 7 天新增，按人数从多到少排列，末尾是合计。',
    caveats: [
      '国家列是后来才加的字段，更早加入的人没有国家信息，统一算作 "Unknown"。',
      '美国单独标注并提醒：美国已经开放，美国人还出现在等候名单里，说明他们以为自己用不了。',
      '行数是去重后的邮箱数：重复提交同一个邮箱不会多算一行，可疑的自动提交也不会进入这张表，所以会比实际提交次数少。',
    ],
    source: '读取等候名单表。',
  }),
  metric('wishlistDailyJoins', 'wishlist', '每日新增', 'daily-joins', {
    dataState: 'ready',
    definition: '按加入日期统计每天有多少人加入等候名单，过去 365 天的日度趋势。',
    caveats: ['配合"按国家人数"一起看，能帮助判断先向哪个国家开放。'],
    source: '读取等候名单表，按加入时间分组。',
  }),

  metric('landingVisitors', 'landing', '首页访客', 'visitors', {
    dataState: 'ready',
    definition: '首页的访客数：未登录访客的 UV 作为主数，另外列出已登录访客的 UV 和总 PV；附过去 365 天每天的未登录访客数。',
    caveats: [
      '已登录的人在首页看到的是去"我的树"的入口，没有登录按钮，所以不计入点击率的分母。',
      '专属域名的首页直接显示那棵树，不算一次首页浏览：只算主域名。',
      '登录失败跳回首页，不算一次新的首页浏览。',
      '"上线以来"从开始记录的那天算起（2026-12-10）；那之前没有记录，趋势图上画成空白、标"未记录"，不是 0。',
    ],
    source: '读取首页的浏览事件，由数据库函数按窗口算好。',
  }),
  metric('landingSignInClicks', 'landing', '点登录', 'sign-in-clicks', {
    dataState: 'ready',
    definition: '点击登录按钮的访客数和点击次数，按出现在首屏还是页面底部拆开统计。',
    caveats: [
      '首页上有两处登录按钮，分别统计；同一个人两处都点过，合计里只算一个人。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取点登录事件，由数据库函数按窗口算好。',
  }),
  metric('landingSignInRate', 'landing', '登录点击率', 'sign-in-rate', {
    dataState: 'ready',
    definition: '首页登录按钮的点击率：同一窗口里点过登录的首页未登录访客数，除以首页未登录访客数。',
    caveats: [
      '点击不等于登录成功，要和"登录成功率"放在一起看，才能分清是按钮没人点，还是登录流程本身出了问题。',
      '分子分母都只算未登录访客：点了登录、却没有一次未登录首页浏览的人不进分子。',
    ],
    source: '由首页访客和点登录两项推算。',
  }),

  metric('demoVisitors', 'demo', '示例树访客', 'visitors', {
    dataState: 'ready',
    definition: '示例树页面的访客数（UV），按是从首页点过去的还是直接打开拆开统计；附过去 365 天每天的示例树访客数。',
    caveats: [
      '页面一挂载就计入，不等 3D 场景出图，这样 3D 加载失败的人也在分母里。',
      '首页首屏嵌的示例树预览不算一次示例树页面浏览，只有真正打开示例树页面才算。',
      '同一个人在一个窗口里只要有一次是从首页的链接点进来的，就算"从首页点进来"；其余的算"直接打开或从别处来"。',
      '只算主域名。"上线以来"从开始记录的那天算起（2026-12-10）；那之前没有记录，趋势图上画成空白、标"未记录"，不是 0。',
    ],
    source: '读取示例树页面的浏览事件，由数据库函数按窗口算好。',
  }),
  metric('demoMakeOwnClicks', 'demo', '点"做一棵自己的树"', 'make-own-clicks', {
    dataState: 'ready',
    definition: '在示例树页面点击"做一棵自己的树"的访客数和点击次数。',
    caveats: [
      '同一个按钮也出现在"找不到"和"已删除"的树页面上，那两处的点击单独统计，不会混进这里。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取点"做一棵自己的树"的事件，由数据库函数按窗口算好。',
  }),
  metric('demoMakeOwnRate', 'demo', '示例树点击率', 'make-own-rate', {
    dataState: 'ready',
    definition: '示例树页面的点击率：同一窗口里在示例树上点过"做一棵自己的树"的示例树访客数，除以示例树页面的访客数，不分登录状态，因为这个按钮对所有人可见。',
    caveats: ['点了却没有一次示例树页面浏览的人（比如页面还没出来就点了）不进分子。'],
    source: '由示例树访客和点击两项推算。',
  }),
  metric('landingToDemoRate', 'demo', '首页到示例树', 'from-landing', {
    dataState: 'ready',
    definition: '首页到示例树的点击率：同一窗口里未登录时点了"打开示例树"的首页未登录访客数，除以首页未登录访客数。',
    caveats: [
      '用来回答示例树到底有没有被看到；示例树访客数偏低时，先看看是不是入口的问题。',
      '分子分母都只算未登录访客，分母和首页的"首页访客"主数一致。',
    ],
    source: '读取首页浏览和点"打开示例树"的事件，由数据库函数按窗口算好。',
  }),

  metric('funnelArrived', 'funnel', '到达首页', 'arrived', {
    dataState: 'ready',
    definition: '新树主转化漏斗第一步：这个窗口里第一次以未登录身份打开首页的访客，按那次到达的自然日分组；之后每一步都只算同一个人、在到达后 7 天内。',
    caveats: [
      '同一个访客在窗口里只算一次，从他在窗口里第一次打开首页算起，所以人数和首页的"首页访客"主数一致。',
      '分两条入口看，按最后一次接触推断（事件本身不记来源）：同一位访客当天（洛杉矶时间）早些时候在示例树上点过"Make your own tree"，点完之后的第一次首页浏览算"来自示例树"。点了登录的人，看登录前最后一次首页浏览从哪来；没点登录的，看到达那次首页浏览从哪来；其余是"直接到首页"。"找不到"和"已删除"的树页面上的同一个按钮不算。这个按钮会带人回到首页，所以常见的路线是首页 → 示例树 → "Make your own tree" → 首页 → 登录。',
      '推断的误差：同时开着几个标签页时，点完之后的第一次首页浏览未必是登录的那一页；当天点过、但那次到首页其实不是从那里来的，也会算"经示例树"；隔天才回到首页则算"直接到首页"。',
      '到达不满 7 天的那几天标"进行中"，后面几步的数字还会涨。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取浏览和点击事件，由数据库函数按窗口算好。',
  }),
  metric('funnelClickedSignIn', 'funnel', '点登录', 'clicked-sign-in', {
    dataState: 'ready',
    definition: '漏斗第二步：到达首页的人里，到达后 7 天内在同一个浏览器上点了"Continue with Google"的。',
    caveats: ['耗时是从到达到第一次点登录的中位数。'],
    source: '读取点登录事件，由数据库函数按窗口算好。',
  }),
  metric('funnelSignedUp', 'funnel', '注册成功', 'signed-up', {
    dataState: 'ready',
    definition: '漏斗第三步：点了登录之后、到达后 7 天内，在同一个浏览器上登录成功，而且这次登录新建了账号。',
    caveats: [
      '已经有账号的人再次登录不算，免得回访的人把这一步撑大。',
      '换了设备（比如手机上看首页、电脑上登录）就接不上，所以第 1 到第 3 步的转化偏低，是下限。',
    ],
    source: '读取登录结果事件，由数据库函数按窗口算好。',
  }),
  metric('funnelFirstTree', 'funnel', '建第一棵树', 'first-tree', {
    dataState: 'ready',
    definition: '漏斗第四步：这个新账号建的第一棵树，在到达后 7 天内建好的。',
    caveats: ['只认第一棵：第一棵晚于 7 天的话，之后的树也不算。'],
    source: '读取建树事件（数据库写入，树删了也还在），由数据库函数按窗口算好。',
  }),
  metric('funnelFirstPhoto', 'funnel', '加第一张照片', 'first-photo', {
    dataState: 'ready',
    definition: '漏斗第五步：那棵第一棵树的第一张照片，在到达后 7 天内加上的。',
    caveats: ['看的是第一棵树：第二棵树加了照片也不算。'],
    source: '读取加照片事件（数据库写入，照片删了也还在），由数据库函数按窗口算好。',
  }),
  metric('funnelDelivered', 'funnel', '被送达', 'delivered', {
    dataState: 'ready',
    definition: '漏斗第六步：那棵第一棵树在到达后 7 天内被送达，即第一次被不是 Owner 的真人打开，口径和北极星"被送达的树"一样。',
    caveats: [
      '第一次送达要在加第一张照片之后：树还空着时就被打开过，这棵树在漏斗里不算送达。树的浏览只记到小时，所以和照片同一个小时的送达也算，耗时按 0 算。',
      '复制过链接的第一棵树占比单独列在旁边，不算一步：地址栏和"Your trees"里也能直接复制。',
      'Owner 在从没登录过的浏览器上、或在专属域名上打开自己的树，仍会被算成送达。',
    ],
    source: '读取树的浏览事件，由数据库函数按窗口算好。',
  }),

  metric('signInSuccessRate', 'health', '登录成功率', 'sign-in-success', {
    dataState: 'ready',
    focus: true,
    definition: '登录成功率：点过登录按钮的访客里，在第一次点击之后 30 分钟内、在同一个浏览器上登录成功的比例；另列登录失败的次数。',
    caveats: [
      '按点击分组：每个访客在窗口里只算一次，从他在窗口里第一次点登录算起；之后又点的不另算。',
      '点击还不满 30 分钟、也还没登录成功的算"进行中"，不进分母，免得刚点的人看起来像失败。',
      '登录失败的次数单独列出，指 Google 或 Supabase 那一步没走通、跳回首页提示登录失败的那一支。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取点登录事件和登录结果事件，由数据库函数按窗口算好。',
  }),
  metric('capacity', 'health', '容量水位', 'capacity', {
    dataState: 'ready',
    focus: true,
    snapshot: true,
    definition: '站点各项硬限制的用量：全站照片数（上限 1500 张）、等候名单行数（上限 10000 行）、文件存储和数据库大小（相对 Supabase 免费额度），各自相对上限的比例。',
    caveats: [
      '到 80% 标黄，到 100% 标红。',
      '在读取存储和数据库大小的数据库函数上线之前，这两项会显示"迁移未应用"并标黄，不算错误。',
      '下行流量（egress）只给一个到 Supabase 用量页面的链接，看板本身读不到这个数字。',
    ],
    source: '读取照片表、等候名单表，以及数据库用量函数。',
  }),
  metric('cronHealth', 'health', '每日定时任务', 'daily-job', {
    dataState: 'ready',
    snapshot: true,
    definition: '每天的定时任务最近一次运行，唤醒和清理分开判断：超过 26 小时没有一次成功唤醒数据库记标红，最近一次清理有失败记标黄。',
    caveats: [
      '"清理"指的是把删除已满 30 天的树连同它的照片永久移除；清理失败会让过期的树和照片一直占着全站的照片上限和存储空间。',
      '还没有过一次成功唤醒时，从开始记录的那天算起 26 小时。',
      'Supabase 免费项目闲置 7 天会暂停，全站跟着挂：唤醒变红要马上看。',
    ],
    source: '读取定时任务运行事件，由数据库函数算好。',
  }),
  metric('wishlistRefusals', 'health', '等候名单被拒', 'wishlist-refusals', {
    dataState: 'ready',
    focus: true,
    definition: '等候名单表单的打开次数，和提交结果按成功、繁忙、已满、失败分类的次数。',
    caveats: [
      '繁忙和已满都意味着真人被挡在门外，而等候名单表里完全看不到痕迹，必须靠这个事件才能发现。',
      '繁忙指全站最近一分钟已经新增了 20 行，已满指表里已有 10000 行。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取表单打开和提交结果事件，由数据库函数按窗口算好。',
  }),
  metric('photoUploadFailures', 'health', '照片上传失败率', 'upload-failures', {
    dataState: 'ready',
    definition: '照片上传失败率：按文件计算，失败的文件数除以尝试上传的文件数，并按失败的环节和错误码拆分。',
    caveats: [
      '压缩在浏览器里完成，压缩失败时服务端完全看不到，必须靠这个事件才能发现。',
      '三个环节：在浏览器里压缩、上传文件、写进数据库；写进数据库时被拒的错误码就是上限一类的规则（如这棵树的照片已满 20 张）。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取上传事件，由数据库函数按窗口算好。',
  }),
  metric('serverErrors', 'health', '服务端错误', 'server-errors', {
    dataState: 'ready',
    definition: '服务端的错误次数，按路由模板（首页、登录回调、建树入口、树的页面）分类，其余路由的错误合成"其他"一行；附过去 365 天每天的错误数。',
    caveats: [
      '最常见的故障是数据库本身不可用，这种情况下事件也写不进去，是这项指标的盲区。',
      '只记路由模板；四个路由以外的错误只记成"其他"。都不记具体的地址、错误信息和树的链接。',
      '"上线以来"从开始记录的那天算起；趋势图上开始记录之前的日子画成空白、标"未记录"。',
    ],
    source: '读取服务端错误事件，由数据库函数按窗口算好。',
  }),

  metric('deliveredTrees', 'growth', '被送达的树', 'delivered-trees', {
    dataState: 'ready',
    focus: true,
    definition: '北极星指标：窗口里新被送达的树（至少被一位不是 Owner 的真人打开过，每棵树只在第一次被打开的那天算一次），另列今天和累计；送达率取窗口里建的、已满 72 小时的树作分母，其中建好 72 小时内被送达的作分子；附过去 365 天每天新送达的树。',
    caveats: [
      '示例树和导入的树，站点主人自己的账号和测试账号的树（包括已被彻底删除的），永远不计入。',
      '只认访客浏览器里树真正显示出来时发出的浏览事件：链接预览爬虫不会算成送达；主域名和专属域名都算。',
      'Owner 自己的浏览不算，包括 Owner 在登录之前在同一台设备上打开过的（登录时补记成 Owner 的）。仍然覆盖不到的：Owner 在一台从没登录过的浏览器上、或在专属域名上打开自己的树，仍会被算成送达。',
      '“满 72 小时”算到此刻，树一满 72 小时就进分母，还在 72 小时里的树不会被当成没送达；开始记录之前建的树不进送达率。浏览时间只记到小时。',
      '"上线以来"从开始记录的那天算起（2026-12-10）；那之前没有记录，趋势图上画成空白、标"未记录"，不是 0。',
    ],
    source: '读取浏览事件和建树事件，由数据库函数按窗口算好。',
  }),
  metric('emptyTreeRate', 'growth', '空树率', 'empty-trees', {
    dataState: 'ready',
    focus: true,
    snapshot: true,
    definition: '空树率：创建已满 24 小时、未被删除、仍然没有一张照片的树，除以创建已满 24 小时、未被删除的树。比例高，说明上传这一步卡住了人。',
    caveats: ['按当前状态计算，不区分曾经有过照片又被删掉的情况。', '排除测试账号、站点主人自己的账号、示例树和导入的树。'],
    source: '读取树表和照片表。',
  }),
  metric('sceneLoadFailures', 'growth', '3D 加载失败率', 'scene-failures', {
    dataState: 'ready',
    definition: '3D 场景加载失败率：按页面和设备拆分，分母是场景开始加载的次数，分子是加载失败的次数（不支持 WebGL，或 15 秒内没出图）；另外给出出图耗时的 p50 和 p90。',
    caveats: [
      '每次加载有自己的编号，开始和结果按编号对上；开始了却没等到结果的（页面先关了），也算在分母里，单独列出，不算失败。',
      '出图耗时只算出了图的那些次。',
      '只看主域名：专属域名上是导入的树。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取场景开始加载和加载结果的事件，由数据库函数按窗口算好。',
  }),
  metric('visitorsPerDeliveredTree', 'growth', '每棵送达树的访客', 'visitors-per-tree', {
    dataState: 'ready',
    definition: '窗口里新送达的树，每棵的外部访客数（不是 Owner 的真人，按树去重，算到今天）的中位数；另外给出当前“复制过链接已满 48 小时、仍然没人打开过”的树数。',
    caveats: [
      '只统计复制过链接的树，没有复制过链接的树看不出"发出去"的时间，不计入这一项；按第一次复制的时间算，已删除的树不算。',
      '“满 48 小时”算到此刻；这一项是当前状态，不随窗口变。',
      '同一个人在两棵树上各算一次：访客只按树去重，无法跨树认出同一个人。',
    ],
    source: '读取浏览事件和复制链接事件，由数据库函数算好；已删除的树读树表。',
  }),
  metric('pinFriction', 'growth', 'PIN 摩擦', 'pin-friction', {
    dataState: 'ready',
    definition: 'PIN 摩擦：以访客和树的组合为单位，看到 PIN 页面的组合中在同一窗口里、看到之后输对的比例，以及触发锁定的组合数；另外给出当前被锁定的树数。',
    caveats: [
      '锁定的组合多，往往说明 Owner 给错了 PIN，或者没有把 PIN 告诉对方；这些树永远到不了"被送达"这一步。',
      '同一个访客在同一棵树上不管试了几次都只算一组；Owner 自己不算。',
      '"当前被锁定的树"是现在的状态，不随窗口变：没删的树里，锁定时间还没到的。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取 PIN 结果事件，由数据库函数按窗口算好；当前被锁的树直接读树表。',
  }),
  metric('deletionSignals', 'growth', '删除信号', 'deletions', {
    dataState: 'ready',
    definition: '删除、永久删除、30 天到期清理和恢复的次数。',
    caveats: [
      '刚建完就永久删除的次数偏多，往往是体验上的问题。',
      '直接永久删除只算一次永久删除；先删除、再从已删除的树里永久删除，各算一次。',
      '删账号时连带删掉的树不算在这四项里。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取树的变更事件，由数据库函数按窗口算好。',
  }),
  metric('ceilings', 'growth', '触顶', 'ceilings', {
    dataState: 'ready',
    snapshot: true,
    definition: '触顶情况：有满 20 张照片的树的数量，有满 3 棵树的 Owner 的数量，以及每棵树照片数的中位数。用来判断现在的上限设得是不是太紧。',
    caveats: ['3 棵树和建树时的上限算法一样：没删的，加上 30 天内删掉、还能恢复的；已经彻底删除的不算。'],
    source: '读取树表和照片表。',
  }),
  metric('returningOwners', 'growth', '回访 Owner', 'returning-owners', {
    dataState: 'ready',
    definition: '回访 Owner：第一次建树已满 7 天的 Owner 中，在这个窗口里、第一次建树那天之后的某个自然日有过 Owner 侧动作（加照片、复制链接、打开自己的页面）的比例。',
    caveats: [
      '不能用最近一次登录时间：那个字段每次都会被覆盖，而登录状态会一直续期，回访的人不一定会再走一次登录流程。',
      '分母是今天为止第一棵树已满 7 天的所有 Owner，不随窗口变；窗口只决定看哪几天有没有回来。',
      '开始记录之前的动作没有记录，看不到。',
      '"上线以来"从开始记录的那天算起。',
    ],
    source: '读取建树、加照片、复制链接和 Owner 页面的浏览事件，并结合树表，由数据库函数按窗口算好。',
  }),
];

export const EVENTS: readonly EventDef[] = [
  { key: 'page_view', label: '打开了一个页面', side: '浏览器' },
  { key: 'tree_view', label: '树的页面渲染完成（设了 PIN 的树在 PIN 通过之后）', side: '浏览器' },
  { key: 'click_sign_in', label: '点击了登录按钮', side: '浏览器' },
  { key: 'click_open_demo', label: '点击了去示例树的链接', side: '浏览器' },
  { key: 'click_make_own', label: '点击了"做一棵自己的树"', side: '浏览器' },
  { key: 'auth_result', label: '登录流程返回了结果', side: '服务端' },
  { key: 'wishlist_open', label: '打开了加入等候名单的表单', side: '浏览器' },
  { key: 'wishlist_result', label: '提交了等候名单表单并收到结果', side: '浏览器' },
  { key: 'tree_created', label: '新建了一棵树', side: '数据库' },
  { key: 'photo_added', label: '给一棵树加了一张照片', side: '数据库' },
  { key: 'tree_deleted', label: '删除了一棵树（软删除、永久删除或清理）', side: '数据库' },
  { key: 'tree_restored', label: '恢复了一棵被删除的树', side: '数据库' },
  { key: 'photo_upload', label: '尝试上传了一张照片', side: '浏览器' },
  { key: 'copy_link', label: '复制了分享链接', side: '浏览器' },
  { key: 'pin_result', label: '显示了 PIN 输入框，或输入 PIN 后收到了结果', side: '浏览器' },
  { key: 'scene_start', label: '3D 场景开始加载', side: '浏览器' },
  { key: 'scene_load', label: '3D 场景的加载流程结束', side: '浏览器' },
  { key: 'server_error', label: '服务端出现了一次错误', side: '服务端' },
  { key: 'cron_run', label: '每日定时任务运行了一次', side: '服务端' },
];

/** 通用口径: time zone, windows, UV, PV, CTR, environment, internal traffic, bots, host, device. */
export const GENERAL_RULES: readonly { term: string; text: string }[] = [
  {
    term: '时区与窗口',
    text: '所有指标按 America/Los_Angeles 的自然日计算。默认给三个窗口：今天、近 7 天、上线以来（2026-12-06 起；按事件算的数从开始记录的那天起，2026-12-10）。日度趋势以今天为终点，展示过去 365 天：上线前的日子记为 0；按事件算的趋势里，开始记录之前的日子画成空白、标"未记录"，不是 0。',
  },
  {
    term: 'UV',
    text: '访客数，按访客 ID 去重计数。这个 ID 是首次访问时生成的随机值，存在第一方 cookie 里，不含任何个人信息，按站点域名隔离。',
  },
  {
    term: 'PV',
    text: '页面真正渲染的次数，仅作参考，不参与任何点击率的计算，因为刷新和 Owner 自己反复打开会把这个数字推高。',
  },
  {
    term: 'CTR',
    text: '点击率一律按 UV 计算：点过的访客数除以看到按钮的访客数，不按 PV 算。',
  },
  {
    term: '环境',
    text: '只统计生产环境、主域名或专属域名下的访问；预览环境、本地开发和自动化测试一律不计入。',
  },
  {
    term: '内部流量',
    text: '站点主人自己的账号单独打标为内部流量，看板默认过滤掉，但不删除这些数据。',
  },
  {
    term: '测试账号',
    text: '自动化测试用的账号按邮箱的形状识别，一律排除在每一个数字之外，避免测试运行污染真实数据。',
  },
  {
    term: 'Bot',
    text: '只认真正执行了网页脚本的访问；服务端记录的访问按浏览器标识打标是否疑似 Bot，并跳过预抓取和探测请求。打标而不丢弃，方便看 Bot 占比。',
  },
  {
    term: 'Host',
    text: '只区分主域名和专属域名两种，不记录具体的域名本身：专属域名本身就等于一条分享链接。',
  },
  {
    term: '设备',
    text: '浏览器端记录的访问带手机或电脑的区分；数据库触发器写入的事件没有设备信息。',
  },
];

export const METRIC_BY_KEY: Readonly<Record<MetricKey, MetricDef>> = Object.fromEntries(
  METRICS.map((m) => [m.key, m]),
) as Record<MetricKey, MetricDef>;

export function groupBySlug(slug: string): GroupDef | undefined {
  return GROUPS.find((g) => g.slug === slug);
}

export function metricsOf(group: GroupKey): MetricDef[] {
  return METRICS.filter((m) => m.group === group);
}
