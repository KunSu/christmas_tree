/**
 * Formatting only: the view model already holds every number. Client-safe.
 */

import type { CapacityItem, WindowKey } from '../../dashboard/types';

export const WINDOW_KEYS: readonly WindowKey[] = ['today', '7d', 'launch'];

export const WINDOW_LABEL: Record<WindowKey, string> = {
  today: '今天',
  '7d': '近 7 天',
  launch: '上线以来',
};

const INT = new Intl.NumberFormat('en-US');

export function fmtInt(n: number): string {
  return INT.format(n);
}

/** 640 → "640 ms", 2350 → "2.4 s"; null → "—". */
export function fmtMs(ms: number | null): string {
  if (ms === null) return '—';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** 0.823 → "82%"; null → "—". */
export function fmtPct(ratio: number | null, digits = 0): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits)}%`;
}

/**
 * A capacity reading as a whole percent, rounded down like its status: 79.7%
 * shows 79% (not yellow yet), 99.6% shows 99% (not at the limit). From the
 * integers, so a float ratio cannot land a hair under.
 */
export function fmtCapacityPct(item: Pick<CapacityItem, 'used' | 'limit'>): string {
  if (item.used === null) return '—';
  return `${Math.floor((item.used * 100) / item.limit)}%`;
}

const MB = 1024 ** 2;
const GB = 1024 ** 3;

export function fmtBytes(n: number): string {
  if (n >= GB) return `${trim((n / GB).toFixed(2))} GB`;
  if (n >= MB) return `${trim((n / MB).toFixed(1))} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function trim(s: string): string {
  return s.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

export function fmtAmount(n: number, unit: CapacityItem['unit']): string {
  return unit === 'bytes' ? fmtBytes(n) : fmtInt(n);
}

export function fmtHours(h: number | null): string {
  if (h === null || !Number.isFinite(h)) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} 分钟`;
  if (h < 48) return `${trim(h.toFixed(1))} 小时`;
  return `${trim((h / 24).toFixed(1))} 天`;
}

const LA_DATE_TIME = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** ISO timestamp → "2026-12-07 14:05" in Los Angeles time. */
export function fmtLaDateTime(iso: string): string {
  const parts = Object.fromEntries(LA_DATE_TIME.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** "2026-12-06" → "12-06". */
export function shortDay(day: string): string {
  return day.slice(5);
}

/** Calendar arithmetic on YYYY-MM-DD (no time zone involved). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** First and last LA day the window covers. */
export function windowDays(window: WindowKey, today: string, launchDay: string): [string, string] {
  if (window === 'today') return [today, today];
  if (window === '7d') return [addDays(today, -6), today];
  return [launchDay, today];
}

/**
 * The window's name on an Event-based number: 上线以来 starts on the day
 * recording started for these, and says so.
 */
export function eventWindowLabel(window: WindowKey, recordingStart: string): string {
  return window === 'launch' ? `${WINDOW_LABEL.launch}（${shortDay(recordingStart)} 开始记录）` : WINDOW_LABEL[window];
}

/** "12-02 – 12-08", or one day. */
export function fmtWindowCaption(window: WindowKey, today: string, launchDay: string): string {
  const [from, to] = windowDays(window, today, launchDay);
  return from === to ? shortDay(to) : `${shortDay(from)} – ${shortDay(to)}`;
}
