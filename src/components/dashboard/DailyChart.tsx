'use client';

import { useState } from 'react';
import type { SeriesDay } from '../../dashboard/types';
import { fmtInt, shortDay } from './format';

const RANGES = [
  { days: 14, label: '14 天' },
  { days: 30, label: '30 天' },
  { days: 90, label: '90 天' },
  { days: 365, label: '全年' },
] as const;

const PLOT_HEIGHT = 180;

/** Smallest whole 1, 2, 2.5, 5 × 10ⁿ at or above `v` (at least 1). */
function niceMax(v: number): number {
  if (v <= 1) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * p >= v && Number.isInteger(step * p)) return step * p;
  return 10 * p;
}

/**
 * One count per LA day: single-series bars in the accent colour over the 365
 * LA days ending today, zoomable. The days before the series starts (launch,
 * or the day recording started) are a hatched gap labelled as such, never
 * bars of 0; the start day is marked, the current window has a light band,
 * and each bar shows its date and count on hover or arrow keys. A data table
 * carries the same numbers without hovering. Used by every daily trend.
 */
export default function DailyChart({
  daily,
  startDay,
  windowFrom,
  windowLabel,
  title = '每日新增',
  unit = '人',
  startLabel = '上线',
  beforeLabel = '上线前',
  column = '新增',
}: {
  /** Oldest first, ending today; a null count is a day not recorded. */
  daily: readonly SeriesDay[];
  /** The first day with data: launch, or the day recording started. */
  startDay: string;
  /** First LA day of the current window. */
  windowFrom: string;
  windowLabel: string;
  /** What is counted per day, e.g. 每日新增, 每日未登录访客. */
  title?: string;
  unit?: string;
  /** The start marker's word, after its date: 上线, 开始记录. */
  startLabel?: string;
  /** The days before the start: 上线前, 未记录. */
  beforeLabel?: string;
  /** The data table's count column. */
  column?: string;
}) {
  const [range, setRange] = useState<number>(14);
  const [active, setActive] = useState<number | null>(null);

  const visible = daily.slice(-range);
  const n = visible.length;
  const max = niceMax(visible.reduce((m, d) => Math.max(m, d.count ?? 0), 0));
  const ticks = max % 2 === 0 && max > 1 ? [max, max / 2, 0] : [max, 0];
  const launchIndex = visible.findIndex((d) => d.day >= startDay);
  const preLaunch = launchIndex === -1 ? n : launchIndex;
  // Not on the first visible day: there the x axis already names it, and the label would sit on the caption.
  const launchVisible = launchIndex > 0 && visible[launchIndex].day === startDay;
  const bandStart = visible.findIndex((d) => d.day >= windowFrom);
  const pct = (i: number) => `${(i / Math.max(1, n)) * 100}%`;
  const dense = n > 120;
  const shown = active !== null && active < n ? visible[active] : null;

  const pick = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const i = Math.floor(((clientX - rect.left) / rect.width) * n);
    setActive(Math.min(n - 1, Math.max(0, i)));
  };

  return (
    <div>
      <div className="mt-1 mb-2 flex flex-wrap items-center justify-between gap-2.5 text-[12px] text-db-mfg">
        <span>
          {title} · 过去 365 天 · 浅底 = {windowLabel}，浅柱 = 今天还没过完
        </span>
        <div role="group" aria-label="图表范围" className="inline-flex gap-0.5 rounded-lg border border-db-line bg-db-hover p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.days}
              type="button"
              aria-pressed={range === r.days}
              onClick={() => {
                setRange(r.days);
                setActive(null);
              }}
              className={[
                'h-6 rounded-md px-2.5 text-[12px] whitespace-nowrap',
                range === r.days ? 'bg-db-card font-medium text-db-fg shadow-db' : 'text-db-mfg hover:text-db-fg',
              ].join(' ')}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-1.5">
        {/* y axis */}
        <div className="relative text-right text-[10.5px] tabular-nums text-db-mfg" style={{ height: PLOT_HEIGHT }} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - t / max) * 100}%` }}>
              {fmtInt(t)}
            </span>
          ))}
        </div>

        <div
          role="img"
          aria-label={`${title}${unit}数柱状图，最近 ${n} 天，用左右方向键逐日查看`}
          tabIndex={0}
          className="relative cursor-crosshair touch-none rounded-sm"
          style={{ height: PLOT_HEIGHT }}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setActive(null);
          }}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              const step = e.key === 'ArrowLeft' ? -1 : 1;
              setActive((a) => Math.min(n - 1, Math.max(0, (a ?? n - 1) + (a === null ? 0 : step))));
            } else if (e.key === 'Home') {
              e.preventDefault();
              setActive(0);
            } else if (e.key === 'End') {
              e.preventDefault();
              setActive(n - 1);
            } else if (e.key === 'Escape') {
              setActive(null);
            }
          }}
        >
          {/* gridlines */}
          {ticks.map((t) => (
            <span
              key={t}
              aria-hidden="true"
              className="absolute inset-x-0 h-px bg-db-line"
              style={{ top: `${(1 - t / max) * 100}%` }}
            />
          ))}

          {/* current window */}
          {bandStart >= 0 ? (
            <span
              aria-hidden="true"
              className="absolute inset-y-0 bg-db-accent-bg"
              style={{ left: pct(bandStart), right: 0 }}
            />
          ) : null}

          {/* before the start: not a 0, a gap */}
          {preLaunch > 0 ? (
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 grid place-items-center overflow-hidden text-[11px] text-db-mfg"
              style={{
                width: pct(preLaunch),
                backgroundImage:
                  'repeating-linear-gradient(135deg, var(--db-line2) 0 1px, transparent 1px 7px)',
              }}
            >
              {preLaunch / n > 0.3 ? (
                <span className="rounded bg-db-card px-1.5 py-0.5">{beforeLabel}</span>
              ) : null}
            </span>
          ) : null}

          {/* launch marker */}
          {launchVisible ? (
            <span
              aria-hidden="true"
              className="absolute -top-5 bottom-0 border-l border-dashed border-db-fg2/70"
              style={{ left: pct(launchIndex) }}
            >
              <span
                className={`absolute -top-0.5 text-[10.5px] font-semibold whitespace-nowrap text-db-fg2 ${launchIndex / n > 0.7 ? 'right-1' : 'left-1'}`}
              >
                {shortDay(startDay)} {startLabel}
              </span>
            </span>
          ) : null}

          {/* bars */}
          <div aria-hidden="true" className="absolute inset-0 flex items-end">
            {visible.map((d, i) => (
              <span key={d.day} className="flex h-full min-w-0 flex-1 items-end justify-center">
                {d.count !== null && d.count > 0 ? (
                  <span
                    className={[
                      'block bg-db-accent transition-opacity',
                      dense ? 'w-full' : n > 40 ? 'w-[calc(100%-2px)] rounded-t-[2px]' : 'w-[calc(100%-2px)] max-w-6 rounded-t',
                      i === n - 1 ? 'opacity-60' : '',
                      active !== null && active !== i ? 'opacity-80' : '',
                    ].join(' ')}
                    style={{ height: `${(d.count / max) * 100}%` }}
                  />
                ) : null}
              </span>
            ))}
          </div>

          {/* hover */}
          {shown ? (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 bg-db-fg/10"
                style={{ left: pct(active!), width: pct(1) }}
              />
              <span
                className="pointer-events-none absolute top-1 z-10 rounded-lg border border-db-line2 bg-db-pop px-2.5 py-1.5 text-[12px] whitespace-nowrap shadow-lg"
                style={
                  active! / n > 0.6
                    ? { right: `calc(${100 - ((active! + 1) / n) * 100}% + 6px)` }
                    : { left: `calc(${pct(active! + 1)} + 6px)` }
                }
              >
                <b className="block text-[14px] font-semibold tabular-nums text-db-fg">
                  {shown.count === null ? beforeLabel : `${fmtInt(shown.count)} ${unit}`}
                </b>
                <span className="text-db-mfg">
                  {shown.day}
                  {shown.count !== null && shown.day < startDay ? ` · ${beforeLabel}` : ''}
                </span>
              </span>
            </>
          ) : null}
        </div>

        {/* x axis */}
        <div />
        <div className="mt-1 flex justify-between text-[10.5px] tabular-nums text-db-mfg" aria-hidden="true">
          <span>{n ? shortDay(visible[0].day) : ''}</span>
          <span>今天 {n ? shortDay(visible[n - 1].day) : ''}</span>
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {shown ? `${shown.day}：${shown.count === null ? beforeLabel : `${shown.count} ${unit}`}` : ''}
      </p>

      <details className="mt-3 text-[12.5px]">
        <summary className="cursor-pointer text-db-mfg hover:text-db-fg">查看数据表（{n} 天）</summary>
        <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-db-line">
          <table className="w-full border-collapse">
            <caption className="sr-only">{title}，最近的在前</caption>
            <thead>
              <tr className="text-left text-[11.5px] text-db-mfg">
                <th scope="col" className="sticky top-0 border-b border-db-line bg-db-card px-2.5 py-2 font-medium">日期</th>
                <th scope="col" className="sticky top-0 border-b border-db-line bg-db-card px-2.5 py-2 text-right font-medium">{column}</th>
              </tr>
            </thead>
            <tbody>
              {[...visible].reverse().map((d) => (
                <tr key={d.day}>
                  <td className="border-b border-db-line px-2.5 py-1.5 tabular-nums">
                    {d.day}
                    {d.day === startDay ? <span className="ml-1.5 text-db-mfg">{startLabel}日</span> : null}
                    {d.day < startDay ? <span className="ml-1.5 text-db-mfg">{beforeLabel}</span> : null}
                  </td>
                  <td className="border-b border-db-line px-2.5 py-1.5 text-right tabular-nums">
                    {d.count === null ? <span className="text-db-mfg">{beforeLabel}</span> : fmtInt(d.count)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
