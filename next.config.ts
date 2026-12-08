import type { NextConfig } from "next";
import { DASHBOARD_OPEN_HEADER, DASHBOARD_ROUTE } from "./src/dashboard/route";

/**
 * E2E_FIXTURES=1 also builds the test-only fixture hook
 * (`src/instrumentation.e2e.ts`); a normal build never sees it.
 */
const withFixtures = process.env.E2E_FIXTURES === '1';

/** Only requests the proxy let in carry this; everyone else's /dashboard stays an unknown address. */
const opened = [{ type: 'header' as const, key: DASHBOARD_OPEN_HEADER, value: '1' }];

const nextConfig: NextConfig = {
  pageExtensions: withFixtures ? ['e2e.ts', 'tsx', 'ts'] : ['tsx', 'ts'],
  transpilePackages: ['three'],
  // A fixture build stays one however it is started: the Dashboard's loader
  // then reads through the fixture hook or not at all (src/dashboard/fixtureSeam.ts).
  env: withFixtures ? { E2E_FIXTURES: '1' } : {},
  // The owner-only Dashboard (src/proxy.ts decides who; it also sets the
  // Dashboard's response headers, on allowed answers only).
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/dashboard', has: opened, destination: DASHBOARD_ROUTE },
        { source: '/dashboard/:path*', has: opened, destination: `${DASHBOARD_ROUTE}/:path*` },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
