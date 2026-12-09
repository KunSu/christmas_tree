import { METRIC_BY_KEY, metricsOf, type MetricKey } from '../../../dashboard/catalog';
import type { CapacityItem, DashboardView } from '../../../dashboard/types';
import { StatusMark } from '../Badges';
import { fmtAmount, fmtBytes, fmtCapacityPct, fmtInt, fmtPct } from '../format';
import Icon from '../Icon';
import MetricCard from '../MetricCard';
import { Tier } from '../Screen';

interface Props {
  view: DashboardView;
  windowLabel: string;
  query: string;
}

/** 健康: capacity from the tables today; the rest waits for events. */
export function Health({ view, windowLabel, query }: Props) {
  return (
    <>
      <div className="mt-6 grid gap-3.5">
        <MetricCard metric={METRIC_BY_KEY.capacity} status={view.statuses.capacity} windowLabel={windowLabel} query={query}>
          <Capacity items={view.health.capacity} egressUrl={view.health.egressUrl} />
        </MetricCard>
      </div>
      <Rest group="health" done={['capacity']} view={view} windowLabel={windowLabel} query={query} />
    </>
  );
}

/** 增长: the empty-tree rate and ceilings from the tables; the rest waits for events. */
export function Growth({ view, windowLabel, query }: Props) {
  const { emptyTrees, ceilings } = view.health;
  return (
    <>
      <div className="mt-6 grid gap-3.5 lg:grid-cols-2">
        <MetricCard metric={METRIC_BY_KEY.deliveredTrees} windowLabel={windowLabel} query={query} />
        <MetricCard metric={METRIC_BY_KEY.emptyTreeRate} windowLabel={windowLabel} query={query}>
          <p className="text-[40px] leading-none font-semibold tracking-tight">{fmtPct(emptyTrees.rate)}</p>
          <p className="mt-1.5 text-[12px] text-db-mfg">
            {emptyTrees.eligible === 0
              ? '还没有建好满 24 小时的树。'
              : `${fmtInt(emptyTrees.eligible)} 棵建好满 24 小时、没删的树里，${fmtInt(emptyTrees.empty)} 棵还没有照片。`}
          </p>
          <p className="mt-2.5 border-t border-dashed border-db-line pt-2.5 text-[12px] text-db-mfg">
            只看趋势，不设红黄线。
          </p>
        </MetricCard>
        <MetricCard metric={METRIC_BY_KEY.ceilings} windowLabel={windowLabel} query={query} className="lg:col-span-2">
          <dl className="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
            <Stat label="照片满 20 张的树" value={fmtInt(ceilings.treesAtPhotoLimit)} unit="棵" />
            <Stat label="树满 3 棵的 Owner" value={fmtInt(ceilings.ownersAtTreeLimit)} unit="人" />
            <Stat
              label="每棵树照片数（中位数）"
              value={ceilings.medianPhotosPerTree === null ? '—' : String(ceilings.medianPhotosPerTree)}
              unit={ceilings.medianPhotosPerTree === null ? '' : '张'}
            />
          </dl>
        </MetricCard>
      </div>
      <Rest group="growth" done={['deliveredTrees', 'emptyTreeRate', 'ceilings']} view={view} windowLabel={windowLabel} query={query} />
    </>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="rounded-[9px] border border-db-line px-3 py-2.5">
      <dt className="text-[11.5px] text-db-mfg">{label}</dt>
      <dd className="text-[26px] font-semibold tracking-tight">
        {value}
        {unit ? <small className="ml-1 text-[13px] font-medium text-db-mfg">{unit}</small> : null}
      </dd>
    </div>
  );
}

