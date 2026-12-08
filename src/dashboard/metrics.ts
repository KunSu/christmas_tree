import type { DashboardSnapshot, DashboardView, WindowKey } from './types';

export const LAUNCH_DAY = '2026-12-06';
export const DEFAULT_WINDOW: WindowKey = '7d';

const WINDOWS: readonly WindowKey[] = ['today', '7d', 'launch'];

/** The `?window=` search parameter; anything else is the default. */
export function parseWindow(raw: string | string[] | undefined): WindowKey {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return WINDOWS.find((w) => w === value) ?? DEFAULT_WINDOW;
}

export interface ComputeOptions {
  /** The site owner's accounts (the allowlist): left out of every number. */
  internalIds: readonly string[];
  /** Supabase project ref, for the usage page link; null if unknown. */
  projectRef: string | null;
}

/** snapshot + window + now → everything the Dashboard shows. Pure. */
export function computeView(
  snapshot: DashboardSnapshot,
  window: WindowKey,
  now: Date,
  options: ComputeOptions,
): DashboardView {
  void snapshot;
  void window;
  void now;
  void options;
  throw new Error('computeView: not implemented yet');
}
