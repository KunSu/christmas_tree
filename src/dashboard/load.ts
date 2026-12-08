import 'server-only';
import type { DashboardOwner } from './gate';
import type { LoadResult } from './types';

/** Reads everything the Dashboard needs, server-side, with the secret key. */
export async function loadDashboard(owner: DashboardOwner): Promise<LoadResult> {
  void owner;
  throw new Error('loadDashboard: not implemented yet');
}