function Capacity({ items, egressUrl }: { items: CapacityItem[]; egressUrl: string | null }) {
  return (
    <>
      <ul>
        {items.map((item) => (
          <li key={item.key} className="border-t border-db-line py-2.5 first:border-t-0 first:pt-0">
            <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[12.5px]">
              <span className="flex-1 text-db-fg2">{item.label}</span>
              {item.used === null ? (
                <span className="text-db-mfg">读不到 · {item.unreadableReason ?? '读取失败'}</span>
              ) : (
                <span className="tabular-nums text-db-mfg">
                  {fmtAmount(item.used, item.unit)} / {fmtAmount(item.limit, item.unit)}
                </span>
              )}
              <b className="min-w-11 text-right tabular-nums">{fmtCapacityPct(item)}</b>
              {item.status !== 'none' ? <StatusMark status={item.status} /> : null}
            </div>
            <div
              role="meter"
              aria-label={item.label}
              aria-valuemin={0}
              aria-valuemax={item.limit}
              aria-valuenow={item.used ?? undefined}
              aria-valuetext={item.used === null ? `读不到：${item.unreadableReason ?? '读取失败'}` : fmtCapacityPct(item)}
              className={`relative h-2 rounded-full ${item.used === null ? 'border border-dashed border-db-line2' : 'bg-db-muted'}`}
            >
              {item.ratio !== null ? (
                <span
                  className={`absolute inset-y-0 left-0 rounded-full ${
                    item.status === 'alert' ? 'bg-db-red' : item.status === 'warn' ? 'bg-db-amber' : 'bg-db-accent'
                  }`}
                  style={{ width: `${Math.min(1, item.ratio) * 100}%` }}
                />
              ) : null}
              {/* 80%: where yellow starts */}
              <span aria-hidden="true" className="absolute -inset-y-[3px] left-[80%] w-[1.5px] bg-db-mfg2 opacity-70" />
            </div>
            {item.eventsBytes !== undefined ? (
              <p className="mt-1.5 text-[12px] tabular-nums text-db-mfg">
                {item.eventsBytes === null ? '其中 Events 表：读不到' : `其中 Events 表 ${fmtBytes(item.eventsBytes)}`}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-dashed border-db-line pt-2.5 text-[12px] text-db-mfg">
        下行流量（egress）不在任何表里：
        {egressUrl ? (
          <a href={egressUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-db-accent hover:underline">
            去 Supabase 用量页看
            <Icon name="external" className="size-3" />
          </a>
        ) : (
          <span>项目地址认不出来，没有用量页链接。</span>
        )}
        <span>竖线是 80%，到这里变黄；到 100% 变红。</span>
      </p>
    </>
  );
}

/** The group's remaining metrics, 重点 first. */
function Rest({
  group,
  done,
  view,
  windowLabel,
  query,
}: Props & { group: 'health' | 'growth' | 'landing' | 'demo'; done: MetricKey[] }) {
  const rest = metricsOf(group)
    .filter((m) => !done.includes(m.key))
    .sort((a, b) => Number(b.focus) - Number(a.focus));
  if (rest.length === 0) return null;
  return (
    <Tier title="等事件接入">
      <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {rest.map((m) => (
          <MetricCard key={m.key} metric={m} status={view.statuses[m.key]} windowLabel={windowLabel} query={query} />
        ))}
      </div>
    </Tier>
  );
}

/** 首页 and 示例树: everything waits for its numbers to be computed from the Events (PR 4). */
export function PendingGroup({ group, view, windowLabel, query }: Props & { group: 'landing' | 'demo' }) {
  const metrics = metricsOf(group).sort((a, b) => Number(b.focus) - Number(a.focus));
  return (
    <>
      <p className="mt-6 flex items-start gap-2 rounded-xl border border-dashed border-db-line2 px-4 py-3 text-[12.5px] text-db-mfg">
        <Icon name="info" className="mt-0.5 size-4" />
        这一组的数要按页面访问和点击的记录来算。记录已经开始（见记录接入），但这些数还没按记录算出来，所以现在全部是待接入，不放假数。
      </p>
      <div className="mt-3.5 grid gap-3.5 md:grid-cols-2">
        {metrics.map((m) => (
          <MetricCard key={m.key} metric={m} status={view.statuses[m.key]} windowLabel={windowLabel} query={query} />
        ))}
      </div>
    </>
  );
}
