/** Dashboard addresses. The time window travels in `?window=` so a view can be bookmarked. Client-safe. */

import type { WindowKey } from '../../dashboard/types';
import { WINDOW_KEYS } from './format';

/** The `?window=…` part to carry along, or '' (unknown values are dropped, like parseWindow does). */
export function windowQuery(raw: string | null | undefined): string {
  return raw && (WINDOW_KEYS as readonly string[]).includes(raw) ? `?window=${raw}` : '';
}

export function groupHref(slug: string, query = '', anchor?: string): string {
  return `/dashboard${slug ? `/${slug}` : ''}${query}${anchor ? `#${anchor}` : ''}`;
}

/** Where a metric's full definition lives on the 指标定义 screen. */
export function definitionAnchor(groupSlug: string, metricAnchor: string): string {
  return `${groupSlug}-${metricAnchor}`;
}

export function windowHref(pathname: string, window: WindowKey): string {
  return `${pathname}?window=${window}`;
}
