import Link from 'next/link';
import { GENERAL_RULES, GROUPS, METRICS, metricsOf } from '../../../dashboard/catalog';
import type { DashboardView } from '../../../dashboard/types';
import { DataStateBadge, EventArrivalBadge, FocusBadge } from '../Badges';
import { fmtAmount, fmtInt, fmtLaDateTime } from '../format';
import { definitionAnchor, groupHref } from '../href';
import { Tier } from '../Screen';

const TURNED_AWAY_REASON_LABEL: Record<'server_busy' | 'too_frequent', string> = {
  server_busy: '站点繁忙',
  too_frequent: '这个浏览器太频繁',
};

/** 记录接入: every Event in plain words, where it is recorded, whether it is arriving, when the last one came, and who waits for it. */
export function Events({ view, query }: { view: DashboardView; query: string }) {
  const { perName, turnedAway, eventsBytes, unreadableReason } = view.events;
  const done = perName.filter((e) => e.arriving).length;
  const turnedAwayTotal = turnedAway.reduce((n, r) => n + r.count, 0);
  return (
    <>
      <p className="mt-6 rounded-xl border border-dashed border-db-line2 px-4 py-3 text-[12.5px] text-db-mfg">
        {done} / {perName.length} 个事件已接入：近 7 天内有过一次真实（非测试、非 Bot）的记录。
      </p>
      <div className="mt-3.5 overflow-x-auto rounded-xl border border-db-line bg-db-card shadow-db">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-db-mfg">
              <th scope="col" className="border-b border-db-line px-3 py-2 font-medium">事件</th>
              <th scope="col" className="border-b border-db-line px-3 py-2 font-medium whitespace-nowrap">在哪记录</th>
              <th scope="col" className="border-b border-db-line px-3 py-2 font-medium">状态</th>
              <th scope="col" className="border-b border-db-line px-3 py-2 font-medium whitespace-nowrap">最近一次（近 7 天）</th>
              <th scope="col" className="border-b border-db-line px-3 py-2 font-medium">等它的指标</th>
            </tr>
          </thead>
          <tbody>
            {perName.map((e) => {
              const waiting = METRICS.filter((m) => m.waitsFor.includes(e.key));
              return (
                <tr key={e.key} id={`event-${e.key}`} className="align-top hover:bg-db-hover">
                  <td className="border-b border-db-line px-3 py-2.5">
                    <span className="block text-db-fg">{e.label}</span>
                    <code className="font-mono text-[11px] text-db-mfg2">{e.key}</code>
                  </td>
                  <td className="border-b border-db-line px-3 py-2.5 whitespace-nowrap text-db-fg2">{e.side}</td>
                  <td className="border-b border-db-line px-3 py-2.5">
                    <EventArrivalBadge arriving={e.arriving} />
                  </td>
                  <td className="border-b border-db-line px-3 py-2.5 whitespace-nowrap text-db-fg2">
                    {e.lastAt ? fmtLaDateTime(e.lastAt) : '—'}
                  </td>
                  <td className="border-b border-db-line px-3 py-2.5">
                    <span className="flex flex-wrap gap-x-2 gap-y-1">
                      {waiting.map((m) => {
                        const slug = GROUPS.find((g) => g.key === m.group)?.slug ?? '';
                        return (
                          <Link key={m.key} href={groupHref(slug, query, m.anchor)} className="text-db-fg2 hover:text-db-fg hover:underline">
                            {m.name}
                          </Link>
                        );
                      })}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Tier title="被挡在门外（近 30 天）">
        {turnedAway.length === 0 ? (
          <p className="text-[12.5px] text-db-mfg">近 30 天没有记录被两项限制挡住。</p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-db-line bg-db-card shadow-db">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-db-mfg">
                    <th scope="col" className="border-b border-db-line px-3 py-2 font-medium">日期（LA）</th>
                    <th scope="col" className="border-b border-db-line px-3 py-2 font-medium">原因</th>
                    <th scope="col" className="border-b border-db-line px-3 py-2 font-medium text-right">被挡住的记录数</th>
                  </tr>
                </thead>
                <tbody>
                  {turnedAway.map((r) => (
                    <tr key={`${r.day}-${r.reason}`} className="hover:bg-db-hover">
                      <td className="border-b border-db-line px-3 py-2.5 whitespace-nowrap text-db-fg2">{r.day}</td>
                      <td className="border-b border-db-line px-3 py-2.5">{TURNED_AWAY_REASON_LABEL[r.reason]}</td>
                      <td className="border-b border-db-line px-3 py-2.5 text-right tabular-nums">{fmtInt(r.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[12px] text-db-mfg">近 30 天合计被挡住 {fmtInt(turnedAwayTotal)} 条。</p>
          </>
        )}
      </Tier>

      <Tier title="容量">
        <div className="rounded-xl border border-db-line bg-db-card px-4 py-3 text-[12.5px] shadow-db">
          <span className="text-db-fg2">事件表（events）大小：</span>
          {eventsBytes === null ? (
            <span className="text-db-mfg">读不到（{unreadableReason ?? '读取失败'}）</span>
          ) : (
            <b className="tabular-nums">{fmtAmount(eventsBytes, 'bytes')}</b>
          )}
        </div>
      </Tier>
    </>
  );
}

/** 指标定义: the general rules, then every metric's definition, caveats and source, by group. */
export function Definitions({ query }: { query: string }) {
  return (
    <>
      <Tier title="通用口径">
        <dl className="overflow-hidden rounded-xl border border-db-line bg-db-card shadow-db">
          {GENERAL_RULES.map((rule) => (
            <div
              key={rule.term}
              className="grid grid-cols-[140px_minmax(0,1fr)] gap-3 border-t border-db-line px-4 py-2.5 first:border-t-0 max-sm:grid-cols-1 max-sm:gap-1"
            >
              <dt className="text-[13px] font-medium">{rule.term}</dt>
              <dd className="text-[12.5px] text-db-fg2">{rule.text}</dd>
            </div>
          ))}
        </dl>
      </Tier>

      {GROUPS.filter((g) => metricsOf(g.key).length > 0).map((group) => (
        <Tier key={group.key} title={`${group.label} · ${group.question}`}>
          <div className="grid gap-3 md:grid-cols-2">
            {metricsOf(group.key).map((m) => (
              <article
                key={m.key}
                id={definitionAnchor(group.slug, m.anchor)}
                className="rounded-xl border border-db-line bg-db-card px-4 py-3.5 shadow-db target:border-db-accent"
              >
                <header className="mb-2 flex flex-wrap items-center gap-2">
                  <h2 className="text-[14px] font-medium">
                    <Link href={groupHref(group.slug, query, m.anchor)} className="hover:underline">
                      {m.name}
                    </Link>
                  </h2>
                  {m.focus ? <FocusBadge /> : null}
                  <span className="ml-auto">
                    <DataStateBadge state={m.dataState} />
                  </span>
                </header>
                <p className="text-[13px] text-db-fg">{m.definition}</p>
                {m.caveats.length > 0 ? (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-[12.5px] text-db-fg2">
                    {m.caveats.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                ) : null}
                <p className="mt-2 text-[12px] text-db-mfg">
                  <span className="text-db-fg2">数据来源：</span>
                  {m.source}
                  {m.snapshot ? '（当前状态，不随时间窗口变）' : ''}
                </p>
              </article>
            ))}
          </div>
        </Tier>
      ))}
    </>
  );
}
