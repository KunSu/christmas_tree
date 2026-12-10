import { METRIC_BY_KEY } from '../../../dashboard/catalog';
import type { DashboardView, PeopleAndClicks, RateOf } from '../../../dashboard/types';
import DailyChart from '../DailyChart';
import { eventWindowLabel, fmtInt, fmtPct, windowDays } from '../format';
import MetricCard from '../MetricCard';

const th = 'border-b border-db-line px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-db-mfg';
const td = 'border-b border-db-line px-2.5 py-2 tabular-nums';

/**
 * 示例树, from `dashboard_demo()`: Demo tree visitors (from the landing page
 * or not) with their daily trend, "Make your own tree" on the Demo tree with
 * the not-found and deleted pages apart, the Demo tree's click-through rate
 * and the landing-to-Demo click-through rate. If the function cannot be
 * read, every card says so instead of showing 0.
 */
export default function Demo({ view, windowLabel, query }: { view: DashboardView; windowLabel: string; query: string }) {
  const { demo } = view;
  const unreadable = demo.state === 'unreadable' ? demo.reason : undefined;
  const label = demo.state === 'ok' ? eventWindowLabel(view.window, demo.recordingStart) : windowLabel;
  const card = { windowLabel: label, query, unreadable };

  return (
    <div className="mt-6 grid gap-3.5 lg:grid-cols-2">
      <MetricCard metric={METRIC_BY_KEY.demoVisitors} {...card} className="lg:col-span-2">
        {demo.state === 'ok' ? (
          <>
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <p className="text-[40px] leading-none font-semibold tracking-tight">
                {fmtInt(demo.visitors.all)}
                <small className="ml-1 text-[15px] font-medium tracking-normal text-db-mfg">位示例树访客</small>
              </p>
              <dl className="flex gap-6 text-[12.5px]">
                <div>
                  <dt className="text-db-mfg">从首页点进来</dt>
                  <dd className="text-[20px] font-semibold tabular-nums">{fmtInt(demo.visitors.fromLanding)}</dd>
                </div>
                <div>
                  <dt className="text-db-mfg">直接打开或从别处来</dt>
                  <dd className="text-[20px] font-semibold tabular-nums">{fmtInt(demo.visitors.other)}</dd>
                </div>
              </dl>
            </div>
            <p className="mt-1.5 mb-3 text-[12px] text-db-mfg">
              这个窗口里只要有一次是从首页的链接点进来的，就算从首页来。首页上嵌的示例树预览不算。
            </p>
            <DailyChart
              daily={demo.visitorsDaily}
              startDay={demo.recordingStart}
              windowFrom={view.window === 'launch' ? demo.recordingStart : windowDays(view.window, view.today, view.launchDay)[0]}
              windowLabel={windowLabel}
              title="每日示例树访客"
              startLabel="开始记录"
              beforeLabel="未记录"
              column="访客"
            />
          </>
        ) : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.demoMakeOwnClicks} {...card}>
        {demo.state === 'ok' ? (
          <>
            <div className="overflow-x-auto rounded-[9px] border border-db-line">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr>
                    <th scope="col" className={th}>在哪个页面</th>
                    <th scope="col" className={`${th} text-right`}>人数（UV）</th>
                    <th scope="col" className={`${th} text-right`}>点击次数</th>
                  </tr>
                </thead>
                <tbody>
                  <ClickRow label="示例树" value={demo.makeOwnClicks.demo} main />
                </tbody>
                <tbody>
                  <tr>
                    <th scope="rowgroup" colSpan={3} className={`${th} bg-db-muted`}>另计，不算进示例树</th>
                  </tr>
                  <ClickRow label="找不到的树页面" value={demo.makeOwnClicks.notFound} />
                  <ClickRow label="已删除的树页面" value={demo.makeOwnClicks.deleted} />
                </tbody>
              </table>
            </div>
            <p className="mt-2.5 text-[12px] text-db-mfg">同一个按钮也在找不到和已删除的树页面上，那里的点击单独列出，不混进示例树。</p>
          </>
        ) : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.demoMakeOwnRate} {...card}>
        {demo.state === 'ok' ? (
          <RateBody
            rate={demo.makeOwnRate}
            empty="这个窗口里还没有人打开示例树。"
            sentence={`${fmtInt(demo.makeOwnRate.visitors)} 位示例树访客里，${fmtInt(demo.makeOwnRate.clicked)} 位点了"做一棵自己的树"。`}
            note="不分登录状态：这个按钮对所有人可见。"
          />
        ) : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.landingToDemoRate} {...card}>
        {demo.state === 'ok' ? (
          <RateBody
            rate={demo.landingToDemoRate}
            empty="这个窗口里还没有未登录的首页访客。"
            sentence={`${fmtInt(demo.landingToDemoRate.visitors)} 位首页未登录访客里，${fmtInt(demo.landingToDemoRate.clicked)} 位点了去示例树的链接。`}
            note="分子分母都只算未登录访客。示例树访客少时先看这里：是入口没人点，还是示例树本身留不住人。"
          />
        ) : null}
      </MetricCard>
    </div>
  );
}

function RateBody({ rate, empty, sentence, note }: { rate: RateOf; empty: string; sentence: string; note: string }) {
  return (
    <>
      <p className="text-[40px] leading-none font-semibold tracking-tight">{fmtPct(rate.rate, 1)}</p>
      <p className="mt-1.5 text-[12px] text-db-mfg">{rate.visitors === 0 ? empty : sentence}</p>
      <p className="mt-2.5 border-t border-dashed border-db-line pt-2.5 text-[12px] text-db-mfg">{note}</p>
    </>
  );
}

function ClickRow({ label, value, main = false }: { label: string; value: PeopleAndClicks; main?: boolean }) {
  return (
    <tr className={main ? 'font-semibold' : 'hover:bg-db-hover'}>
      <th scope="row" className={`${td} text-left ${main ? '' : 'font-normal'}`}>{label}</th>
      <td className={`${td} text-right`}>{fmtInt(value.people)}</td>
      <td className={`${td} text-right`}>{fmtInt(value.clicks)}</td>
    </tr>
  );
}
