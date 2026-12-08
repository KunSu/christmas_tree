import type { NextConfig } from "next";

/**
 * E2E_FIXTURES=1 also builds the test-only fixture hook
 * (`src/instrumentation.e2e.ts`); a normal build never sees it.
 */
const withFixtures = process.env.E2E_FIXTURES === '1';

/** The owner-only Dashboard: never indexed, never kept by a shared cache. */
const DASHBOARD_HEADERS = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Cache-Control', value: 'private, no-store' },
];

const nextConfig: NextConfig = {
  pageExtensions: withFixtures ? ['e2e.ts', 'tsx', 'ts'] : ['tsx', 'ts'],
  transpilePackages: ['three'],
  // A fixture build stays one however it is started: the Dashboard's loader
  // then reads through the fixture hook or not at all (src/dashboard/fixtureSeam.ts).
  env: withFixtures ? { E2E_FIXTURES: '1' } : {},
  async headers() {
    return [
      { source: '/dashboard', headers: DASHBOARD_HEADERS },
      { source: '/dashboard/:path*', headers: DASHBOARD_HEADERS },
    ];
  },
};

export default nextConfig;
