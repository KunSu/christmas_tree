'use client';

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MetricKey } from '../../dashboard/catalog';
import type { Status } from '../../dashboard/types';
import Icon from './Icon';
import SearchDialog from './SearchDialog';
import SidebarNav from './SidebarNav';
import ThemeToggle from './ThemeToggle';

interface ShellState {
  collapsed: boolean;
  toggleCollapsed: () => void;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  openSearch: () => void;
}

const ShellContext = createContext<ShellState | null>(null);

export function useShell(): ShellState {
  const value = use(ShellContext);
  if (!value) throw new Error('useShell outside <Shell>');
  return value;
}

/**
 * The Dashboard's frame: sidebar (a rail when collapsed, a drawer on phones),
 * ⌘K search, and the main column. Every number inside arrives from the server.
 */
export default function Shell({
  statuses,
  attentionCount,
  children,
}: {
  statuses: Partial<Record<MetricKey, Status>>;
  /** Red and yellow items on the overview, or null when the data could not be read. */
  attentionCount: number | null;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);

  const toggleCollapsed = useCallback(() => setCollapsed((c) => !c), []);
  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    document.getElementById('dashboard-drawer-button')?.focus();
  }, []);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);

  // ⌘K / Ctrl+K from anywhere on the Dashboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDrawerOpen(false);
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The drawer takes focus when it opens and gives it back on Escape.
  useEffect(() => {
    if (!drawerOpen) return;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, closeDrawer]);

  const state = useMemo(
    () => ({ collapsed, toggleCollapsed, drawerOpen, openDrawer, closeDrawer, openSearch }),
    [collapsed, toggleCollapsed, drawerOpen, openDrawer, closeDrawer, openSearch],
  );

  return (
    <ShellContext value={state}>
      <div
        className="group/shell flex h-full min-h-0 w-full"
        data-collapsed={collapsed ? 'true' : 'false'}
        data-drawer={drawerOpen ? 'open' : 'closed'}
      >
        <aside
          id="dashboard-sidebar"
          aria-label="侧栏"
          className={[
            'z-40 flex flex-none flex-col overflow-hidden border-r border-db-line bg-db-sidebar px-2.5 pb-2.5 pt-3',
            'md:w-[264px] md:transition-[width] md:duration-300 md:group-data-[collapsed=true]/shell:w-[62px]',
            'max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:w-[286px] max-md:shadow-2xl max-md:transition-[transform,visibility] max-md:duration-300',
            drawerOpen ? 'max-md:visible max-md:translate-x-0' : 'max-md:invisible max-md:-translate-x-full',
          ].join(' ')}
        >
          <div className="mb-2.5 flex items-center gap-2.5 rounded-lg px-2 py-1.5 select-none md:group-data-[collapsed=true]/shell:px-[5px]">
            <div className="grid size-8 flex-none place-items-center rounded-[7px] bg-db-fg text-db-bg shadow-db">
              <Icon name="demo" />
            </div>
            <div className="min-w-0 flex-1 md:group-data-[collapsed=true]/shell:hidden">
              <b className="block text-[13px] leading-tight font-semibold whitespace-nowrap">Christmas Tree</b>
              <span className="block text-[11px] whitespace-nowrap text-db-mfg">运营看板 · 仅本人</span>
            </div>
            <button
              ref={closeButton}
              type="button"
              onClick={closeDrawer}
              aria-label="关闭导航"
              className="grid size-8 place-items-center rounded-[7px] text-db-mfg hover:bg-db-hover hover:text-db-fg md:hidden"
            >
              <Icon name="close" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              setSearchOpen(true);
            }}
            aria-haspopup="dialog"
            className="flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] text-db-mfg hover:bg-db-hover hover:text-db-fg"
          >
            <Icon name="search" />
            <span className="flex-1 whitespace-nowrap md:group-data-[collapsed=true]/shell:sr-only">搜索指标</span>
            <kbd className="rounded border border-db-line2 bg-db-hover px-1.5 py-0.5 font-mono text-[10px] leading-none text-db-mfg md:group-data-[collapsed=true]/shell:hidden">
              ⌘K
            </kbd>
          </button>

          <SidebarNav statuses={statuses} attentionCount={attentionCount} onNavigate={() => setDrawerOpen(false)} />

          <div className="flex flex-col gap-1.5 border-t border-db-line pt-2.5">
            <ThemeToggle />
          </div>
        </aside>

        {drawerOpen ? (
          <div aria-hidden="true" className="fixed inset-0 z-30 bg-black/45 md:hidden" onClick={closeDrawer} />
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
      <SearchDialog open={searchOpen} onClose={closeSearch} />
    </ShellContext>
  );
}

/** Opens the sidebar drawer on phones. */
export function DrawerButton() {
  const { drawerOpen, openDrawer } = useShell();
  return (
    <button
      id="dashboard-drawer-button"
      type="button"
      onClick={openDrawer}
      aria-label="打开导航"
      aria-expanded={drawerOpen}
      aria-controls="dashboard-sidebar"
      className="grid size-8 flex-none place-items-center rounded-[7px] text-db-mfg hover:bg-db-hover hover:text-db-fg md:hidden"
    >
      <Icon name="menu" />
    </button>
  );
}

/** Folds the sidebar to an icon rail on wider screens. */
export function CollapseButton() {
  const { collapsed, toggleCollapsed } = useShell();
  return (
    <button
      type="button"
      onClick={toggleCollapsed}
      aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
      aria-controls="dashboard-sidebar"
      aria-expanded={!collapsed}
      title={collapsed ? '展开侧栏' : '收起侧栏'}
      className="grid size-8 flex-none place-items-center rounded-[7px] text-db-mfg hover:bg-db-hover hover:text-db-fg max-md:hidden"
    >
      <Icon name="sidebar" />
    </button>
  );
}
