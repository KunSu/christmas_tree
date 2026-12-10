import Link from 'next/link';
import type { GroupDef } from '../../dashboard/catalog';
import type { WindowKey } from '../../dashboard/types';
import { WINDOW_KEYS, WINDOW_LABEL, fmtWindowCaption } from './format';
import { debugToggleHref, groupHref, windowHref } from './href';
import Icon from './Icon';
import { CollapseButton, DrawerButton } from './Shell';

/**
 * One group's screen: the top bar (drawer / rail buttons, breadcrumb, the
 * global window, the Debug mode switch) and the scrolling content frame with
 * the question as title, under the sample-data banner in Debug mode.
 */
export default function Screen({
  group,
  window,
  debug,
  days,
  lead,
  children,
}: {
  group: GroupDef;
  window: WindowKey;
  /** Debug mode: every number on the screen is sample data. */
  debug: boolean;
  /** Today and launch day, for the window caption; null when the data could not be read. */
  days: { today: string; launchDay: string } | null;
  /** One line under the title. */
  lead?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = groupHref(group.slug);
  return (
    <>
      <header className="flex min-h-14 flex-none items-center gap-3 border-b border-db-line bg-db-card py-2 pr-4 pl-3 max-md:flex-wrap max-md:gap-2 max-md:px-3">
        <DrawerButton />
        <CollapseButton />
        <div className="flex min-w-0 flex-1 items-center gap-2 text-[13.5px] whitespace-nowrap">
          <span className="text-db-mfg">运营看板</span>
          <span aria-hidden="true" className="text-db-mfg2">
            /
          </span>
          <b className="truncate font-medium">{group.label}</b>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-db-line px-2.5 py-1 text-[11.5px] whitespace-nowrap text-db-mfg max-lg:hidden">
          <Icon name="lock" className="size-3.5" />
          仅本人 · 服务端读取
        </span>
        <div className="flex items-center gap-2.5 max-md:w-full max-md:flex-col max-md:items-stretch max-md:gap-1">
          {days ? (
            <span className="text-[11.5px] whitespace-nowrap text-db-mfg max-xl:hidden max-md:block max-md:text-center">
              {fmtWindowCaption(window, days.today, days.launchDay)}
            </span>
          ) : null}
          <div
            role="group"
            aria-label="时间窗口"
            className="inline-flex gap-0.5 rounded-[9px] border border-db-line bg-db-hover p-[3px]"
          >
            {WINDOW_KEYS.map((key) => (
              <Link
                key={key}
                href={windowHref(pathname, key, debug)}
                aria-current={key === window ? 'true' : undefined}
                scroll={false}
                className={[
                  'grid h-7 place-items-center rounded-md px-3 text-[13px] whitespace-nowrap max-md:flex-1',
                  key === window
                    ? 'bg-db-card font-medium text-db-fg shadow-db'
                    : 'text-db-mfg hover:text-db-fg',
                ].join(' ')}
              >
                {WINDOW_LABEL[key]}
              </Link>
            ))}
          </div>
          <DebugSwitch href={debugToggleHref(pathname, window, debug)} on={debug} />
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto bg-db-frame [scrollbar-width:thin]">
        <div className="mx-auto max-w-[1160px] px-8 pt-[26px] pb-24 max-md:px-3.5 max-md:pt-[18px]">
          {debug ? <DebugBanner /> : null}
          <div className="mb-1.5">
            <p className="mb-1.5 font-mono text-[11px] font-semibold tracking-wider text-db-mfg">{group.label}</p>
            <h1 className="text-2xl leading-tight font-semibold tracking-tight max-md:text-xl">{group.question}</h1>
            {lead ? <p className="mt-1.5 max-w-[720px] text-[13px] text-db-mfg">{lead}</p> : null}
          </div>
          {children}
        </div>
      </main>
    </>
  );
}

/**
 * Debug mode's switch: the same screen and window with Debug mode the other
 * way. A plain link, not a client-side one, so the whole frame (the sidebar's
 * marks too) is rendered again in the new mode.
 */
function DebugSwitch({ href, on }: { href: string; on: boolean }) {
  return (
    <a
      href={href}
      data-state={on ? 'on' : 'off'}
      aria-describedby={on ? DEBUG_BANNER_ID : undefined}
      title={on ? '关闭 Debug mode，回到真实数据' : '打开 Debug mode：用生成的示例数据看每一屏'}
      className={[
        'inline-flex h-[34px] items-center gap-1.5 rounded-[9px] border px-3 text-[12.5px] font-medium whitespace-nowrap max-md:justify-center',
        on ? 'border-db-amber bg-db-amber-bg text-db-amber' : 'border-db-line text-db-mfg hover:text-db-fg',
      ].join(' ')}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${on ? 'bg-db-amber' : 'border border-db-mfg2'}`} />
      Debug mode
    </a>
  );
}

const DEBUG_BANNER_ID = 'dashboard-debug-banner';

/** On every screen in Debug mode, above the title, so no screenshot can pass for real numbers. */
function DebugBanner() {
  return (
    <div
      id={DEBUG_BANNER_ID}
      role="note"
      aria-label="示例数据"
      className="mb-5 flex items-start gap-2.5 rounded-xl border border-db-amber bg-db-amber-bg px-4 py-3 text-[13.5px] text-db-amber"
    >
      <Icon name="warn" className="mt-0.5 size-4 flex-none" />
      <p>
        <b className="font-semibold">Debug mode：这里的数字和名单全是生成的示例数据，不是真实数据。</b>
        <span className="ml-1 text-db-fg2">什么都没有从数据库读，也不记录任何事件。点右上角的 Debug mode 关闭。</span>
      </p>
    </div>
  );
}

/** A heading between blocks of one screen. */
export function Tier({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6" aria-label={title}>
      <div className="mb-2.5 flex items-center gap-2.5 text-[11px] font-semibold tracking-wider whitespace-nowrap text-db-mfg2 after:h-px after:flex-1 after:bg-db-line">
        {title}
      </div>
      {children}
    </section>
  );
}

/** Missing secret key or a failed read: a plain message instead of a blank page. */
export function LoadProblem({ state }: { state: 'no-secret-key' | 'error' }) {
  return (
    <div role="alert" className="mt-6 rounded-xl border border-db-line2 bg-db-card px-5 py-4 text-[13.5px]">
      {state === 'no-secret-key' ? (
        <>
          <p className="font-semibold">服务器没有配置密钥，读不到数据。</p>
          <p className="mt-1 text-db-mfg">
            在服务器环境里设置 <code className="rounded bg-db-muted px-1 font-mono text-[12px]">SUPABASE_SECRET_KEY</code> 和项目地址后重新部署。
          </p>
        </>
      ) : (
        <>
          <p className="font-semibold">读取数据失败。</p>
          <p className="mt-1 text-db-mfg">稍后刷新再试；如果一直失败，看服务器日志。</p>
        </>
      )}
    </div>
  );
}
