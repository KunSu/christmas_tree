import { METRIC_BY_KEY } from '../../../dashboard/catalog';
import type { DashboardView } from '../../../dashboard/types';
import { StatusMark } from '../Badges';
import DailyJoinsChart from '../DailyJoinsChart';
import { fmtInt, fmtLaDateTime, fmtPct, windowDays } from '../format';
import MetricCard from '../MetricCard';

const th = 'sticky top-0 z-[1] border-b border-db-line bg-db-card px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-db-mfg';
const td = 'border-b border-db-line px-2.5 py-2 align-middle';

/**
 * 等候名单: everyone on the Wish list (read-only: no export, copy or download
 * of any kind), people per country, and daily joins.
 */
export default function Wishlist({ view, windowLabel, query }: { view: DashboardView; windowLabel: string; query: string }) {
  const { wishlist } = view;
  const usRow = wishlist.byCountry.find((c) => c.flagged);
  return (
    <div className="mt-6 grid gap-3.5 lg:grid-cols-2">
      <MetricCard
        metric={METRIC_BY_KEY.wishlistByCountry}
        status={view.statuses.wishlistByCountry}
        windowLabel={windowLabel}
        query={query}
      >
        <div className="overflow-x-auto rounded-[9px] border border-db-line">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th scope="col" className={th}>国家/地区</th>
                <th scope="col" className={`${th} text-right`}>人数</th>
                <th scope="col" className={`${th} text-right`}>占比</th>
                <th scope="col" className={`${th} text-right`}>近 7 天新增</th>
              </tr>
            </thead>
            <tbody>
              {wishlist.byCountry.map((c) => (
                <tr
                  key={c.code ?? 'unknown'}
                  className={c.flagged ? 'bg-db-amber-bg shadow-[inset_3px_0_0_var(--db-amber)]' : 'hover:bg-db-hover'}
                >
                  <td className={td}>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {c.code ? (
                        <span className="rounded bg-db-muted px-1 font-mono text-[11px] font-semibold">{c.code}</span>
                      ) : null}
                      {c.name}
                      {c.flagged ? <StatusMark status="warn" className="max-sm:mt-0.5" /> : null}
                    </span>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{fmtInt(c.count)}</td>
                  <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                    <span
                      aria-hidden="true"
                      className="mr-1.5 inline-block h-1.5 rounded-sm bg-db-accent align-middle max-sm:hidden"
                      style={{ width: `${Math.max(2, c.share * 56)}px` }}
                    />
                    {fmtPct(c.share)}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{c.new7d ? `+${fmtInt(c.new7d)}` : '0'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-db-muted font-semibold">
                <th scope="row" className={`${td} text-left`}>合计</th>
                <td className={`${td} text-right tabular-nums`}>{fmtInt(wishlist.total)}</td>
                <td className={`${td} text-right tabular-nums`}>{wishlist.total ? '100%' : '—'}</td>
                <td className={`${td} text-right tabular-nums`}>
                  +{fmtInt(wishlist.byCountry.reduce((s, c) => s + c.new7d, 0))}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2.5 border-t border-dashed border-db-line pt-2.5 text-[12px] text-db-mfg">
          {usRow
            ? `美国已经开放，名单上仍有 ${fmtInt(usRow.count)} 位美国的人：他们可能以为自己用不了。`
            : '名单上没有美国的人。'}
          {' '}没有国家的旧记录算作 Unknown，合计仍然对得上。
        </p>
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.wishlistDailyJoins} windowLabel={windowLabel} query={query}>
        <p className="text-[40px] leading-none font-semibold tracking-tight">
          {fmtInt(wishlist.joinsInWindow)}
          <small className="ml-1 text-[15px] font-medium tracking-normal text-db-mfg">人 · {windowLabel}加入</small>
        </p>
        <DailyJoinsChart
          daily={wishlist.daily}
          launchDay={view.launchDay}
          windowFrom={windowDays(view.window, view.today, view.launchDay)[0]}
          windowLabel={windowLabel}
        />
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.wishlistPeople} windowLabel={windowLabel} query={query} className="lg:col-span-2">
        <p className="mb-2.5 rounded-lg bg-db-muted px-3 py-2 text-[12px] text-db-fg2">
          共 <b className="tabular-nums">{fmtInt(wishlist.total)}</b> 人，最新的在前。每行是一个邮箱（同一邮箱重复提交只算一次），不是一次提交。只在这里看，不提供导出。
        </p>
        {wishlist.rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-db-line2 px-3 py-4 text-[13px] text-db-mfg">名单还是空的。</p>
        ) : (
          <div className="max-h-[560px] overflow-auto rounded-[9px] border border-db-line">
            <table className="w-full border-collapse text-[12.5px] max-sm:block">
              <thead className="max-sm:sr-only">
                <tr>
                  <th scope="col" className={th}>名</th>
                  <th scope="col" className={th}>姓</th>
                  <th scope="col" className={th}>邮箱</th>
                  <th scope="col" className={th}>国家/地区</th>
                  <th scope="col" className={th}>加入时间（洛杉矶）</th>
                </tr>
              </thead>
              <tbody className="max-sm:block">
                {wishlist.rows.map((r, i) => (
                  <tr
                    key={`${r.email}-${i}`}
                    className="hover:bg-db-hover max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-2.5 max-sm:border-b max-sm:border-db-line max-sm:px-2.5 max-sm:py-2"
                  >
                    <td className={`${td} max-sm:col-start-1 max-sm:row-start-1 max-sm:border-0 max-sm:p-0 max-sm:font-medium`}>
                      {r.firstName}
                      <span className="sm:hidden"> {r.lastName}</span>
                    </td>
                    <td className={`${td} max-sm:hidden`}>{r.lastName}</td>
                    <td className={`${td} break-all text-db-fg2 max-sm:col-start-1 max-sm:row-start-2 max-sm:border-0 max-sm:p-0 max-sm:text-[12px] max-sm:text-db-mfg`}>
                      {r.email}
                    </td>
                    <td className={`${td} whitespace-nowrap max-sm:col-start-2 max-sm:row-start-2 max-sm:border-0 max-sm:p-0 max-sm:text-right`}>
                      {r.countryName}
                    </td>
                    <td className={`${td} whitespace-nowrap tabular-nums text-db-mfg max-sm:col-start-2 max-sm:row-start-1 max-sm:border-0 max-sm:p-0 max-sm:text-right max-sm:text-[11.5px]`}>
                      {fmtLaDateTime(r.joinedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MetricCard>
    </div>
  );
}
