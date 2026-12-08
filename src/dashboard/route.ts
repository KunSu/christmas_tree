/**
 * How /dashboard reaches its pages (see src/proxy.ts): the pages live under
 * DASHBOARD_ROUTE, and next.config.ts rewrites /dashboard there only for a
 * request carrying DASHBOARD_OPEN_HEADER, which the proxy sets for the allowed
 * site owner alone (and strips from everything a browser sends). The gate
 * refuses any render without it, so DASHBOARD_ROUTE has no address of its own.
 */
export const DASHBOARD_ROUTE = '/site-dashboard';
export const DASHBOARD_OPEN_HEADER = 'x-dashboard-open';
