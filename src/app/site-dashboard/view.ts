import 'server-only';
import { cache } from 'react';
import type { DashboardOwner } from '../../dashboard/gate';
import { loadDashboard } from '../../dashboard/load';
import { computeView } from '../../dashboard/metrics';
import type { DashboardView, WindowKey } from '../../dashboard/types';

export type ViewResult = { state: 'ok'; view: DashboardView } | { state: 'no-secret-key' } | { state: 'error' };

/** One read per request, shared by the layout (sidebar marks) and the page. */
const loadOnce = cache((owner: DashboardOwner) => loadDashboard(owner));

/** "abcd" from https://abcd.supabase.co, for the usage page link; null otherwise. */
function projectRef(): string | null {
  try {
    const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').hostname;
    return /^([a-z0-9]+)\.supabase\.co$/.exec(host)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Call only after `requireDashboardOwner()`: its proof is the argument. */
export async function dashboardView(owner: DashboardOwner, window: WindowKey): Promise<ViewResult> {
  const result = await loadOnce(owner);
  if (result.state !== 'ok') return result;
  const view = computeView(result.snapshot, window, new Date(), {
    internalIds: owner.internalIds,
    projectRef: projectRef(),
  });
  return { state: 'ok', view };
}
