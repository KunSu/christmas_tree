import './e2e/support/lock';
import './e2e/support/target';
import { defineConfig, devices } from '@playwright/test';
import { DASHBOARD_SERVER_ENV } from './e2e/support/dashboard';
import { EVENTS_SERVER_ENV } from './e2e/support/events';
import { TEST_SERVER_HOSTS_ENV } from './e2e/support/hosts';
import { NEW_BASE_URL } from './e2e/support/urls';

// Workers inherit this, so every owner of this run carries the same id.
process.env.E2E_RUN_ID ??= `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * E2E against a local production build that includes the test-only fixture
 * hook (scripts/start-e2e.mjs builds it when its inputs changed). Anything
 * captured of the family photos stays in test-results/, which is gitignored.
 *
 * Every test runs on desktop Chromium. Only those tagged @iphone, the ones
 * that depend on a phone (touch, the number pad, the narrow layout, uploads
 * in Safari's engine), run on the iPhone too.
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  globalTeardown: './e2e/support/teardown.ts',
  // One server, several browsers. Every test makes its own owner and trees
  // (random e-mail, random slugs), so tests share no data. Each tree page
  // renders its scene nonstop on the real GPU: past 4 workers they slow each
  // other down more than they add (measured on a 10-core Mac).
  workers: Number(process.env.E2E_WORKERS ?? 4),
  fullyParallel: true,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: { baseURL: NEW_BASE_URL, trace: 'off', video: 'off', screenshot: 'off' },
  projects: [
    { name: 'unit', testMatch: /\.unit\.spec\.ts$/ },
    {
      name: 'desktop-chromium',
      testIgnore: /\.unit\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        // Full Chromium on the real GPU. The default headless shell renders
        // with SwiftShader, which the app detects as a low-end device.
        channel: 'chromium',
        launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] },
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
      },
    },
    {
      name: 'iphone-webkit',
      grep: /@iphone/,
      // macOS WebKit can crash or hang starting a page while another WebKit
      // starts (see e2e/support/test.ts): one at a time.
      workers: 1,
      // A WebKit hang inside page.goto fails in 30 s instead of the test's 60 s.
      use: { ...devices['iPhone 13'], navigationTimeout: 30_000 },
    },
  ],
  webServer: {
    command: 'node scripts/start-e2e.mjs',
    // Made-up domains for the routing tests (they replace any real ones in
    // .env.local), the Dashboard allowlist naming only its test account, and
    // Events recorded as in Production, into the test-only capture only.
    env: { ...TEST_SERVER_HOSTS_ENV, ...DASHBOARD_SERVER_ENV, ...EVENTS_SERVER_ENV },
    url: `${NEW_BASE_URL}/privacy`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
