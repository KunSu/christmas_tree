import type { NextConfig } from "next";

/**
 * E2E_FIXTURES=1 also builds the test-only fixture hook
 * (`src/instrumentation.e2e.ts`); a normal build never sees it.
 */
const withFixtures = process.env.E2E_FIXTURES === '1';

const nextConfig: NextConfig = {
  pageExtensions: withFixtures ? ['e2e.ts', 'tsx', 'ts'] : ['tsx', 'ts'],
  transpilePackages: ['three'],
};

export default nextConfig;
