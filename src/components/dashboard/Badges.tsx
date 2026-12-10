import type { MetricDef } from '../../dashboard/catalog';
import type { Status } from '../../dashboard/types';
import Icon from './Icon';

export const STATUS_WORD: Record<Exclude<Status, 'none'>, string> = { alert: '需处理', warn: '留意' };

/** Red or yellow, always with an icon and a word. */
export function StatusMark({ status, className = '' }: { status: Exclude<Status, 'none'>; className?: string }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap',
        status === 'alert' ? 'bg-db-red-bg text-db-red' : 'bg-db-amber-bg text-db-amber',
        className,
      ].join(' ')}
    >
      <Icon name={status} className="size-3.5" />
      {STATUS_WORD[status]}
    </span>
  );
}

/** 已有数据 / 待接入. Neutral on purpose: red and yellow mean status only. */
export function DataStateBadge({ state }: { state: MetricDef['dataState'] }) {
  return state === 'ready' ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-db-line2 px-2 py-px text-[11px] whitespace-nowrap text-db-fg2">
      <Icon name="check" className="size-3" />
      已有数据
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-db-line2 px-2 py-px text-[11px] whitespace-nowrap text-db-mfg">
      <Icon name="clock" className="size-3" />
      待接入
    </span>
  );
}

/** 已接入 / 待接入 for one Event name on the "记录接入" screen: whether any real one arrived in the last 7 days. */
export function EventArrivalBadge({ arriving }: { arriving: boolean }) {
  return arriving ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-db-line2 px-2 py-px text-[11px] whitespace-nowrap text-db-fg2">
      <Icon name="check" className="size-3" />
      已接入
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-db-line2 px-2 py-px text-[11px] whitespace-nowrap text-db-mfg">
      <Icon name="clock" className="size-3" />
      待接入
    </span>
  );
}

export function FocusBadge() {
  return (
    <span className="rounded bg-db-fg px-1.5 py-0.5 text-[10.5px] leading-none font-semibold whitespace-nowrap text-db-bg">
      重点
    </span>
  );
}

/** "当前" for snapshot metrics; the window's name for flow metrics. */
export function ScopeBadge({ label }: { label: string }) {
  return (
    <span className="rounded-full bg-db-hover px-2 py-px text-[11px] whitespace-nowrap text-db-mfg">{label}</span>
  );
}
