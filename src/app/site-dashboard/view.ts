import 'server-only';
import { cache } from 'react';
import { debugSnapshot } from '../../dashboard/debug';
import { debugModeOn, type DashboardOwner } from '../../dashboard/gate';
import { loadDashboard } from '../../dashboard/load';
import { computeView, laDay } from '../../dashboard/metrics';
import type { DashboardView, LoadResult, WindowKey } from '../../dashboard/types';

export type ViewResult = { state: 'ok'; view: DashboardView } | { state: 'no-secret-key' } | { state: 'error' };

/**
 * One read per request, shared by the layout (sidebar marks) and the page.
 * In Debug mode nothing is read: the whole snapshot is made up for today.
 */
const loadOnce = cache(async (owner: DashboardOwner): Promise<LoadResult> => {
  if (await debugModeOn(owner)) return { state: 'ok', snapshot: debugSnapshot(laDay(new Date())) };
  return loadDashboard(owner);
});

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
