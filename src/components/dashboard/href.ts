/**
 * Dashboard addresses. Two parameters travel on every Dashboard link, so a
 * view can be bookmarked and a mode survives moving around: the time window
 * (`?window=`) and Debug mode (`debug=1`). Client-safe.
 */

import { DEBUG_PARAM, DEBUG_ON } from '../../dashboard/route';
import type { WindowKey } from '../../dashboard/types';
import { WINDOW_KEYS } from './format';

export interface DashboardParams {
  /** The window as the address has it; unknown values are dropped, like parseWindow does. */
  window: string | null | undefined;
  debug: boolean;
}

/** The `?window=…&debug=1` part to carry along, or ''. */
export function dashboardQuery({ window, debug }: DashboardParams): string {
  const parts: string[] = [];
  if (window && (WINDOW_KEYS as readonly string[]).includes(window)) parts.push(`window=${window}`);
  if (debug) parts.push(`${DEBUG_PARAM}=${DEBUG_ON}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export function groupHref(slug: string, query = '', anchor?: string): string {
  return `/dashboard${slug ? `/${slug}` : ''}${query}${anchor ? `#${anchor}` : ''}`;
}

/** Where a metric's full definition lives on the 指标定义 screen. */
export function definitionAnchor(groupSlug: string, metricAnchor: string): string {
  return `${groupSlug}-${metricAnchor}`;
}

/** The same screen in another window, Debug mode as it is. */
export function windowHref(pathname: string, window: WindowKey, debug: boolean): string {
  return `${pathname}${dashboardQuery({ window, debug })}`;
}

/** The same screen and window with Debug mode switched the other way. */
export function debugToggleHref(pathname: string, window: WindowKey, debug: boolean): string {
  return `${pathname}${dashboardQuery({ window, debug: !debug })}`;
}
