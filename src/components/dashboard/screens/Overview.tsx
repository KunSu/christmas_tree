import Link from 'next/link';
import { EVENTS, GROUPS, METRICS, METRIC_BY_KEY, type GroupKey } from '../../../dashboard/catalog';
import type { DashboardView } from '../../../dashboard/types';
import { DataStateBadge, StatusMark } from '../Badges';
import { eventWindowLabel, fmtCapacityPct, fmtInt, fmtPct } from '../format';
import { definitionAnchor, groupHref } from '../href';
import Icon from '../Icon';
import MetricHelp from '../MetricHelp';
import { Tier } from '../Screen';
import { NorthStarBody } from './Delivered';

/** 概览: the north star, what is red or yellow, and one row into each group. */
export default function Overview({ view, windowLabel, query }: { view: DashboardView; windowLabel: string; query: string }) {
  const north = METRIC_BY_KEY.deliveredTrees;
  const alerts = view.attention.filter((a) => a.status === 'alert').length;
  const warns = view.attention.length - alerts;

  return (
    <>
      <div className="mt-6 grid gap-3.5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="north-star-title"
          className="relative rounded-xl border border-db-line2 bg-db-card px-[18px] py-4 shadow-db before:absolute before:top-4 before:-left-px before:h-[22px] before:w-[3px] before:rounded-r before:bg-db-fg"
        >
          <header className="mb-3 flex flex-wrap items-center gap-2">
            <h2 id="north-star-title" className="text-[14.5px] font-medium text-db-fg2">
              <MetricHelp
                id="north-star-help"
                name={north.name}
                definition={north.definition}
                href={groupHref('definitions', query, definitionAnchor('growth', north.anchor))}
              />
            </h2>
            <span className="rounded-full bg-db-accent-bg px-2 py-0.5 font-mono text-[10.5px] font-semibold tracking-wider text-db-accent">
              北极星
            </span>
            <span className="ml-auto">
              <DataStateBadge state={north.dataState} />
            </span>
          </header>
          <p className="mb-3 text-[12.5px] text-db-mfg">
            一棵树被不是 Owner 的人真正打开过，礼物才算送到。这是整个看板最重要的数。
          </p>
          <NorthStarBody view={view} />
        </section>

        <section aria-labelledby="attention-title" className="rounded-xl border border-db-line bg-db-card px-4 py-3.5 shadow-db">
          <header className="mb-2.5 flex flex-wrap items-center gap-2">
            <h2 id="attention-title" className="text-[14.5px] font-medium text-db-fg2">
              需要你看一眼
            </h2>
            <span className="ml-auto flex gap-1.5 text-[11.5px] text-db-mfg">
              <span>需处理 {alerts}</span>
              <span aria-hidden="true">·</span>
              <span>留意 {warns}</span>
            </span>
          </header>
          {view.attention.length === 0 ? (
            <p className="flex items-center gap-2 rounded-lg border border-dashed border-db-line2 px-3 py-4 text-[13px] text-db-mfg">
              <Icon name="check" className="size-4" />
              现在没有红色或黄色的项。
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12.5px] max-sm:block">
                <thead className="max-sm:sr-only">
                  <tr className="text-left text-[11.5px] text-db-mfg">
                    <th scope="col" className="border-b border-db-line px-2 py-2 font-medium whitespace-nowrap">关注项</th>
                    <th scope="col" className="border-b border-db-line px-2 py-2 font-medium whitespace-nowrap">读数</th>
                    <th scope="col" className="border-b border-db-line px-2 py-2 font-medium whitespace-nowrap">发生了什么</th>
                  </tr>
                </thead>
                <tbody className="max-sm:block">
                  {view.attention.map((item, i) => {
                    const metric = METRIC_BY_KEY[item.metric];
                    const slug = GROUPS.find((g) => g.key === metric.group)?.slug ?? '';
                    return (
                      <tr
                        key={`${item.metric}-${i}`}
                        className="align-top hover:bg-db-hover max-sm:block max-sm:border-b max-sm:border-db-line max-sm:py-2.5"
                      >
                        <td className="border-b border-db-line px-2 py-2 max-sm:block max-sm:border-0 max-sm:p-0">
                          <span className="flex flex-col items-start gap-1 max-sm:flex-row max-sm:items-center max-sm:gap-2">
                            <StatusMark status={item.status} />
                            <Link href={groupHref(slug, query, metric.anchor)} className="font-medium text-db-fg hover:underline">
                              {item.label}
                            </Link>
                          </span>
                        </td>
                        <td className="border-b border-db-line px-2 py-2 whitespace-nowrap tabular-nums text-db-fg2 max-sm:mt-1 max-sm:block max-sm:border-0 max-sm:p-0">
                          {item.reading}
                        </td>
                        <td className="border-b border-db-line px-2 py-2 text-db-fg2 max-sm:mt-0.5 max-sm:block max-sm:border-0 max-sm:p-0 max-sm:text-db-mfg">
                          {item.what}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <Tier title="按问题进入">
        <ul className="overflow-hidden rounded-xl border border-db-line bg-db-card shadow-db">
          {GROUPS.filter((g) => g.key !== 'overview').map((group) => {
            const head = headline(group.key, view, windowLabel);
            return (
              <li key={group.key} className="border-t border-db-line first:border-t-0">
                <Link
                  href={groupHref(group.slug, query)}
                  className="grid grid-cols-[28px_minmax(0,1.3fr)_minmax(0,1fr)_auto_14px] items-center gap-3.5 px-4 py-3 hover:bg-db-hover max-md:grid-cols-[28px_minmax(0,1fr)_auto_14px] max-md:gap-2.5 max-md:px-3"
                >
                  <span className="grid size-7 place-items-center rounded-[7px] bg-db-muted text-db-fg2">
                    <Icon name={group.key} className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <b className="block text-[13.5px] font-medium">{group.question}</b>
                    <span className="text-[11.5px] text-db-mfg">{group.label}</span>
                  </span>
                  <span className="min-w-0 text-[13px] text-db-fg2 max-md:col-start-2 max-md:col-end-4 max-md:row-start-2">
                    {head.value !== null ? (
                      <>
                        <b className="mr-1 text-[17px] font-semibold text-db-fg max-md:text-[15px]">{head.value}</b>
                        {head.caption}
                      </>
                    ) : (
                      <span className="text-db-mfg">{head.caption}</span>
                    )}
                  </span>
                  <span className="max-md:col-start-3 max-md:row-start-1">
                    {head.status !== 'none' ? (
                      <StatusMark status={head.status} />
                    ) : head.state ? (
                      <DataStateBadge state={head.state} />
                    ) : null}
                  </span>
                  <span className="text-db-mfg2 max-md:col-start-4 max-md:row-span-2 max-md:row-start-1">
                    <Icon name="chevron" className="size-3.5" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Tier>
    </>
  );
}

interface Headline {
  /** The number in bold, or null when there is none yet. */
  value: string | null;
  caption: string;
  state: 'ready' | 'pending' | null;
  status: 'none' | 'warn' | 'alert';
}

function headline(key: GroupKey, view: DashboardView, windowLabel: string): Headline {
  const statusOf = (group: GroupKey) => {
    const keys = METRICS.filter((m) => m.group === group).map((m) => view.statuses[m.key] ?? 'none');
    return keys.includes('alert') ? 'alert' : keys.includes('warn') ? 'warn' : 'none';
  };
  switch (key) {
    case 'wishlist': {
      const countries = view.wishlist.byCountry.filter((c) => c.code !== null).length;
      return {
        value: fmtInt(view.wishlist.total),
        caption: `人 · ${countries} 个国家/地区 · ${windowLabel}新增 ${fmtInt(view.wishlist.joinsInWindow)}`,
        state: 'ready',
        status: statusOf(key),
      };
    }
    case 'landing': {
      const { landing } = view;
      if (landing.state === 'unreadable') return { value: null, caption: `读不到（${landing.reason}）`, state: 'ready', status: statusOf(key) };
      return {
        value: fmtInt(landing.visitors.signedOut),
        caption: `位未登录访客（${eventWindowLabel(view.window, landing.recordingStart)}）· 登录点击率 ${fmtPct(landing.signInRate.rate, 1)}`,
        state: 'ready',
        status: statusOf(key),
      };
    }
    case 'demo': {
      const { demo } = view;
      if (demo.state === 'unreadable') return { value: null, caption: `读不到（${demo.reason}）`, state: 'ready', status: statusOf(key) };
      return {
        value: fmtInt(demo.visitors.all),
        caption: `位示例树访客（${eventWindowLabel(view.window, demo.recordingStart)}）· 点击率 ${fmtPct(demo.makeOwnRate.rate, 1)}`,
        state: 'ready',
        status: statusOf(key),
      };
    }
    case 'funnel': {
      const { funnel } = view;
      if (funnel.state === 'unreadable') return { value: null, caption: `读不到（${funnel.reason}）`, state: 'ready', status: statusOf(key) };
      const [arrived, , signedUp] = funnel.paths.all;
      return {
        value: fmtInt(arrived.people),
        caption: `人到达首页（${eventWindowLabel(view.window, funnel.recordingStart)}）· 注册 ${fmtPct(ratio(signedUp.people, arrived.people), 1)}`,
        state: 'ready',
        status: statusOf(key),
      };
    }
    case 'health': {
      const readable = view.health.capacity.filter((c) => c.ratio !== null);
      const top = readable.reduce<(typeof readable)[number] | null>((max, c) => (max === null || c.ratio! > max.ratio! ? c : max), null);
      return {
        value: top === null ? null : fmtCapacityPct(top),
        caption: top === null ? '容量读不到' : '容量最高的一项（当前）',
        state: 'ready',
        status: statusOf(key),
      };
    }
    case 'growth':
      return {
        value: fmtPct(view.health.emptyTrees.rate),
        caption: `空树率（当前，${fmtInt(view.health.emptyTrees.empty)} / ${fmtInt(view.health.emptyTrees.eligible)} 棵）`,
        state: 'ready',
        status: statusOf(key),
      };
    case 'events':
      if (view.events.unreadableReason) {
        return { value: null, caption: `读不到（${view.events.unreadableReason}）`, state: null, status: 'warn' };
      }
      return { value: `${view.events.perName.filter((e) => e.arriving).length} / ${EVENTS.length}`, caption: '个事件近 7 天已接入', state: null, status: 'none' };
    case 'definitions':
      return { value: String(METRICS.length), caption: '个指标的口径和来源', state: null, status: 'none' };
    default:
      return { value: null, caption: '待接入：记录已开始，这个数还没按记录算出来', state: 'pending', status: statusOf(key) };
  }
}

function ratio(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}
