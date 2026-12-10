import type { Metadata } from 'next';
import { requireDashboardOwner } from '../../dashboard/gate';
import { DEFAULT_WINDOW } from '../../dashboard/metrics';
import HydrateAfterParse from '../../components/HydrateAfterParse';
import Shell from '../../components/dashboard/Shell';
import { DASHBOARD_ROOT_ID, THEME_SCRIPT } from '../../components/dashboard/theme';
import { dashboardView } from './view';

/**
 * Behind the gate as well: static metadata would reach a refused request's
 * 404 (the title travels in the page payload even when the layout refuses).
 */
export async function generateMetadata(): Promise<Metadata> {
  await requireDashboardOwner();
  return { title: '运营看板', robots: { index: false, follow: false } };
}

/**
 * The Dashboard's frame, served at /dashboard (src/proxy.ts lets only the site
 * owner in; everyone else gets the same 404 as an unknown address). The gate
 * runs again first. The frame fills the one-screen body and scrolls inside
 * itself.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const owner = await requireDashboardOwner();
  // Sidebar marks are snapshot statuses, the same for every window.
  const result = await dashboardView(owner, DEFAULT_WINDOW);
  const view = result.state === 'ok' ? result.view : null;

  return (
    <div
      id={DASHBOARD_ROOT_ID}
      data-dashboard
      data-theme="dark"
      lang="zh-CN"
      suppressHydrationWarning
      className="fixed inset-0 flex h-dvh overflow-hidden bg-db-bg text-db-fg"
    >
      <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      <HydrateAfterParse>
        <Shell statuses={view?.statuses ?? {}} attentionCount={view ? view.attention.length : null}>
          {children}
        </Shell>
      </HydrateAfterParse>
    </div>
  );
}
