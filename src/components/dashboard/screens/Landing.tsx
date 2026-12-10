import { METRIC_BY_KEY } from '../../../dashboard/catalog';
import type { DashboardView, PeopleAndClicks } from '../../../dashboard/types';
import DailyChart from '../DailyChart';
import { eventWindowLabel, fmtInt, fmtPct, windowDays } from '../format';
import MetricCard from '../MetricCard';

const th = 'border-b border-db-line px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-db-mfg';
const td = 'border-b border-db-line px-2.5 py-2 tabular-nums';

/**
 * 首页, from `dashboard_landing()`: signed-out landing visitors (signed-in
 * visitors and page views beside them) with their daily trend, sign-in clicks
 * top and bottom, and the sign-in click-through rate. If the function cannot
 * be read, every card says so instead of showing 0.
 */
export default function Landing({ view, windowLabel, query }: { view: DashboardView; windowLabel: string; query: string }) {
  const { landing } = view;
  const unreadable = landing.state === 'unreadable' ? landing.reason : undefined;
  const label = landing.state === 'ok' ? eventWindowLabel(view.window, landing.recordingStart) : windowLabel;
  const card = { windowLabel: label, query, unreadable };

  return (
    <div className="mt-6 grid gap-3.5 lg:grid-cols-2">
      <MetricCard metric={METRIC_BY_KEY.landingVisitors} {...card} className="lg:col-span-2">
        {landing.state === 'ok' ? (
          <>
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <p className="text-[40px] leading-none font-semibold tracking-tight">
                {fmtInt(landing.visitors.signedOut)}
                <small className="ml-1 text-[15px] font-medium tracking-normal text-db-mfg">位未登录访客</small>
              </p>
              <dl className="flex gap-6 text-[12.5px]">
                <div>
                  <dt className="text-db-mfg">已登录访客</dt>
                  <dd className="text-[20px] font-semibold tabular-nums">{fmtInt(landing.visitors.signedIn)}</dd>
                </div>
                <div>
                  <dt className="text-db-mfg">总浏览量（PV）</dt>
                  <dd className="text-[20px] font-semibold tabular-nums">{fmtInt(landing.visitors.pageViews)}</dd>
                </div>
              </dl>
            </div>
            <p className="mt-1.5 mb-3 text-[12px] text-db-mfg">
              主数只算未登录的人：已登录的人看不到登录按钮，不进点击率。PV 仅作参考。
            </p>
            <DailyChart
              daily={landing.visitorsDaily}
              startDay={landing.recordingStart}
              windowFrom={view.window === 'launch' ? landing.recordingStart : windowDays(view.window, view.today, view.launchDay)[0]}
              windowLabel={windowLabel}
              title="每日未登录访客"
              startLabel="开始记录"
              beforeLabel="未记录"
              column="访客"
            />
          </>
        ) : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.landingSignInClicks} {...card}>
        {landing.state === 'ok' ? (
          <div className="overflow-x-auto rounded-[9px] border border-db-line">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr>
                  <th scope="col" className={th}>按钮</th>
                  <th scope="col" className={`${th} text-right`}>人数（UV）</th>
                  <th scope="col" className={`${th} text-right`}>点击次数</th>
                </tr>
              </thead>
              <tbody>
                <ClickRow label="首屏的按钮" value={landing.signInClicks.hero} />
                <ClickRow label="页面底部的按钮" value={landing.signInClicks.footer} />
              </tbody>
              <tfoot>
                <ClickRow label="合计" value={landing.signInClicks.all} total />
              </tfoot>
            </table>
          </div>
        ) : null}
        {landing.state === 'ok' ? (
          <p className="mt-2.5 text-[12px] text-db-mfg">同一个人两个按钮都点过，合计里只算一次。</p>
        ) : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.landingSignInRate} {...card}>
        {landing.state === 'ok' ? (
          <>
            <p className="text-[40px] leading-none font-semibold tracking-tight">{fmtPct(landing.signInRate.rate, 1)}</p>
            <p className="mt-1.5 text-[12px] text-db-mfg">
              {landing.signInRate.visitors === 0
                ? '这个窗口里还没有未登录的访客。'
                : `${fmtInt(landing.signInRate.visitors)} 位未登录访客里，${fmtInt(landing.signInRate.clicked)} 位点了登录。`}
            </p>
            <p className="mt-2.5 border-t border-dashed border-db-line pt-2.5 text-[12px] text-db-mfg">
              点了不等于登录成功：和健康里的“登录成功率”一起看。
            </p>
          </>
        ) : null}
      </MetricCard>
    </div>
  );
}

function ClickRow({ label, value, total = false }: { label: string; value: PeopleAndClicks; total?: boolean }) {
  return (
    <tr className={total ? 'bg-db-muted font-semibold' : 'hover:bg-db-hover'}>
      <th scope="row" className={`${td} text-left ${total ? '' : 'font-normal'}`}>{label}</th>
      <td className={`${td} text-right`}>{fmtInt(value.people)}</td>
      <td className={`${td} text-right`}>{fmtInt(value.clicks)}</td>
    </tr>
  );
}
