import { METRIC_BY_KEY } from '../../../dashboard/catalog';
import type { DashboardView, FunnelStepView, FunnelView } from '../../../dashboard/types';
import { DataStateBadge, ScopeBadge } from '../Badges';
import { eventWindowLabel, fmtHours, fmtInt, fmtPct } from '../format';
import { definitionAnchor, groupHref } from '../href';
import Icon from '../Icon';
import { UnreadableBody } from '../MetricCard';
import MetricHelp from '../MetricHelp';
import { Tier } from '../Screen';

const th = 'sticky top-0 border-b border-db-line bg-db-card px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-db-mfg';
const td = 'border-b border-db-line px-2.5 py-2';

/** The six steps' short names, for the table headers. */
const SHORT = ['到达', '点登录', '注册', '建第一棵树', '加第一张照片', '被送达'] as const;

/**
 * 新树主转化 from `dashboard_funnel()`: the same people from arriving on the
 * landing page to their first Tree Delivered, grouped by the day they
 * arrived, each step within 7 days. The six steps (people, conversion from
 * the step before, median time since it), the straight path and the one
 * through the Demo tree apart, the share of first Trees whose link was
 * copied, and the groups by day. If the function cannot be read, every step
 * says so instead of showing 0.
 */
export default function Funnel({ view, windowLabel, query }: { view: DashboardView; windowLabel: string; query: string }) {
  const { funnel } = view;
  const label = funnel.state === 'ok' ? eventWindowLabel(view.window, funnel.recordingStart) : windowLabel;
  const steps: (FunnelStepView | null)[] = funnel.state === 'ok' ? funnel.paths.all : STEP_METRICS.map(() => null);
  const arrived = funnel.state === 'ok' ? funnel.paths.all[0].people : 0;

  return (
    <>
      <section aria-labelledby="funnel-steps-title" className="mt-6 rounded-xl border border-db-line bg-db-card px-4 py-3.5 shadow-db">
        <header className="mb-2 flex flex-wrap items-center gap-2">
          <h2 id="funnel-steps-title" className="text-[14.5px] font-medium text-db-fg2">
            六步，从到达首页到礼物送到
          </h2>
          <ScopeBadge label={`按到达日 · ${label}`} />
        </header>
        <p className="mb-3 text-[12px] text-db-mfg">
          同一批人：这个窗口里第一次以未登录身份打开首页的访客，之后每一步都要在到达后 7 天内、并且在上一步之后。转化是相对上一步的人数，耗时是从上一步到这一步的中位数。
        </p>
        {funnel.state === 'unreadable' ? <UnreadableBody reason={funnel.reason} /> : null}
        <ol>
          {steps.map((step, i) => (
            <StepRow key={STEP_METRICS[i]} index={i} step={step} arrived={arrived} query={query} />
          ))}
        </ol>
      </section>

      {funnel.state === 'ok' ? <FunnelDetails funnel={funnel} windowLabel={label} /> : null}
    </>
  );
}

const STEP_METRICS = ['funnelArrived', 'funnelClickedSignIn', 'funnelSignedUp', 'funnelFirstTree', 'funnelFirstPhoto', 'funnelDelivered'] as const;

function StepRow({ index, step, arrived, query }: { index: number; step: FunnelStepView | null; arrived: number; query: string }) {
  const m = METRIC_BY_KEY[step?.metric ?? STEP_METRICS[index]];
  const share = step && arrived > 0 ? step.people / arrived : 0;
  return (
    <li
      id={m.anchor}
      className="grid grid-cols-[28px_minmax(120px,190px)_minmax(0,1fr)_64px_72px_76px] items-center gap-3 border-t border-db-line py-2.5 first:border-t-0 max-md:grid-cols-[28px_minmax(0,1fr)_56px_56px_64px] max-md:gap-x-2"
    >
      <span className="grid size-7 place-items-center rounded-md border border-db-line2 bg-db-muted font-mono text-[11px] font-semibold">
        {index + 1}
      </span>
      <span className="min-w-0 text-[13px] font-medium">
        <MetricHelp
          id={`${m.anchor}-help`}
          name={m.name}
          definition={m.definition}
          href={groupHref('definitions', query, definitionAnchor('funnel', m.anchor))}
        />
      </span>
      <span className="flex min-w-0 items-center gap-2 max-md:col-span-full max-md:row-start-2">
        <DataStateBadge state="ready" />
        <span className="relative h-3.5 min-w-0 flex-1 overflow-hidden rounded bg-db-muted" aria-hidden="true">
          <span className="absolute inset-y-0 left-0 rounded bg-db-accent" style={{ width: `${share * 100}%` }} />
        </span>
      </span>
      {step === null ? (
        <>
          <span className="text-right text-[13px] text-db-mfg2">—</span>
          <span className="text-right text-[12px] text-db-mfg2">—</span>
          <span className="text-right text-[12px] text-db-mfg2">—</span>
        </>
      ) : (
        <>
          <span className="text-right text-base font-semibold tabular-nums">
            {fmtInt(step.people)}
          </span>
          <span className="text-right text-[12.5px] tabular-nums text-db-fg2">
            {index === 0 ? '' : fmtPct(step.conversion)}
          </span>
          <span className="text-right text-[12px] tabular-nums text-db-mfg">
            {index === 0 ? '' : fmtHours(step.medianHours)}
          </span>
        </>
      )}
    </li>
  );
}

