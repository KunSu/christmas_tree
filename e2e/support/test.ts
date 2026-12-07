import { test as base } from '@playwright/test';
import { muteMedia } from './media';

export { expect } from '@playwright/test';

/**
 * `test` with a browser that is known to work. On macOS a WebKit page can
 * crash the moment it is created (the WebContent process dies in
 * ensureNetworkProcessConnection), which a test sees as "Target page, context
 * or browser has been closed" or a hang until the test timeout. It happens to
 * the first page of a WebKit started while another WebKit runs, such as
 * another worktree's test run. So the worker makes one page to see that its
 * browser works, and starts a new browser if it does not. (Within one run the
 * iPhone project has a single worker, so its WebKits never overlap.)
 */
export const test = base.extend<object, object>({
  // No test's page may play audible media (see muteMedia).
  context: [
    async ({ context }, use) => {
      await muteMedia(context);
      await use(context);
    },
    { scope: 'test' },
  ],
  browser: [
    async ({ playwright, browserName, headless, channel, launchOptions }, use) => {
      for (let attempt = 1; ; attempt++) {
        const browser = await playwright[browserName].launch({ ...launchOptions, headless, channel });
        try {
          const probe = async () => {
            const context = await browser.newContext();
            await (await context.newPage()).evaluate(() => 1);
            await context.close();
          };
          // A page that hangs instead of crashing gets the same restart.
          await Promise.race([probe(), new Promise((_, reject) => setTimeout(() => reject(new Error('first page did not start')), 10_000))]);
        } catch (error) {
          await browser.close().catch(() => {});
          if (attempt === 5) throw error;
          continue;
        }
        await use(browser);
        await browser.close();
        return;
      }
    },
    { scope: 'worker', timeout: 0 },
  ],
});
