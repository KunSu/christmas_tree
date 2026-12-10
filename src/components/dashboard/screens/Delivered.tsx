import { METRIC_BY_KEY } from '../../../dashboard/catalog';
import type { DashboardView, DeliveredView } from '../../../dashboard/types';
import DailyChart from '../DailyChart';
import { eventWindowLabel, fmtInt, fmtPct, windowDays } from '../format';
import MetricCard, { UnreadableBody } from '../MetricCard';

interface Props {
  view: DashboardView;
  windowLabel: string;
  query: string;
}

/** A median: whole numbers as they are, a half with one decimal; "—" without one. */
const fmtMedian = (m: number | null) => (m === null ? '—' : Number.isInteger(m) ? fmtInt(m) : m.toFixed(1));

const RESIDUAL = 'Owner 在从没登录过的浏览器上、或在专属域名上打开自己的树，仍会被算成送达。';

/**
 * 被送达的树 (the north star) on the growth screen, from `dashboard_delivered()`:
 * newly Delivered trees in the window with today and the total beside them,
 * the 72-hour rate and the daily trend; then the median visitors per
 * Delivered tree and the links nobody has opened. Two cards, laid out in the
 * growth screen's two-column grid. If the function cannot be read, both say
 * so instead of showing 0.
 */
export default function DeliveredCards({ view, windowLabel, query }: Props) {
  const { delivered } = view;
  const unreadable = delivered.state === 'unreadable' ? delivered.reason : undefined;
  const label = delivered.state === 'ok' ? eventWindowLabel(view.window, delivered.recordingStart) : windowLabel;
  const card = { windowLabel: label, query, unreadable };

  return (
    <>
      <MetricCard metric={METRIC_BY_KEY.deliveredTrees} {...card} className="lg:col-span-2">
        {delivered.state === 'ok' ? (
          <>
            <DeliveredFigures delivered={delivered} />
            <p className="mt-1.5 mb-3 text-[12px] text-db-mfg">
              {delivered.within72h.trees === 0
                ? '这个窗口里建的树还没有一棵满 72 小时，送达率暂时没有。'
                : `${fmtInt(delivered.within72h.trees)} 棵已满 72 小时的树里，${fmtInt(delivered.within72h.delivered)} 棵在 72 小时内被送达。`}
            </p>
            <DailyChart
              daily={delivered.deliveredDaily}
              startDay={delivered.recordingStart}
              windowFrom={view.window === 'launch' ? delivered.recordingStart : windowDays(view.window, view.today, view.launchDay)[0]}
              windowLabel={windowLabel}
              title="每日新送达的树"
              unit="棵"
              startLabel="开始记录"
              beforeLabel="未记录"
              column="新送达"
            />
            <p className="mt-2.5 border-t border-dashed border-db-line pt-2.5 text-[12px] text-db-mfg">{RESIDUAL}</p>
          </>
        ) : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.visitorsPerDeliveredTree} {...card}>
        {delivered.state === 'ok' ? (
          <>
            <dl>
              <dt className="text-[12px] text-db-mfg">每棵送达树的外部访客（中位数）</dt>
              <dd className="text-[32px] leading-tight font-semibold tracking-tight tabular-nums">
                {fmtMedian(delivered.visitorsPerTree.median)}
              </dd>
            </dl>
            <p className="text-[12px] text-db-mfg">
              {delivered.visitorsPerTree.trees === 0
                ? '这个窗口里还没有新送达的树。'
                : `${fmtInt(delivered.visitorsPerTree.trees)} 棵送达的树，按首次送达的日子算进窗口；访客数算到今天。`}
            </p>
            <dl className="mt-2.5 border-t border-dashed border-db-line pt-2.5">
              <dt className="text-[12px] text-db-mfg">发出去了但还没人看</dt>
              <dd className="text-[24px] leading-tight font-semibold tabular-nums">{fmtInt(delivered.unseenAfterCopy.unseen)}</dd>
            </dl>
            <p className="text-[12px] text-db-mfg">
              {`复制链接满 48 小时的 ${fmtInt(delivered.unseenAfterCopy.copied)} 棵树里（当前），还没有一位不是 Owner 的人打开过的。`}
            </p>
          </>
        ) : null}
      </MetricCard>
    </>
  );
}

/** The north star's body on the overview: the same figures, or why there are none. */
export function NorthStarBody({ view }: { view: DashboardView }) {
  const { delivered } = view;
  if (delivered.state === 'unreadable') return <UnreadableBody reason={delivered.reason} />;
  return (
    <>
      <DeliveredFigures delivered={delivered} />
      <p className="mt-1.5 text-[12px] text-db-mfg">{eventWindowLabel(view.window, delivered.recordingStart)}</p>
    </>
  );
}

function DeliveredFigures({ delivered }: { delivered: DeliveredView }) {
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
      <p className="text-[40px] leading-none font-semibold tracking-tight">
        {fmtInt(delivered.delivered)}
        <small className="ml-1 text-[15px] font-medium tracking-normal text-db-mfg">棵新送达</small>
      </p>
      <dl className="flex gap-6 text-[12.5px]">
        <div>
          <dt className="text-db-mfg">今天</dt>
          <dd className="text-[20px] font-semibold tabular-nums">{fmtInt(delivered.today)}</dd>
        </div>
        <div>
          <dt className="text-db-mfg">累计</dt>
          <dd className="text-[20px] font-semibold tabular-nums">{fmtInt(delivered.total)}</dd>
        </div>
        <div>
          <dt className="text-db-mfg">72 小时送达率</dt>
          <dd className="text-[20px] font-semibold tabular-nums">{fmtPct(delivered.within72h.rate)}</dd>
        </div>
      </dl>
    </div>
  );
}
