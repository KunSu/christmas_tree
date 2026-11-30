import type { NextConfig } from "next";

/**
 * E2E_FIXTURES=1 also builds the test-only fixture routes (`*.e2e.tsx`);
 * a normal build never sees them.
 */
const withFixtures = process.env.E2E_FIXTURES === '1';

const nextConfig: NextConfig = {
  pageExtensions: withFixtures ? ['e2e.tsx', 'tsx', 'ts'] : ['tsx', 'ts'],
  transpilePackages: ['three'],
};

export default nextConfig;
