'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { GROUPS, metricsOf, type GroupDef, type MetricKey } from '../../dashboard/catalog';
import type { Status } from '../../dashboard/types';
import { isDebugParam } from '../../dashboard/route';
import { dashboardQuery, groupHref } from './href';
import Icon from './Icon';

/** Section labels above groups, as in the prototype: what you asked for, health and growth, background. */
const SECTION_BEFORE: Partial<Record<GroupDef['key'], string>> = {
  wishlist: '你要的 4 组',
  health: '健康与增长',
  events: '数据与口径',
};

const STATUS_WORD: Record<Exclude<Status, 'none'>, string> = { alert: '需处理', warn: '留意' };

function worst(statuses: Status[]): Status {
  if (statuses.includes('alert')) return 'alert';
  if (statuses.includes('warn')) return 'warn';
  return 'none';
}

export default function SidebarNav({
  statuses,
  attentionCount,
  onNavigate,
}: {
  statuses: Partial<Record<MetricKey, Status>>;
  attentionCount: number | null;
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = dashboardQuery({ window: searchParams.get('window'), debug: isDebugParam(searchParams.get('debug')) });
  const current = GROUPS.find((g) => groupHref(g.slug) === pathname)?.key;

  return (
    <nav aria-label="看板导航" className="mt-0.5 min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">
      <ul>
        {GROUPS.map((group) => {
          const metrics = metricsOf(group.key);
          const flagged = metrics.filter((m) => (statuses[m.key] ?? 'none') !== 'none');
          const groupStatus = worst(flagged.map((m) => statuses[m.key] ?? 'none'));
          const badge =
            group.key === 'overview'
              ? attentionCount
              : flagged.length > 0
                ? flagged.length
                : null;
          const badgeStatus = group.key === 'overview' ? worst(Object.values(statuses)) : groupStatus;
          return (
            <li key={group.key}>
              {SECTION_BEFORE[group.key] ? (
                <div className="px-2.5 pt-4 pb-1.5 text-[11px] font-semibold tracking-wider whitespace-nowrap text-db-mfg2 md:group-data-[collapsed=true]/shell:px-2 md:group-data-[collapsed=true]/shell:pt-2.5 md:group-data-[collapsed=true]/shell:pb-1">
                  <span className="md:group-data-[collapsed=true]/shell:sr-only">{SECTION_BEFORE[group.key]}</span>
                  <span aria-hidden="true" className="hidden h-px bg-db-line md:group-data-[collapsed=true]/shell:block" />
                </div>
              ) : null}
              <NavGroupItem
                group={group}
                href={groupHref(group.slug, query)}
                query={query}
                isCurrent={current === group.key}
                badge={badge}
                badgeStatus={badgeStatus}
                hasFlags={flagged.length > 0}
                metrics={metrics.map((m) => ({
                  key: m.key,
                  name: m.name,
                  anchor: m.anchor,
                  focus: m.focus,
                  status: statuses[m.key] ?? 'none',
                }))}
                onNavigate={onNavigate}
              />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

interface NavMetric {
  key: MetricKey;
  name: string;
  anchor: string;
  focus: boolean;
  status: Status;
}

function NavGroupItem({
  group,
  href,
  query,
  isCurrent,
  badge,
  badgeStatus,
  hasFlags,
  metrics,
  onNavigate,
}: {
  group: GroupDef;
  href: string;
  query: string;
  isCurrent: boolean;
  badge: number | null;
  badgeStatus: Status;
  hasFlags: boolean;
  metrics: NavMetric[];
  onNavigate: () => void;
}) {
  // Open by default where you are and where something is flagged; the chevron toggles.
  const [openByUser, setOpenByUser] = useState<boolean | null>(null);
  const open = openByUser ?? (isCurrent || hasFlags);
  const listId = `nav-${group.key}-metrics`;

  return (
    <>
      <div
        className={[
          'relative flex h-[34px] items-center gap-1 rounded-lg pr-1.5 text-[13.5px] transition-colors',
          isCurrent ? 'bg-db-muted font-medium text-db-fg' : 'text-db-mfg hover:bg-db-hover hover:text-db-fg',
        ].join(' ')}
      >
        <Link
          href={href}
          onClick={onNavigate}
          aria-current={isCurrent ? 'page' : undefined}
          aria-describedby={badge !== null ? `nav-${group.key}-badge` : undefined}
          title={group.question}
          className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg pl-2.5 md:group-data-[collapsed=true]/shell:pl-[11px]"
        >
          <Icon name={group.key} />
          <span className="flex-1 truncate md:group-data-[collapsed=true]/shell:sr-only">{group.label}</span>
          {badge !== null ? <CountBadge id={`nav-${group.key}-badge`} count={badge} status={badgeStatus} /> : null}
        </Link>
        {metrics.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpenByUser(!open)}
            aria-expanded={open}
            aria-controls={listId}
            aria-label={`${group.label}的指标`}
            className="grid size-[22px] flex-none place-items-center rounded-[5px] text-db-mfg2 hover:bg-db-hover hover:text-db-fg md:group-data-[collapsed=true]/shell:hidden"
          >
            <Icon name="chevron" className={`size-3.5 transition-transform ${open ? 'rotate-90' : ''}`} />
          </button>
        ) : null}
      </div>
      {metrics.length > 0 && open ? (
        <ul
          id={listId}
          className="mt-0.5 mb-1.5 ml-[19px] border-l border-db-line pl-2.5 md:group-data-[collapsed=true]/shell:hidden"
        >
          {metrics.map((m) => (
            <li key={m.key}>
              <Link
                href={groupHref(group.slug, query, m.anchor)}
                onClick={onNavigate}
                aria-describedby={m.focus || m.status !== 'none' ? `nav-${group.key}-${m.anchor}-marks` : undefined}
                className="flex h-7 items-center gap-2 rounded-md px-2 text-[12.5px] whitespace-nowrap text-db-mfg hover:bg-db-hover hover:text-db-fg"
              >
                <FocusDot focus={m.focus} />
                <span className={`flex-1 truncate ${m.focus ? 'text-db-fg2' : ''}`}>{m.name}</span>
                {m.status !== 'none' ? <StatusDot status={m.status} /> : null}
                <span id={`nav-${group.key}-${m.anchor}-marks`} aria-hidden="true" className="sr-only">
                  {[m.focus ? '重点' : '', m.status !== 'none' ? STATUS_WORD[m.status] : ''].filter(Boolean).join('，')}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** Hidden from the link's name; read as its description. */
function CountBadge({ id, count, status }: { id: string; count: number; status: Status }) {
  const tone =
    status === 'alert'
      ? 'bg-db-red-bg text-db-red border-transparent'
      : status === 'warn'
        ? 'bg-db-amber-bg text-db-amber border-transparent'
        : 'bg-db-hover text-db-fg2 border-db-line';
  const word = status === 'none' ? '' : `，${STATUS_WORD[status]}`;
  return (
    <span
      id={id}
      aria-hidden="true"
      className={[
        'inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1.5 text-[10.5px] font-medium whitespace-nowrap tabular-nums',
        tone,
        // On the rail only a coloured corner dot is left.
        'md:group-data-[collapsed=true]/shell:absolute md:group-data-[collapsed=true]/shell:top-0.5 md:group-data-[collapsed=true]/shell:right-0.5 md:group-data-[collapsed=true]/shell:size-2 md:group-data-[collapsed=true]/shell:min-w-0 md:group-data-[collapsed=true]/shell:p-0 md:group-data-[collapsed=true]/shell:text-[0px]',
        status === 'none' ? 'md:group-data-[collapsed=true]/shell:hidden' : '',
        status === 'alert' ? 'md:group-data-[collapsed=true]/shell:bg-db-red' : '',
        status === 'warn' ? 'md:group-data-[collapsed=true]/shell:bg-db-amber' : '',
      ].join(' ')}
    >
      {count}
      <span className="sr-only">{`项${word}`}</span>
    </span>
  );
}

function FocusDot({ focus }: { focus: boolean }) {
  return focus ? (
    <span aria-hidden="true" title="重点" className="size-1.5 flex-none rounded-full bg-db-fg" />
  ) : (
    <span aria-hidden="true" className="size-1.5 flex-none rounded-full border border-db-mfg2" />
  );
}

function StatusDot({ status }: { status: Exclude<Status, 'none'> }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center gap-1 text-[10.5px] ${status === 'alert' ? 'text-db-red' : 'text-db-amber'}`}
    >
      <Icon name={status} className="size-3" />
      {STATUS_WORD[status]}
    </span>
  );
}
