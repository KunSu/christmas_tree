import Link from 'next/link';
import { EVENTS, GROUPS, type EventKey, type MetricDef } from '../../dashboard/catalog';
import type { Status, UnreadableReason } from '../../dashboard/types';
import { DataStateBadge, FocusBadge, ScopeBadge, StatusMark } from './Badges';
import { definitionAnchor, groupHref } from './href';
import MetricHelp from './MetricHelp';

const EVENT_LABEL = new Map(EVENTS.map((e) => [e.key, e.label]));
const SLUG_BY_GROUP = new Map(GROUPS.map((g) => [g.key, g.slug]));

/**
 * One metric: its header (name with definition on hover, 重点, data state,
 * 当前 or the window, status) and its body. 重点 metrics are larger and
 * carry a bar on the left edge.
 */
export default function MetricCard({
  metric,
  status = 'none',
  windowLabel,
  query,
  className = '',
  unreadable,
  children,
}: {
  metric: MetricDef;
  status?: Status;
  /** The window's name, shown on flow metrics. */
  windowLabel: string;
  /** `?window=…` to carry on links. */
  query: string;
  className?: string;
  /** Set when the metric's reading function cannot be read: the card says so instead of a number. */
  unreadable?: UnreadableReason;
  children?: React.ReactNode;
}) {
  const groupSlug = SLUG_BY_GROUP.get(metric.group) ?? '';
  const helpHref = groupHref('definitions', query, definitionAnchor(groupSlug, metric.anchor));
  return (
    <section
      id={metric.anchor}
      aria-labelledby={`${metric.anchor}-title`}
      className={[
        'relative min-w-0 rounded-xl border bg-db-card shadow-db',
        metric.focus
          ? 'border-db-line2 px-[18px] py-4 before:absolute before:top-4 before:-left-px before:h-[22px] before:w-[3px] before:rounded-r before:bg-db-fg'
          : 'border-db-line px-4 py-3.5',
        className,
      ].join(' ')}
    >
      <header className="mb-2.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <h2
          id={`${metric.anchor}-title`}
          className={`min-w-0 font-medium text-db-fg2 ${metric.focus ? 'text-[14.5px]' : 'text-[13.5px]'}`}
        >
          <MetricHelp id={`${metric.anchor}-help`} name={metric.name} definition={metric.definition} href={helpHref} />
        </h2>
        {metric.focus ? <FocusBadge /> : null}
        {metric.dataState === 'ready' ? <ScopeBadge label={metric.snapshot ? '当前' : windowLabel} /> : null}
        <span className="ml-auto flex items-center gap-1.5">
          {status !== 'none' ? <StatusMark status={status} /> : null}
          <DataStateBadge state={metric.dataState} />
        </span>
      </header>
      {metric.dataState === 'pending' ? (
        <PendingBody waitsFor={metric.waitsFor} query={query} />
      ) : unreadable ? (
        <UnreadableBody reason={unreadable} />
      ) : (
        children
      )}
    </section>
  );
}

/** What a metric shows when its reading function cannot be read: never a 0. */
export function UnreadableBody({ reason }: { reason: UnreadableReason }) {
  return (
    <div>
      <p className="text-[22px] leading-tight font-semibold text-db-mfg2">读不到</p>
      <p className="mt-1.5 text-[12px] text-db-mfg">
        {reason === '迁移未应用'
          ? '算这个数的数据库函数还没部署（迁移未应用），所以没有数，不是 0。'
          : '这次读这个数时出错了，所以没有数，不是 0。'}
      </p>
    </div>
  );
}

/** What a 待接入 metric shows instead of a number: the events it waits for. */
export function PendingBody({ waitsFor, query }: { waitsFor: readonly EventKey[]; query: string }) {
  return (
    <div>
      <p className="text-[22px] leading-tight font-semibold text-db-mfg2">待接入</p>
      <p className="mt-1.5 text-[12px] text-db-mfg">
        等这些事件开始记录后才有数：
      </p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {waitsFor.map((key) => (
          <li key={key}>
            <Link
              href={groupHref('events', query, `event-${key}`)}
              className="inline-flex items-center gap-1.5 rounded-md border border-db-line px-2 py-0.5 text-[12px] text-db-fg2 hover:border-db-line2 hover:text-db-fg"
            >
              {EVENT_LABEL.get(key) ?? <code className="font-mono text-[11px]">{key}</code>}
              {EVENT_LABEL.has(key) ? <code className="font-mono text-[10.5px] text-db-mfg2">{key}</code> : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
