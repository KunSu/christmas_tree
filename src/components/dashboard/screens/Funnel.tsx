import Link from 'next/link';
import { EVENTS, metricsOf, type MetricKey } from '../../../dashboard/catalog';
import type { DashboardView } from '../../../dashboard/types';
import { DataStateBadge, ScopeBadge } from '../Badges';
import { fmtHours, fmtInt, fmtPct } from '../format';
import { definitionAnchor, groupHref } from '../href';
import Icon from '../Icon';
import MetricHelp from '../MetricHelp';
import { Tier } from '../Screen';

const EVENT_LABEL = new Map(EVENTS.map((e) => [e.key, e.label]));

const th = 'sticky top-0 border-b border-db-line bg-db-card px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-db-mfg';
const td = 'border-b border-db-line px-2.5 py-2';

/**
 * 新树主转化: the six steps of a new Owner. Steps 3–5 are estimated from the
 * tables (a lower bound); steps 1, 2 and 6 wait for events.
 */
export default function Funnel({ view, windowLabel, query }: { view: DashboardView; windowLabel: string; query: string }) {
  const { totals, cohorts } = view.funnel;
  const counts: Partial<Record<MetricKey, number>> = {
    funnelSignedUp: totals.signedUp,
    funnelFirstTree: totals.madeFirstTree,
    funnelFirstPhoto: totals.addedFirstPhoto,
  };
  const steps = metricsOf('funnel');

  return (
    <>
      <section aria-labelledby="funnel-steps-title" className="mt-6 rounded-xl border border-db-line bg-db-card px-4 py-3.5 shadow-db">
        <header className="mb-2 flex flex-wrap items-center gap-2">
          <h2 id="funnel-steps-title" className="text-[14.5px] font-medium text-db-fg2">
            六步，从到达首页到礼物送到
          </h2>
          <ScopeBadge label={`按注册日 · ${windowLabel}`} />
        </header>
        <p className="mb-3 text-[12px] text-db-mfg">
          第 3–5 步是从表里估的下限：照片和树删了就从表里消失，删过的那部分数不到，所以真实转化只会更高。占比都相对注册成功的人数。
        </p>
        <ol>
          {steps.map((m, i) => {
            const count = counts[m.key];
            const share = count !== undefined && totals.signedUp > 0 ? count / totals.signedUp : null;
            return (
              <li
                key={m.key}
                id={m.anchor}
                className="grid grid-cols-[28px_minmax(120px,190px)_minmax(0,1fr)_64px_56px] items-center gap-3 border-t border-db-line py-2.5 first:border-t-0 max-md:grid-cols-[28px_minmax(0,1fr)_56px_48px] max-md:gap-x-2"
              >
                <span className="grid size-7 place-items-center rounded-md border border-db-line2 bg-db-muted font-mono text-[11px] font-semibold">
                  {i + 1}
                </span>
                <span className="min-w-0 text-[13px] font-medium">
                  <MetricHelp
                    id={`${m.anchor}-help`}
                    name={m.name}
                    definition={m.definition}
                    href={groupHref('definitions', query, definitionAnchor('funnel', m.anchor))}
                  />
                </span>
                {count === undefined ? (
                  <>
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11.5px] text-db-mfg max-md:col-span-full max-md:row-start-2">
                      <DataStateBadge state="pending" />
                      等
                      {m.waitsFor.map((k) => (
                        <Link key={k} href={groupHref('events', query, `event-${k}`)} className="text-db-fg2 hover:underline">
                          {EVENT_LABEL.get(k) ?? k}
                        </Link>
                      ))}
                    </span>
                    <span className="text-right text-[13px] text-db-mfg2">—</span>
                    <span className="text-right text-[12px] text-db-mfg2">—</span>
                  </>
                ) : (
                  <>
                    <span className="flex min-w-0 items-center gap-2 max-md:col-span-full max-md:row-start-2">
                      <DataStateBadge state="ready" />
                      <span className="relative h-3.5 min-w-0 flex-1 overflow-hidden rounded bg-db-muted">
                        <span
                          className="absolute inset-y-0 left-0 rounded bg-db-accent"
                          style={{ width: `${(share ?? 0) * 100}%` }}
                        />
                      </span>
                    </span>
                    <span className="text-right text-base font-semibold tabular-nums">{fmtInt(count)}</span>
                    <span className="text-right text-[12.5px] tabular-nums text-db-fg2">{fmtPct(share)}</span>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="mt-3.5 grid grid-cols-2 gap-3.5 max-sm:grid-cols-1">
        <MedianTile label="注册到建第一棵树" hours={view.funnel.medianHoursToFirstTree} />
        <MedianTile label="建树到加第一张照片" hours={view.funnel.medianHoursToFirstPhoto} />
      </div>

      <Tier title="按注册日">
        {cohorts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-db-line2 px-4 py-4 text-[13px] text-db-mfg">
            {windowLabel}没有新注册的人。
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-db-line bg-db-card shadow-db">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr>
                  <th scope="col" className={th}>注册日</th>
                  <th scope="col" className={`${th} text-right`}>注册</th>
                  <th scope="col" className={`${th} text-right`}>7 天内建树</th>
                  <th scope="col" className={`${th} text-right`}>7 天内加照片</th>
                  <th scope="col" className={th}>状态</th>
                </tr>
              </thead>
              <tbody>
                {[...cohorts].reverse().map((c) => (
                  <tr key={c.day} className="hover:bg-db-hover">
                    <th scope="row" className={`${td} text-left font-normal tabular-nums`}>{c.day}</th>
                    <td className={`${td} text-right tabular-nums`}>{fmtInt(c.signedUp)}</td>
                    <td className={`${td} text-right tabular-nums`}>
                      {fmtInt(c.madeFirstTree)} <span className="text-db-mfg">{fmtPct(c.signedUp ? c.madeFirstTree / c.signedUp : null)}</span>
                    </td>
                    <td className={`${td} text-right tabular-nums`}>
                      {fmtInt(c.addedFirstPhoto)} <span className="text-db-mfg">{fmtPct(c.signedUp ? c.addedFirstPhoto / c.signedUp : null)}</span>
                    </td>
                    <td className={td}>
                      {c.inProgress ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-db-hover px-2 py-px text-[11px] text-db-fg2">
                          <Icon name="clock" className="size-3" />
                          进行中
                        </span>
                      ) : (
                        <span className="text-[11px] text-db-mfg">已满 7 天</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-[12px] text-db-mfg">进行中：这一天注册的人，7 天观察期还没全部结束，数字还会涨，不要当成最终结果。</p>
      </Tier>
    </>
  );
}

function MedianTile({ label, hours }: { label: string; hours: number | null }) {
  return (
    <div className="rounded-xl border border-db-line bg-db-card px-4 py-3 shadow-db">
      <p className="text-[12px] text-db-mfg">{label} · 中位数</p>
      <p className="mt-0.5 text-[26px] font-semibold tracking-tight">{fmtHours(hours)}</p>
    </div>
  );
}