/** Everyone, then the two paths: people at each step, and the share of arrivals who were Delivered. */
function FunnelDetails({ funnel, windowLabel }: { funnel: FunnelView; windowLabel: string }) {
  const rows = [
    { key: 'straight', label: '直接到首页', steps: funnel.paths.straight },
    { key: 'via-demo', label: '经示例树', steps: funnel.paths.viaDemo },
  ];
  const { copiedLink, cohorts } = funnel;
  return (
    <>
      <div className="mt-3.5 grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3.5 max-lg:grid-cols-1">
        <section aria-label="两条入口" className="overflow-x-auto rounded-xl border border-db-line bg-db-card shadow-db">
          <table className="w-full border-collapse text-[12.5px]">
            <caption className="px-4 pt-3 pb-1 text-left text-[13.5px] font-medium text-db-fg2">两条入口 · {windowLabel}</caption>
            <thead>
              <tr>
                <th scope="col" className={th}>入口</th>
                {SHORT.map((s) => (
                  <th key={s} scope="col" className={`${th} text-right`}>{s}</th>
                ))}
                <th scope="col" className={`${th} text-right`}>到达→送达</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="hover:bg-db-hover">
                  <th scope="row" className={`${td} text-left font-normal whitespace-nowrap`}>{r.label}</th>
                  {r.steps.map((s) => (
                    <td key={s.metric} className={`${td} text-right tabular-nums`}>{fmtInt(s.people)}</td>
                  ))}
                  <td className={`${td} text-right tabular-nums`}>
                    {fmtPct(r.steps[0].people > 0 ? r.steps[5].people / r.steps[0].people : null, 1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-4 py-2.5 text-[12px] text-db-mfg">{'经示例树：登录前最后一次（没登录的看到达那次）首页浏览，是当天在示例树上点"Make your own tree"之后的第一次。'}</p>
        </section>

        <section aria-labelledby="copied-link-title" className="rounded-xl border border-db-line bg-db-card px-4 py-3 shadow-db">
          <h2 id="copied-link-title" className="text-[13.5px] font-medium text-db-fg2">复制过链接的第一棵树</h2>
          <p className="mt-1 text-[32px] leading-tight font-semibold tracking-tight tabular-nums">{fmtPct(copiedLink.rate)}</p>
          <p className="text-[12px] text-db-mfg">
            {copiedLink.firstTrees === 0
              ? `${windowLabel}到达的人还没有建第一棵树。`
              : `${fmtInt(copiedLink.firstTrees)} 棵第一棵树里，${fmtInt(copiedLink.copied)} 棵在 7 天内复制过分享链接。不算一步：地址栏和"Your trees"里也能直接复制。`}
          </p>
        </section>
      </div>

      <Tier title="按到达日">
        {cohorts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-db-line2 px-4 py-4 text-[13px] text-db-mfg">{windowLabel}没有新到达首页的访客。</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-db-line bg-db-card shadow-db">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr>
                  <th scope="col" className={th}>到达日</th>
                  {SHORT.map((s) => (
                    <th key={s} scope="col" className={`${th} text-right`}>{s}</th>
                  ))}
                  <th scope="col" className={th}>状态</th>
                </tr>
              </thead>
              <tbody>
                {[...cohorts].reverse().map((c) => (
                  <tr key={c.day} className="hover:bg-db-hover">
                    <th scope="row" className={`${td} text-left font-normal tabular-nums`}>{c.day}</th>
                    {[c.arrived, c.clickedSignIn, c.signedUp, c.firstTree, c.firstPhoto, c.delivered].map((n, i) => (
                      <td key={SHORT[i]} className={`${td} text-right tabular-nums`}>{fmtInt(n)}</td>
                    ))}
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
        <p className="mt-2 text-[12px] text-db-mfg">进行中：这一天到达的人，7 天观察期还没全部结束，数字还会涨，不要当成最终结果。</p>
      </Tier>
    </>
  );
}
