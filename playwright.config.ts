import { defineConfig, devices } from '@playwright/test';
import { NEW_BASE_URL } from './e2e/support/urls';

/**
 * E2E against a local production build that includes the test-only fixture
 * routes (`npm run build:e2e`). Anything captured of the family photos stays
 * in test-results/, which is gitignored.
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  // GPU-heavy: one browser at a time.
  workers: 1,
  fullyParallel: false,
  timeout: 300_000,
  expect: { timeout: 30_000 },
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
    { name: 'iphone-webkit', testIgnore: /\.unit\.spec\.ts$/, use: { ...devices['iPhone 13'] } },
  ],
  webServer: {
    command: 'npm run build:e2e && npm run start:e2e',
    url: `${NEW_BASE_URL}/e2e/tree/minnie`,
    reuseExistingServer: !process.env.CI,
    timeout: 600_000,
  },
});
