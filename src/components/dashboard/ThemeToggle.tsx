'use client';

import Icon from './Icon';
import { DASHBOARD_ROOT_ID, THEME_STORAGE_KEY } from './theme';

/**
 * Switches between dark (the default) and light. The choice lives on the
 * Dashboard root's data-theme and in localStorage; the inline script in
 * ThemeRoot applies it before first paint, so there is no flash and no state
 * here to hydrate.
 */
export default function ThemeToggle() {
  const toggle = () => {
    const root = document.getElementById(DASHBOARD_ROOT_ID);
    if (!root) return;
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = next;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Private mode: the switch still works for this visit.
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      title="切换深色 / 浅色"
      className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] whitespace-nowrap text-db-mfg hover:bg-db-hover hover:text-db-fg md:group-data-[collapsed=true]/shell:px-[11px]"
    >
      <span className="db-when-dark">
        <Icon name="sun" className="size-4" />
      </span>
      <span className="db-when-light">
        <Icon name="moon" className="size-4" />
      </span>
      <span className="flex-1 text-left md:group-data-[collapsed=true]/shell:sr-only">切换主题</span>
      <span
        aria-hidden="true"
        className="rounded-full border border-db-line px-2 py-px text-[11px] text-db-mfg md:group-data-[collapsed=true]/shell:hidden"
      >
        <span className="db-when-dark">深色</span>
        <span className="db-when-light">浅色</span>
      </span>
    </button>
  );
}
