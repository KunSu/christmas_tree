import { notFound } from 'next/navigation';
import { groupBySlug, type GroupKey } from '../../../dashboard/catalog';
import { debugModeOn, requireDashboardOwner } from '../../../dashboard/gate';
import { parseWindow } from '../../../dashboard/metrics';
import { WINDOW_LABEL } from '../../../components/dashboard/format';
import { dashboardQuery } from '../../../components/dashboard/href';
import Screen, { LoadProblem } from '../../../components/dashboard/Screen';
import { Definitions, Events } from '../../../components/dashboard/screens/Catalog';
import Demo from '../../../components/dashboard/screens/Demo';
import Funnel from '../../../components/dashboard/screens/Funnel';
import Landing from '../../../components/dashboard/screens/Landing';
import { Growth, Health } from '../../../components/dashboard/screens/HealthGrowth';
import Wishlist from '../../../components/dashboard/screens/Wishlist';
import { dashboardView } from '../view';

const LEADS: Partial<Record<GroupKey, string>> = {
  wishlist: '名单只在这里看，不提供导出。',
  landing: '有多少人来首页，多少人点了登录。按事件算，从开始记录的那天起。',
  demo: '示例树有没有被看到，看完有没有人去做自己的树。按事件算，从开始记录的那天起。',
  funnel: '一个新访客变成送出礼物的 Owner，中间每一步还剩多少人。',
  health: '容量、登录、定时任务和各处的失败：在用户被悄悄挡住之前先看到。按事件算的数从开始记录的那天起。',
  growth: '树做出来以后，有没有真的送到人手里。',
  events: '每个计划记录的事件：它是什么、在哪记录、接入了没有。',
  definitions: '每个指标的定义、注意事项和数据来源，以及所有数字共用的口径。',
};

/** One group's screen. An unknown group is a 404, decided after the gate. */
export default async function DashboardGroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ group: string }>;
  searchParams: Promise<{ window?: string | string[] }>;
}) {
  const owner = await requireDashboardOwner();
  const [{ group: slug }, sp] = await Promise.all([params, searchParams]);
  const group = groupBySlug(slug);
  if (!group || group.key === 'overview') notFound();

  const window = parseWindow(sp.window);
  const debug = await debugModeOn(owner);
  const query = dashboardQuery({ window, debug });
  const windowLabel = WINDOW_LABEL[window];
  const lead = LEADS[group.key];

  // This screen comes from the catalog alone, with no data to read.
  if (group.key === 'definitions') {
    return (
      <Screen group={group} window={window} debug={debug} days={null} lead={lead}>
        <Definitions query={query} />
      </Screen>
    );
  }

  const result = await dashboardView(owner, window);
  if (result.state !== 'ok') {
    return (
      <Screen group={group} window={window} debug={debug} days={null} lead={lead}>
        <LoadProblem state={result.state} />
      </Screen>
    );
  }
  const { view } = result;
  const props = { view, windowLabel, query };
  return (
    <Screen group={group} window={window} debug={debug} days={view} lead={lead}>
      {group.key === 'wishlist' ? <Wishlist {...props} /> : null}
      {group.key === 'funnel' ? <Funnel {...props} /> : null}
      {group.key === 'health' ? <Health {...props} /> : null}
      {group.key === 'growth' ? <Growth {...props} /> : null}
      {group.key === 'events' ? <Events view={view} query={query} /> : null}
      {group.key === 'landing' ? <Landing {...props} /> : null}
      {group.key === 'demo' ? <Demo {...props} /> : null}
    </Screen>
  );
}
