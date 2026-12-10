import type { APIRequestContext, APIResponse, Page } from '@playwright/test';
import { GROUPS } from '../src/dashboard/catalog';
import { DASHBOARD_ROOT_ID } from '../src/components/dashboard/theme';
import { addDays, laDay } from '../src/dashboard/metrics';
import { fmtBytes, fmtHours, fmtInt, fmtMs, fmtPct, shortDay } from '../src/components/dashboard/format';
import type { DeliveredResult, DemoResult, FunnelPath, FunnelResult, GrowthMoreResult, HealthResult, LandingResult, WindowKey } from '../src/dashboard/types';
import {
  EVENTS_ARRIVING_NAME,
  EVENTS_BYTES,
  EVENTS_PENDING_NAME,
  WISHLIST_NEWEST,
  WISHLIST_OLDEST,
  WISHLIST_COUNT,
} from './fixtures/dashboard';
import { createTestOwner, deleteTestOwner } from './support/auth';
import {
  assertFixtureServer,
  cookieHeader,
  DASHBOARD_WORDS,
  dashboardOwnerSession,
  debugSnapshotFor,
  failingReadings,
  signInAs,
  unreachableDatabase,
  withoutAddress,
  type SessionCookies,
} from './support/dashboard';
import { capturedWrites, giveVisitorId } from './support/events';
import { TREE_A_HOST } from './support/hosts';
import { expect, test } from './support/test';

/**
 * The owner-only Dashboard over HTTP and in the browser, against the local
 * production build. Its data comes from e2e/fixtures/dashboard.ts through the
 * test-only fetch hook: every name on screen is fixture data, so seeing one
 * proves the hook answered (a real read would show other names, or fail).
 *
 * One worker runs this file's tests in order, so the allowlisted account
 * verifies its magic link once per project.
 */
test.describe.configure({ mode: 'default' });

const DASHBOARD_PATHS = ['/dashboard', '/dashboard/wishlist', '/dashboard?debug=1', '/dashboard/wishlist?window=today&debug=1'];

/** An address the site has never had, with as many segments as `path` and the same search. */
const unknownLike = (path: string) => {
  const [pathname, search] = path.split('?');
  const other = pathname
    .split('/')
    .map((s, i) => (s ? `no-such-page-${i}` : s))
    .join('/');
  return search === undefined ? other : `${other}?${search}`;
};

/** Headers a visitor could compare between two 404s (not the per-response ones). */
function comparableHeaders(res: APIResponse) {
  const { date, 'set-cookie': _cookie, 'keep-alive': _keepAlive, connection, 'transfer-encoding': _te, ...rest } = res.headers();
  void date;
  void _cookie;
  void _keepAlive;
  void connection;
  void _te;
  return rest;
}

/** `path` refused for this caller: the same 404 as an unknown address, with nothing of the Dashboard in it. */
async function expectRefusedLikeUnknown(
  request: APIRequestContext,
  path: string,
  headers: Record<string, string> = {},
) {
  const other = unknownLike(path);
  const [refused, unknown] = await Promise.all([
    request.get(path, { headers, maxRedirects: 0 }),
    request.get(other, { headers, maxRedirects: 0 }),
  ]);
  expect(unknown.status()).toBe(404);
  expect(refused.status()).toBe(404);
  expect(comparableHeaders(refused)).toEqual(comparableHeaders(unknown));

  const body = await refused.text();
  for (const word of DASHBOARD_WORDS) expect(body, `refused ${path} mentions ${word}`).not.toContain(word);
  expect(withoutAddress(body, path.split('?')[0])).toBe(withoutAddress(await unknown.text(), other.split('?')[0]));
}

let owner: SessionCookies;
test.beforeAll(async () => {
  // Before any Dashboard request: an ordinary server would show the real Wish list.
  await assertFixtureServer();
  owner = await dashboardOwnerSession();
});

test.describe('who gets a 404', () => {
  for (const path of DASHBOARD_PATHS) {
    test(`${path} without a session is the same 404 as an unknown address`, async ({ request }) => {
      await expectRefusedLikeUnknown(request, path);
    });

    test(`${path} for a signed-in Owner not on the allowlist is the same 404`, async ({ request }) => {
      const stranger = await createTestOwner();
      try {
        await expectRefusedLikeUnknown(request, path, { cookie: cookieHeader(stranger.cookies) });
      } finally {
        await deleteTestOwner(stranger);
      }
    });

    test(`${path} on a Dedicated domain is the same 404, even with the allowlisted session`, async ({ request }) => {
      await expectRefusedLikeUnknown(request, path, { host: TREE_A_HOST, cookie: cookieHeader(owner) });
    });
  }

  test('a browser cannot open the Dashboard by sending the proxy’s switch itself, in any case of the address', async ({ request }) => {
    for (const path of ['/dashboard', '/Dashboard', '/DASHBOARD/wishlist']) {
      await expectRefusedLikeUnknown(request, path, { 'x-dashboard-open': '1' });
    }
  });

  test('the address in another case is the same 404 for a caller not allowed', async ({ request }) => {
    for (const path of ['/Dashboard', '/DASHBOARD/wishlist']) await expectRefusedLikeUnknown(request, path);
  });

  test('the pages’ own address is the same 404 as an unknown one, even for the allowlisted account', async ({ request }) => {
    const callers: Record<string, string>[] = [
      {},
      { 'x-dashboard-open': '1' },
      { cookie: cookieHeader(owner) },
      { cookie: cookieHeader(owner), 'x-dashboard-open': '1' },
      { host: TREE_A_HOST, cookie: cookieHeader(owner), 'x-dashboard-open': '1' },
    ];
    for (const path of ['/site-dashboard', '/site-dashboard/wishlist', '/Site-Dashboard/wishlist']) {
      for (const headers of callers) await expectRefusedLikeUnknown(request, path, headers);
    }
  });

  test('an unknown group is a 404 for the allowlisted account too', async ({ request }) => {
    const res = await request.get('/dashboard/no-such-group', { headers: { cookie: cookieHeader(owner) } });
    expect(res.status()).toBe(404);
  });
});

test.describe('the allowlisted account', () => {
  for (const path of [...DASHBOARD_PATHS, '/Dashboard', '/DASHBOARD/wishlist']) {
    test(`${path} answers 200, never indexed and never cached`, async ({ request }) => {
      const res = await request.get(path, { headers: { cookie: cookieHeader(owner) } });
      expect(res.status()).toBe(200);
      expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow');
      const cacheControl = res.headers()['cache-control'];
      expect(cacheControl).toContain('private');
      expect(cacheControl).toContain('no-store');
    });
  }

  test('sees every group in the sidebar', async ({ page }) => {
    await openDashboard(page, '/dashboard');
    const nav = page.getByRole('navigation', { name: '看板导航' });
    for (const group of GROUPS) await expect(nav.getByRole('link', { name: group.label, exact: true })).toBeVisible();
    // The sidebar knows where it is from the address the browser shows.
    await expect(nav.getByRole('link', { name: '概览', exact: true })).toHaveAttribute('aria-current', 'page');
    await nav.getByRole('link', { name: '健康', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/health$/);
    await expect(nav.getByRole('link', { name: '健康', exact: true })).toHaveAttribute('aria-current', 'page');
  });

  test('⌘K opens the search and jumps to a group', async ({ page }) => {
    await openDashboard(page, '/dashboard');
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = page.getByRole('dialog', { name: '搜索指标' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: '指标名称' }).fill('记录接入');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/dashboard\/events$/);
    await expect(dialog).toBeHidden();
  });

  test('⌘K: Enter right after typing goes to the first match of what was typed, before the list catches up', async ({ page }) => {
    await openDashboard(page, '/dashboard');
    for (const [typed, url] of [['记录接入', /\/dashboard\/events$/], ['指标定义', /\/dashboard\/definitions$/]] as const) {
      await page.keyboard.press('ControlOrMeta+k');
      const box = page.getByRole('dialog', { name: '搜索指标' }).getByRole('combobox', { name: '指标名称' });
      await expect(box).toBeFocused();
      // The text and Enter in the same moment: the list shown has not been filtered yet
      // (on a slow machine, or for a fast typist, it lags behind the text).
      await box.evaluate((el: HTMLInputElement, text) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      }, typed);
      await expect(page).toHaveURL(url);
    }
  });

  test('the theme switches and stays switched after a reload', async ({ page }) => {
    await openDashboard(page, '/dashboard');
    const root = page.locator(`#${DASHBOARD_ROOT_ID}`);
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: '切换主题' }).click();
    await expect(root).toHaveAttribute('data-theme', 'light');
    // The remembered theme is applied before React takes over, without a mismatch.
    const problems = watchForErrors(page);
    await page.reload();
    await expect(root).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: '切换主题' }).click();
    await expect(root).toHaveAttribute('data-theme', 'dark');
    expect(problems).toEqual([]);
  });

  test('every screen renders without a console error (no hydration mismatch)', async ({ page }) => {
    const problems = watchForErrors(page);
    await signInAs(page.context(), owner);
    for (const group of GROUPS) {
      const res = await page.goto(`/dashboard${group.slug ? `/${group.slug}` : ''}`);
      expect(res?.status(), group.label).toBe(200);
      await expect(page.getByRole('heading', { name: group.question })).toBeVisible();
    }
    expect(problems).toEqual([]);
  });

  test('the overview counts the Event names that arrived, not a fixed 0', async ({ page }) => {
    await openDashboard(page, '/dashboard');
    // The fixture has exactly one name arriving (EVENTS_ARRIVING_NAME).
    await expect(page.getByText('1 / 19', { exact: true })).toBeVisible();
    await expect(page.getByText('个事件近 7 天已接入')).toBeVisible();
  });

  test('the database capacity row shows how much of it is the Events table', async ({ page }) => {
    await openDashboard(page, '/dashboard/health');
    const row = page.getByRole('listitem').filter({ has: page.getByRole('meter', { name: '数据库' }) });
    await expect(row.getByText(`其中 Events 表 ${fmtBytes(EVENTS_BYTES)}`, { exact: true })).toBeVisible();
  });

  test('every funnel step has data', async ({ page }) => {
    await openDashboard(page, '/dashboard/funnel');
    const steps = page.getByRole('region', { name: '六步，从到达首页到礼物送到' }).getByRole('listitem');
    await expect(steps).toHaveCount(6);
    for (let i = 0; i < 6; i++) await expect(steps.nth(i).getByText('已有数据', { exact: true })).toBeVisible();
    await expect(page.getByRole('main').getByText('待接入')).toHaveCount(0);
  });

  test('one click on a metric’s name opens its definition', async ({ page }) => {
    await openDashboard(page, '/dashboard/funnel');
    const name = page.getByRole('button', { name: '注册成功' });
    await name.click();
    await expect(name).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(`#${await name.getAttribute('aria-controls')}`)).toBeVisible();
  });

  test('the Wish list screen shows every fixture row, renders cleanly and offers no export', async ({ page }) => {
    const problems = watchForErrors(page);
    await openDashboard(page, '/dashboard/wishlist');
    const people = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: '邮箱' }) });
    // The first and the last of more than 1000 rows: both pages of the read arrived.
    await expect(people.getByRole('cell', { name: WISHLIST_NEWEST.email, exact: true })).toBeVisible();
    await expect(people.getByRole('cell', { name: WISHLIST_OLDEST.email, exact: true })).toBeAttached();
    await expect(people.getByRole('row')).toHaveCount(WISHLIST_COUNT + 1);
    await expect(page.getByRole('button', { name: /导出|下载|复制|export|download|copy|csv/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /导出|下载|复制|export|download|copy|csv/i })).toHaveCount(0);
    // Hydration problems surface as console errors once the page is interactive.
    await page.getByRole('button', { name: '切换主题' }).click();
    expect(problems).toEqual([]);
  });

  test('记录接入 shows an arriving Event, a pending one, the turned-away counts and the Events table size', async ({ page }) => {
    const problems = watchForErrors(page);
    await openDashboard(page, '/dashboard/events');

    const arrivingRow = page.locator(`#event-${EVENTS_ARRIVING_NAME}`);
    await expect(arrivingRow.getByText('已接入', { exact: true })).toBeVisible();
    await expect(arrivingRow.getByText('—', { exact: true })).toHaveCount(0);

    const pendingRow = page.locator(`#event-${EVENTS_PENDING_NAME}`);
    await expect(pendingRow.getByText('待接入', { exact: true })).toBeVisible();
    await expect(pendingRow.getByText('—', { exact: true })).toBeVisible();

    await expect(page.getByText('站点繁忙')).toBeVisible();
    await expect(page.getByText('这个浏览器太频繁')).toBeVisible();
    await expect(page.getByRole('cell', { name: '7', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: '3', exact: true })).toBeVisible();

    await expect(page.getByText(fmtBytes(EVENTS_BYTES), { exact: true })).toBeVisible();
    expect(problems).toEqual([]);
  });
});

test.describe('Debug mode', () => {
  const banner = (page: Page) => page.getByRole('note', { name: '示例数据' });
  const toggle = (page: Page) => page.getByRole('link', { name: 'Debug mode', exact: true });
  const nav = (page: Page) => page.getByRole('navigation', { name: '看板导航' });

  test('the switch at the top right turns it on for the same screen and window, and off again', async ({ page }) => {
    await openDashboard(page, '/dashboard/funnel?window=today');
    await expect(banner(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('data-state', 'off');

    await toggle(page).click();
    await expect(page).toHaveURL(/\/dashboard\/funnel\?window=today&debug=1$/);
    await expect(banner(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('data-state', 'on');

    await toggle(page).click();
    await expect(page).toHaveURL(/\/dashboard\/funnel\?window=today$/);
    await expect(banner(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute('data-state', 'off');
    await expect(nav(page).getByRole('link', { name: '健康', exact: true })).toHaveAttribute('href', '/dashboard/health?window=today');
  });

  test('stays on through the sidebar, the window switch, cards, search and a reload', async ({ page }) => {
    await openDashboard(page, '/dashboard?debug=1');
    await expect(banner(page)).toBeVisible();

    // Sidebar.
    await nav(page).getByRole('link', { name: '健康', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/health\?debug=1$/);
    await expect(banner(page)).toBeVisible();

    // Window switch: both parameters.
    await page.getByRole('group', { name: '时间窗口' }).getByRole('link', { name: '上线以来' }).click();
    await expect(page).toHaveURL(/\/dashboard\/health\?window=launch&debug=1$/);
    await expect(banner(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('data-state', 'on');

    // A card's link (the overview's row into a group).
    await nav(page).getByRole('link', { name: '概览', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\?window=launch&debug=1$/);
    await page.getByRole('main').getByRole('link', { name: /谁在排队/ }).click();
    await expect(page).toHaveURL(/\/dashboard\/wishlist\?window=launch&debug=1(#.*)?$/);
    await expect(banner(page)).toBeVisible();

    // Search.
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog', { name: '搜索指标' }).getByRole('combobox', { name: '指标名称' }).fill('指标定义');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/dashboard\/definitions\?window=launch&debug=1$/);

    await page.reload();
    await expect(banner(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('data-state', 'on');
  });

  test('every screen shows the banner and the sample data, never the real snapshot, cleanly', async ({ page }) => {
    const problems = watchForErrors(page);
    const sample = await debugSnapshotFor(laDay(new Date()));
    const newest = sample.wishlist.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
    await signInAs(page.context(), owner);
    for (const group of GROUPS) {
      const res = await page.goto(`/dashboard${group.slug ? `/${group.slug}` : ''}?debug=1`);
      expect(res?.status(), group.label).toBe(200);
      await expect(page.getByRole('heading', { name: group.question })).toBeVisible();
      await expect(banner(page), group.label).toBeVisible();
      await expect(toggle(page), group.label).toHaveAttribute('data-state', 'on');
      // Nothing of the fixture (the real reading in this build) anywhere, payload included.
      const html = await page.content();
      expect(html, group.label).not.toContain('dashfixture');
      expect(html, group.label).not.toContain(WISHLIST_NEWEST.email);
    }

    await page.goto('/dashboard/wishlist?debug=1');
    const people = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: '邮箱' }) });
    await expect(people.getByRole('row')).toHaveCount(sample.wishlist.length + 1);
    await expect(people.getByRole('row').nth(1).getByRole('cell', { name: newest.email, exact: true })).toBeVisible();

    // The one capacity item over 80% in the sample is file storage.
    await page.goto('/dashboard/health?debug=1');
    await expect(page.getByRole('meter', { name: '文件存储' })).toBeVisible();
    const eventsBytes = sample.eventsSummary.state === 'ok' ? sample.eventsSummary.eventsBytes : -1;
    const database = page.getByRole('listitem').filter({ has: page.getByRole('meter', { name: '数据库' }) });
    await expect(database.getByText(`其中 Events 表 ${fmtBytes(eventsBytes)}`, { exact: true })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('works with the database unreachable, and reads nothing', async ({ page }) => {
    await signInAs(page.context(), owner);
    const database = await unreachableDatabase(page.context());
    for (const path of ['/dashboard?debug=1', '/dashboard/wishlist?debug=1', '/dashboard/health?window=today&debug=1', '/dashboard/events?debug=1']) {
      expect((await page.goto(path))?.status(), path).toBe(200);
      await expect(banner(page), path).toBeVisible();
      await expect(page.getByText('读取数据失败。'), path).toHaveCount(0);
    }
    expect(await database.reads()).toBe(0);

    // The probe works: without Debug mode the same browser cannot read.
    await page.goto('/dashboard/wishlist');
    await expect(page.getByText('读取数据失败。')).toBeVisible();
    expect(await database.reads()).toBeGreaterThan(0);
  });

  test('a browser cannot switch it on with a header of its own', async ({ request }) => {
    const res = await request.get('/dashboard/wishlist', { headers: { cookie: cookieHeader(owner), 'x-dashboard-debug': '1' } });
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain(WISHLIST_NEWEST.email);
    expect(body).not.toContain('debug.example');
  });

  test('browsing the Dashboard records no Events, in either mode', async ({ page }) => {
    const vid = await giveVisitorId(page.context());
    await signInAs(page.context(), owner);
    for (const path of ['/dashboard', '/dashboard/wishlist', '/dashboard/health?debug=1', '/dashboard/funnel?window=today&debug=1']) {
      expect((await page.goto(path))?.status(), path).toBe(200);
      await page.waitForLoadState('networkidle');
    }
    // Leaving a page is when a browser sends what it held back.
    await page.goto('about:blank');
    expect(await capturedWrites(vid)).toEqual([]);
  });
});

/**
 * The landing group from its reading function. The fixture build's hook
 * answers it with Debug mode's generator output for the same day, so the real
 * reading path must show exactly the numbers Debug mode shows (without the
 * banner), and a failing function must show its cards unreadable, never 0.
 */
test.describe('首页, from Events', () => {
  const banner = (page: Page) => page.getByRole('note', { name: '示例数据' });
  let landing: LandingResult;
  test.beforeAll(async () => {
    const sample = await debugSnapshotFor(laDay(new Date()));
    if (sample.readings.landing.state !== 'ok') throw new Error('the generator has no landing reading');
    landing = sample.readings.landing.result;
  });

  async function expectLandingNumbers(page: Page, window: WindowKey) {
    const visitors = landing.visitors[window];
    const card = page.locator('#visitors');
    await expect(card.getByText('已有数据')).toBeVisible();
    await expect(card.getByText(`${fmtInt(visitors.signed_out)}位未登录访客`)).toBeVisible();
    await expect(card.getByRole('definition').nth(0)).toHaveText(fmtInt(visitors.signed_in));
    await expect(card.getByRole('definition').nth(1)).toHaveText(fmtInt(visitors.page_views));

    const clicks = page.locator('#sign-in-clicks');
    const rows = clicks.getByRole('row');
    const { hero, footer, all } = landing.sign_in_clicks[window];
    await expect(rows.filter({ hasText: '首屏的按钮' })).toHaveText(`首屏的按钮${fmtInt(hero.people)}${fmtInt(hero.clicks)}`);
    await expect(rows.filter({ hasText: '页面底部的按钮' })).toHaveText(`页面底部的按钮${fmtInt(footer.people)}${fmtInt(footer.clicks)}`);
    await expect(rows.filter({ hasText: '合计' })).toHaveText(`合计${fmtInt(all.people)}${fmtInt(all.clicks)}`);

    const rate = landing.sign_in_rate[window];
    const rateCard = page.locator('#sign-in-rate');
    await expect(rateCard.getByText(fmtPct(rate.visitors ? rate.clicked / rate.visitors : null, 1), { exact: true })).toBeVisible();
    // The sample depends on the day: some days' window has no signed-out visitor yet.
    await expect(
      rateCard.getByText(
        rate.visitors === 0
          ? '这个窗口里还没有未登录的访客。'
          : `${fmtInt(rate.visitors)} 位未登录访客里，${fmtInt(rate.clicked)} 位点了登录。`,
      ),
    ).toBeVisible();
  }

  test('Debug mode shows the generator’s landing numbers, the trend and when recording started', async ({ page }) => {
    await openDashboard(page, '/dashboard/landing?debug=1');
    await expect(banner(page)).toBeVisible();
    await expectLandingNumbers(page, '7d');
    await expect(page.locator('#visitors').getByRole('img', { name: /每日未登录访客人数柱状图/ })).toBeVisible();

    await page.goto('/dashboard/landing?window=launch&debug=1');
    await expectLandingNumbers(page, 'launch');
    await expect(page.locator('#visitors').getByText(`上线以来（${shortDay(landing.recording_start)} 开始记录）`)).toBeVisible();

    // The trend's days before recording started are a gap marked 未记录, never zeros.
    const card = page.locator('#visitors');
    await card.getByRole('button', { name: '全年' }).click();
    await card.getByText(/查看数据表/).click();
    const row = (day: string) => card.getByRole('row').filter({ hasText: day });
    await expect(row(addDays(landing.recording_start, -1))).toHaveText(`${addDays(landing.recording_start, -1)}未记录未记录`);
    await expect(row(landing.recording_start)).not.toContainText('未记录');
  });

  test('without Debug mode the real reading path shows the same numbers, without the banner', async ({ page }) => {
    const problems = watchForErrors(page);
    for (const window of ['today', '7d', 'launch'] as const) {
      await openDashboard(page, `/dashboard/landing?window=${window}`);
      await expect(banner(page)).toHaveCount(0);
      await expectLandingNumbers(page, window);
    }
    await page.goto('/dashboard');
    const row = page.getByRole('main').getByRole('link', { name: /有人来吗/ });
    await expect(row).toContainText(`${fmtInt(landing.visitors['7d'].signed_out)}位未登录访客`);
    expect(problems).toEqual([]);
  });

  for (const [state, reason, what] of [['missing', '迁移未应用', 'not applied yet'], ['error', '读取失败', 'failing']] as const) {
    test(`a function ${what} marks only its own cards unreadable, never 0`, async ({ page }) => {
      await failingReadings(page.context(), { landing: state });
      await openDashboard(page, '/dashboard/landing');
      for (const id of ['#visitors', '#sign-in-clicks', '#sign-in-rate']) {
        const card = page.locator(id);
        await expect(card.getByText('读不到', { exact: true }), id).toBeVisible();
        await expect(card.getByText(reason === '迁移未应用' ? /迁移未应用/ : /出错了/), id).toBeVisible();
        await expect(card.getByText(/位未登录访客|^0$|%/), id).toHaveCount(0);
      }
      await expect(page.getByRole('main').getByRole('link', { name: /page_view/ })).toHaveCount(0);
      await page.goto('/dashboard');
      await expect(page.getByRole('main').getByRole('link', { name: /有人来吗/ })).toContainText(`读不到（${reason}）`);
      // The other reads are untouched.
      await page.goto('/dashboard/wishlist');
      await expect(page.getByRole('cell', { name: WISHLIST_NEWEST.email, exact: true }).first()).toBeVisible();
    });
  }
});

/**
 * The Demo tree group from its reading function, as the landing group: the
 * real reading path must show exactly the numbers Debug mode shows, and a
 * failing function must show its cards unreadable, never 0.
 */
test.describe('示例树, from Events', () => {
  const banner = (page: Page) => page.getByRole('note', { name: '示例数据' });
  const rateOf = (r: { clicked: number; visitors: number }) => fmtPct(r.visitors ? r.clicked / r.visitors : null, 1);
  let demo: DemoResult;
  test.beforeAll(async () => {
    const sample = await debugSnapshotFor(laDay(new Date()));
    if (sample.readings.demo.state !== 'ok') throw new Error('the generator has no Demo tree reading');
    demo = sample.readings.demo.result;
  });

  async function expectDemoNumbers(page: Page, window: WindowKey) {
    const visitors = demo.visitors[window];
    const card = page.locator('#visitors');
    await expect(card.getByText('已有数据')).toBeVisible();
    await expect(card.getByText(`${fmtInt(visitors.all)}位示例树访客`)).toBeVisible();
    await expect(card.getByRole('definition').nth(0)).toHaveText(fmtInt(visitors.from_landing));
    await expect(card.getByRole('definition').nth(1)).toHaveText(fmtInt(visitors.other));

    const rows = page.locator('#make-own-clicks').getByRole('row');
    const row = (name: string) => rows.filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    const { demo: onDemo, not_found, deleted } = demo.make_own_clicks[window];
    await expect(row('示例树')).toHaveText(`示例树${fmtInt(onDemo.people)}${fmtInt(onDemo.clicks)}`);
    await expect(row('找不到的树页面')).toHaveText(`找不到的树页面${fmtInt(not_found.people)}${fmtInt(not_found.clicks)}`);
    await expect(row('已删除的树页面')).toHaveText(`已删除的树页面${fmtInt(deleted.people)}${fmtInt(deleted.clicks)}`);

    const rate = demo.make_own_rate[window];
    const rateCard = page.locator('#make-own-rate');
    await expect(rateCard.getByText(rateOf(rate), { exact: true })).toBeVisible();
    if (rate.visitors > 0) {
      await expect(rateCard.getByText(`${fmtInt(rate.visitors)} 位示例树访客里，${fmtInt(rate.clicked)} 位点了"做一棵自己的树"。`)).toBeVisible();
    }

    const toDemo = demo.landing_to_demo_rate[window];
    const toDemoCard = page.locator('#from-landing');
    await expect(toDemoCard.getByText(rateOf(toDemo), { exact: true })).toBeVisible();
    if (toDemo.visitors > 0) {
      await expect(toDemoCard.getByText(`${fmtInt(toDemo.visitors)} 位首页未登录访客里，${fmtInt(toDemo.clicked)} 位点了去示例树的链接。`)).toBeVisible();
    }
  }

  test('Debug mode shows the generator’s Demo tree numbers, the trend and when recording started', async ({ page }) => {
    await openDashboard(page, '/dashboard/demo?debug=1');
    await expect(banner(page)).toBeVisible();
    await expectDemoNumbers(page, '7d');
    await expect(page.locator('#visitors').getByRole('img', { name: /每日示例树访客人数柱状图/ })).toBeVisible();

    await page.goto('/dashboard/demo?window=launch&debug=1');
    await expectDemoNumbers(page, 'launch');
    await expect(page.locator('#visitors').getByText(`上线以来（${shortDay(demo.recording_start)} 开始记录）`)).toBeVisible();
  });

  test('without Debug mode the real reading path shows the same numbers, without the banner', async ({ page }) => {
    const problems = watchForErrors(page);
    for (const window of ['today', '7d', 'launch'] as const) {
      await openDashboard(page, `/dashboard/demo?window=${window}`);
      await expect(banner(page)).toHaveCount(0);
      await expectDemoNumbers(page, window);
    }
    await page.goto('/dashboard');
    const row = page.getByRole('main').getByRole('link', { name: /示例树被看到了吗/ });
    await expect(row).toContainText(`${fmtInt(demo.visitors['7d'].all)}位示例树访客`);
    await expect(row).toContainText(`点击率 ${rateOf(demo.make_own_rate['7d'])}`);
    expect(problems).toEqual([]);
  });

  for (const [state, reason, what] of [['missing', '迁移未应用', 'not applied yet'], ['error', '读取失败', 'failing']] as const) {
    test(`a function ${what} marks only its own cards unreadable, never 0`, async ({ page }) => {
      await failingReadings(page.context(), { demo: state });
      await openDashboard(page, '/dashboard/demo');
      for (const id of ['#visitors', '#make-own-clicks', '#make-own-rate', '#from-landing']) {
        const card = page.locator(id);
        await expect(card.getByText('读不到', { exact: true }), id).toBeVisible();
        await expect(card.getByText(reason === '迁移未应用' ? /迁移未应用/ : /出错了/), id).toBeVisible();
        await expect(card.getByText(/位示例树访客|^0$|%/), id).toHaveCount(0);
      }
      await page.goto('/dashboard');
      await expect(page.getByRole('main').getByRole('link', { name: /示例树被看到了吗/ })).toContainText(`读不到（${reason}）`);
      // The landing group's function is untouched.
      await page.goto('/dashboard/landing');
      await expect(page.locator('#visitors').getByText('位未登录访客')).toBeVisible();
    });
  }
});

/**
 * The health group's Event-based numbers, from `dashboard_health()`, the same
 * way: Debug mode and the real reading path (answered by the generator) show
 * the same numbers, the sample's daily job is yellow (its last clean-up
 * failed), and a failing function marks only these cards unreadable.
 */
test.describe('健康, from Events', () => {
  const banner = (page: Page) => page.getByRole('note', { name: '示例数据' });
  const EVENT_CARDS = ['#sign-in-success', '#wishlist-refusals', '#daily-job', '#upload-failures', '#server-errors'];
  let health: HealthResult;
  test.beforeAll(async () => {
    const sample = await debugSnapshotFor(laDay(new Date()));
    if (sample.readings.health.state !== 'ok') throw new Error('the generator has no health reading');
    health = sample.readings.health.result;
  });

  async function expectHealthNumbers(page: Page, window: WindowKey) {
    const main = page.getByRole('main');
    for (const id of EVENT_CARDS) await expect(page.locator(id).getByText('已有数据'), id).toBeVisible();
    await expect(main.getByText('待接入', { exact: true })).toHaveCount(0);

    const signIn = health.sign_in[window];
    const settled = signIn.clicked - signIn.in_progress;
    const signInCard = page.locator('#sign-in-success');
    await expect(signInCard.getByText(fmtPct(settled ? signIn.succeeded / settled : null, 1), { exact: true })).toBeVisible();
    const signInStats = signInCard.getByRole('definition');
    await expect(signInStats).toHaveText([signIn.clicked, signIn.succeeded, settled - signIn.succeeded, signIn.in_progress, signIn.failed].map(fmtInt));

    const wishlist = health.wishlist[window];
    const wishlistCard = page.locator('#wishlist-refusals');
    await expect(wishlistCard.getByText(`${fmtInt(wishlist.busy + wishlist.full)}次被挡在门外`)).toBeVisible();
    await expect(wishlistCard.getByText(`表单打开了 ${fmtInt(wishlist.opens)} 次。`, { exact: false })).toBeVisible();
    await expect(wishlistCard.getByRole('row').filter({ hasText: '繁忙' })).toHaveText(`繁忙（被挡）${fmtInt(wishlist.busy)}`);
    await expect(wishlistCard.getByRole('row').filter({ hasText: '失败' })).toHaveText(`失败${fmtInt(wishlist.failed)}`);

    const uploads = health.photo_uploads[window];
    const uploadsCard = page.locator('#upload-failures');
    await expect(uploadsCard.getByText(fmtPct(uploads.attempts ? uploads.failed / uploads.attempts : null, 1), { exact: true })).toBeVisible();
    await expect(uploadsCard.getByRole('row')).toHaveCount(uploads.failures.length === 0 ? 0 : uploads.failures.length + 1);
    if (uploads.failures.length > 0) {
      const top = uploads.failures[0];
      await expect(uploadsCard.getByRole('row').nth(1)).toContainText(`${top.error ?? '（没有错误码）'}${fmtInt(top.count)}`);
    }

    const errors = health.server_errors[window];
    const errorsCard = page.locator('#server-errors');
    for (const [label, count] of [['首页/', errors['/']], ['树的页面/t/[slug]', errors['/t/[slug]']], ['其他路由', errors.other], ['合计', errors.all]] as const) {
      await expect(errorsCard.getByRole('row').filter({ hasText: label.replace(/\/.*/, '') })).toHaveText(`${label}${fmtInt(count)}`);
    }
  }

  async function expectDailyJobYellow(page: Page) {
    const card = page.locator('#daily-job');
    await expect(card.getByText('当前', { exact: true })).toBeVisible();
    // The card's mark, and the clean-up part's: yellow; the wake-up is fine.
    await expect(card.getByText('留意', { exact: true })).toHaveCount(2);
    await expect(card.getByText('需处理', { exact: true })).toHaveCount(0);
    await expect(card.getByRole('listitem').filter({ hasText: '唤醒' })).toContainText('正常');
    await expect(card.getByRole('listitem').filter({ hasText: '清理' })).toContainText(`失败 ${fmtInt(health.daily_job.last_purge_failed!)} 棵`);
  }

  test('Debug mode shows the generator’s health numbers, the yellow daily job and the errors trend', async ({ page }) => {
    await openDashboard(page, '/dashboard/health?debug=1');
    await expect(banner(page)).toBeVisible();
    await expectHealthNumbers(page, '7d');
    await expectDailyJobYellow(page);
    await expect(page.locator('#server-errors').getByRole('img', { name: /每日服务端错误/ })).toBeVisible();

    await page.goto('/dashboard/health?window=launch&debug=1');
    await expectHealthNumbers(page, 'launch');
    await expect(page.locator('#sign-in-success').getByText(`上线以来（${shortDay(health.recording_start)} 开始记录）`)).toBeVisible();
  });

  test('without Debug mode the real reading path shows the same numbers, without the banner, and the overview flags the job', async ({ page }) => {
    const problems = watchForErrors(page);
    for (const window of ['today', '7d', 'launch'] as const) {
      await openDashboard(page, `/dashboard/health?window=${window}`);
      await expect(banner(page)).toHaveCount(0);
      await expectHealthNumbers(page, window);
    }
    await expectDailyJobYellow(page);
    await page.goto('/dashboard');
    const attention = page.getByRole('region', { name: '需要你看一眼' });
    await expect(attention.getByRole('row').filter({ hasText: '每日定时任务：清理' })).toContainText('留意');
    expect(problems).toEqual([]);
  });

  for (const [state, reason, what] of [['missing', '迁移未应用', 'not applied yet'], ['error', '读取失败', 'failing']] as const) {
    test(`a health function ${what} marks only its own cards unreadable, never 0`, async ({ page }) => {
      await failingReadings(page.context(), { health: state });
      await openDashboard(page, '/dashboard/health');
      for (const id of EVENT_CARDS) {
        const card = page.locator(id);
        await expect(card.getByText('读不到', { exact: true }), id).toBeVisible();
        await expect(card.getByText(reason === '迁移未应用' ? /迁移未应用/ : /出错了/), id).toBeVisible();
        await expect(card.getByText(/%|^0$/), id).toHaveCount(0);
      }
      await expect(page.locator('#daily-job').getByText('留意', { exact: true })).toHaveCount(0);
      // Capacity is read from the tables and stays.
      await expect(page.getByRole('meter', { name: '数据库' })).toBeVisible();
      // The landing function still answers.
      await page.goto('/dashboard/landing');
      await expect(page.locator('#visitors').getByText('已有数据')).toBeVisible();
      await expect(page.locator('#visitors').getByText('读不到', { exact: true })).toHaveCount(0);
    });
  }
});

/**
 * The growth group's 3D scene, PIN, delete and returning-Owner numbers, from
 * their reading function: the same check as the landing group's, Debug mode
 * against the real reading path fed by the generator.
 */
test.describe('增长 (3D, PIN, deletes, returning Owners), from Events', () => {
  const banner = (page: Page) => page.getByRole('note', { name: '示例数据' });
  const ids = ['#scene-failures', '#pin-friction', '#deletions', '#returning-owners'];
  let growth: GrowthMoreResult;
  test.beforeAll(async () => {
    const sample = await debugSnapshotFor(laDay(new Date()));
    if (sample.readings.growth_more.state !== 'ok') throw new Error('the generator has no growth reading');
    growth = sample.readings.growth_more.result;
  });

  async function expectGrowthNumbers(page: Page, window: WindowKey) {
    for (const id of ids) await expect(page.locator(id).getByText('已有数据'), id).toBeVisible();

    const { all, by_page } = growth.scene[window];
    const scene = page.locator('#scene-failures');
    const failed = all.unsupported + all.not_ready;
    // The headline, not a table cell of the same value.
    await expect(scene.getByRole('paragraph').first()).toHaveText(fmtPct(all.starts ? failed / all.starts : null, 1));
    await expect(
      scene.getByText(
        all.starts === 0
          ? '这个窗口里还没有 3D 场景开始加载。'
          : `${fmtInt(all.starts)} 次开始加载里，${fmtInt(all.unsupported)} 次不支持 WebGL，${fmtInt(all.not_ready)} 次 15 秒内没出图。`,
      ),
    ).toBeVisible();
    await expect(scene.getByRole('definition').nth(0)).toHaveText(fmtMs(all.p50_ms));
    await expect(scene.getByRole('definition').nth(1)).toHaveText(fmtMs(all.p90_ms));
    const started = Object.values(by_page).flatMap((devices) => Object.values(devices)).filter((r) => r.starts > 0);
    // No table at all (no header row) on a day whose window has no scene start.
    await expect(scene.getByRole('row')).toHaveCount(started.length === 0 ? 0 : started.length + 1);
    const ld = by_page.landing.desktop;
    if (ld.starts > 0) {
      await expect(scene.getByRole('row').filter({ hasText: '首页' }).filter({ hasText: '电脑' })).toHaveText(
        `首页电脑${fmtInt(ld.starts)}${fmtInt(ld.unsupported)}${fmtInt(ld.not_ready)}${fmtInt(ld.no_result)}` +
          `${fmtPct((ld.unsupported + ld.not_ready) / ld.starts, 1)}${fmtMs(ld.p50_ms)}${fmtMs(ld.p90_ms)}`,
      );
    }

    const pin = growth.pin[window];
    const pinCard = page.locator('#pin-friction');
    await expect(pinCard.getByText(fmtPct(pin.shown ? pin.ok / pin.shown : null, 1), { exact: true })).toBeVisible();
    await expect(
      pinCard.getByText(
        pin.shown === 0
          ? '这个窗口里还没有人看到 PIN 页。'
          : `${fmtInt(pin.shown)} 组看到了 PIN 页，${fmtInt(pin.ok)} 组输对了，${fmtInt(pin.locked)} 组触发了锁定。`,
      ),
    ).toBeVisible();
    await expect(pinCard.getByRole('definition')).toHaveText(`${fmtInt(growth.pin_locked_now)}棵（当前）`);

    const d = growth.deletions[window];
    await expect(page.locator('#deletions').getByRole('definition')).toHaveText([d.soft, d.permanent, d.purge, d.restored].map(fmtInt));

    const back = growth.returning_owners[window];
    const backCard = page.locator('#returning-owners');
    await expect(backCard.getByText(fmtPct(back.eligible ? back.returned / back.eligible : null, 1), { exact: true })).toBeVisible();
  }

  test('Debug mode shows the generator’s numbers and when recording started', async ({ page }) => {
    await openDashboard(page, '/dashboard/growth?debug=1');
    await expect(banner(page)).toBeVisible();
    await expectGrowthNumbers(page, '7d');
    await page.goto('/dashboard/growth?window=launch&debug=1');
    await expectGrowthNumbers(page, 'launch');
    await expect(page.locator('#pin-friction').getByText(`上线以来（${shortDay(growth.recording_start)} 开始记录）`)).toBeVisible();
  });

  test('without Debug mode the real reading path shows the same numbers, without the banner', async ({ page }) => {
    const problems = watchForErrors(page);
    for (const window of ['today', '7d', 'launch'] as const) {
      await openDashboard(page, `/dashboard/growth?window=${window}`);
      await expect(banner(page)).toHaveCount(0);
      await expectGrowthNumbers(page, window);
    }
    expect(problems).toEqual([]);
  });

  for (const [state, reason, what] of [['missing', '迁移未应用', 'not applied yet'], ['error', '读取失败', 'failing']] as const) {
    test(`a function ${what} marks only its own cards unreadable, never 0`, async ({ page }) => {
      await failingReadings(page.context(), { growth_more: state });
      await openDashboard(page, '/dashboard/growth');
      for (const id of ids) {
        const card = page.locator(id);
        await expect(card.getByText('读不到', { exact: true }), id).toBeVisible();
        await expect(card.getByText(reason === '迁移未应用' ? /迁移未应用/ : /出错了/), id).toBeVisible();
        await expect(card.getByText(/%|^0$/), id).toHaveCount(0);
      }
      // The table-backed cards beside them are untouched.
      await expect(page.locator('#ceilings').getByText('读不到', { exact: true })).toHaveCount(0);
    });
  }
});

/**
 * The north star from its reading function, on the growth screen and the
 * overview: Debug mode shows the generator's numbers, the real reading path
 * (answered by the hook with the same output) shows the same without the
 * banner, and a failing function shows its cards unreadable, never 0.
 */
test.describe('被送达的树, from Events', () => {
  const banner = (page: Page) => page.getByRole('note', { name: '示例数据' });
  const northStar = (page: Page) => page.locator('section[aria-labelledby="north-star-title"]');
  let delivered: DeliveredResult;
  test.beforeAll(async () => {
    const sample = await debugSnapshotFor(laDay(new Date()));
    if (sample.readings.delivered.state !== 'ok') throw new Error('the generator has no Delivered trees reading');
    delivered = sample.readings.delivered.result;
  });
  const median = (m: number | null) => (m === null ? '—' : Number.isInteger(m) ? fmtInt(m) : m.toFixed(1));
  const rate72 = (w: WindowKey) => {
    const { trees, delivered: within } = delivered.within_72h[w];
    return fmtPct(trees ? within / trees : null);
  };

  async function expectDeliveredNumbers(page: Page, window: WindowKey) {
    const card = page.locator('#delivered-trees');
    await expect(card.getByText('已有数据')).toBeVisible();
    await expect(card.getByText(`${fmtInt(delivered.delivered[window])}棵新送达`)).toBeVisible();
    const stats = card.getByRole('definition');
    await expect(stats.nth(0)).toHaveText(fmtInt(delivered.delivered.today));
    await expect(stats.nth(1)).toHaveText(fmtInt(delivered.delivered.launch));
    await expect(stats.nth(2)).toHaveText(rate72(window));
    const { trees, delivered: within } = delivered.within_72h[window];
    await expect(card.getByText(trees ? `${fmtInt(trees)} 棵已满 72 小时的树里，${fmtInt(within)} 棵在 72 小时内被送达。` : /还没有一棵满 72 小时/)).toBeVisible();
    await expect(card.getByText(/从没登录过的浏览器.*专属域名/)).toBeVisible();

    const visitors = page.locator('#visitors-per-tree');
    await expect(visitors.getByText('已有数据')).toBeVisible();
    const per = delivered.visitors_per_tree[window];
    await expect(visitors.getByRole('definition').nth(0)).toHaveText(median(per.median));
    await expect(visitors.getByText(per.trees ? `${fmtInt(per.trees)} 棵送达的树` : '这个窗口里还没有新送达的树。')).toBeVisible();
    const { copied, unseen } = delivered.unseen_after_copy;
    await expect(visitors.getByRole('definition').nth(1)).toHaveText(fmtInt(unseen));
    await expect(visitors.getByText(`复制链接满 48 小时的 ${fmtInt(copied)} 棵树里（当前）`)).toBeVisible();
  }

  test('Debug mode shows the generator’s north star on the growth screen and the overview', async ({ page }) => {
    await openDashboard(page, '/dashboard/growth?debug=1');
    await expect(banner(page)).toBeVisible();
    await expectDeliveredNumbers(page, '7d');
    await expect(page.locator('#delivered-trees').getByRole('img', { name: /每日新送达的树棵数柱状图/ })).toBeVisible();

    await page.goto('/dashboard/growth?window=launch&debug=1');
    await expectDeliveredNumbers(page, 'launch');
    await expect(page.locator('#delivered-trees').getByText(`上线以来（${shortDay(delivered.recording_start)} 开始记录）`)).toBeVisible();

    await page.goto('/dashboard?debug=1');
    await expect(northStar(page).getByText('已有数据')).toBeVisible();
    await expect(northStar(page).getByText(`${fmtInt(delivered.delivered['7d'])}棵新送达`)).toBeVisible();
  });

  test('without Debug mode the real reading path shows the same numbers, without the banner', async ({ page }) => {
    const problems = watchForErrors(page);
    for (const window of ['today', '7d', 'launch'] as const) {
      await openDashboard(page, `/dashboard/growth?window=${window}`);
      await expect(banner(page)).toHaveCount(0);
      await expectDeliveredNumbers(page, window);
    }
    await page.goto('/dashboard');
    const star = northStar(page);
    await expect(star.getByText(`${fmtInt(delivered.delivered['7d'])}棵新送达`)).toBeVisible();
    await expect(star.getByRole('definition').nth(0)).toHaveText(fmtInt(delivered.delivered.today));
    await expect(star.getByRole('definition').nth(1)).toHaveText(fmtInt(delivered.delivered.launch));
    await expect(star.getByRole('definition').nth(2)).toHaveText(rate72('7d'));
    expect(problems).toEqual([]);
  });

  for (const [state, reason] of [['missing', '迁移未应用'], ['error', '读取失败']] as const) {
    test(`a function ${state === 'missing' ? 'not applied yet' : 'failing'} marks only its own cards unreadable, never 0`, async ({ page }) => {
      await failingReadings(page.context(), { delivered: state });
      await openDashboard(page, '/dashboard/growth');
      for (const id of ['#delivered-trees', '#visitors-per-tree']) {
        const card = page.locator(id);
        await expect(card.getByText('读不到', { exact: true }), id).toBeVisible();
        await expect(card.getByText(reason === '迁移未应用' ? /迁移未应用/ : /出错了/), id).toBeVisible();
        await expect(card.getByText(/棵新送达|^0$|%/), id).toHaveCount(0);
      }
      // The table-backed cards beside them are untouched.
      await expect(page.locator('#empty-trees').getByText('读不到', { exact: true })).toHaveCount(0);
      await page.goto('/dashboard');
      await expect(northStar(page).getByText('读不到', { exact: true })).toBeVisible();
      await expect(northStar(page).getByText(reason === '迁移未应用' ? /迁移未应用/ : /出错了/)).toBeVisible();
      await expect(northStar(page).getByText(/棵新送达/)).toHaveCount(0);
    });
  }
});

/**
 * The funnel from its reading function, as the other groups: the real
 * reading path must show exactly the numbers Debug mode shows, and a failing
 * function must show every step unreadable, never 0.
 */
test.describe('新树主转化, from Events', () => {
  const banner = (page: Page) => page.getByRole('note', { name: '示例数据' });
  const ANCHORS = ['arrived', 'clicked-sign-in', 'signed-up', 'first-tree', 'first-photo', 'delivered'];
  const STEPS = ['clicked_sign_in', 'signed_up', 'first_tree', 'first_photo', 'delivered'] as const;
  let funnel: FunnelResult;
  test.beforeAll(async () => {
    const sample = await debugSnapshotFor(laDay(new Date()));
    if (sample.readings.funnel.state !== 'ok') throw new Error('the generator has no funnel reading');
    funnel = sample.readings.funnel.result;
  });
  const people = (path: FunnelPath) => [path.arrived, ...STEPS.map((k) => path[k].people)];

  async function expectFunnelNumbers(page: Page, window: WindowKey) {
    const all = funnel.steps[window].all;
    const counts = people(all);
    for (const [i, anchor] of ANCHORS.entries()) {
      const cells = page.locator(`#${anchor} > span`);
      await expect(cells.nth(2).getByText('已有数据'), anchor).toBeVisible();
      await expect(cells.nth(3), anchor).toHaveText(fmtInt(counts[i]));
      if (i === 0) continue;
      const step = all[STEPS[i - 1]];
      await expect(cells.nth(4), anchor).toHaveText(fmtPct(counts[i - 1] ? counts[i] / counts[i - 1] : null));
      await expect(cells.nth(5), anchor).toHaveText(fmtHours(step.median_seconds === null ? null : step.median_seconds / 3600));
    }

    const paths = page.getByRole('region', { name: '两条入口' }).getByRole('row');
    for (const [label, key] of [['直接到首页', 'straight'], ['经示例树', 'via_demo']] as const) {
      const n = people(funnel.steps[window][key]);
      await expect(paths.filter({ hasText: label })).toHaveText(`${label}${n.map(fmtInt).join('')}${fmtPct(n[0] ? n[5] / n[0] : null, 1)}`);
    }

    const copied = funnel.copied_link[window];
    const tile = page.locator('section[aria-labelledby="copied-link-title"]');
    await expect(tile.getByText(fmtPct(copied.first_trees ? copied.copied / copied.first_trees : null), { exact: true })).toBeVisible();
    if (copied.first_trees) await expect(tile.getByText(`${fmtInt(copied.first_trees)} 棵第一棵树里，${fmtInt(copied.copied)} 棵`)).toBeVisible();

    const cohorts = funnel.cohorts[window];
    const table = page.getByRole('region', { name: '按到达日' });
    // The sample depends on the day: some days' window has no arrival yet, and then no table.
    await expect(table.getByText(/没有新到达首页的访客。$/)).toHaveCount(cohorts.length === 0 ? 1 : 0);
    await expect(table.getByRole('row')).toHaveCount(cohorts.length === 0 ? 0 : cohorts.length + 1);
    await expect(table.getByText('进行中', { exact: true })).toHaveCount(cohorts.filter((c) => c.in_progress).length);
    await expect(table.getByText('已满 7 天', { exact: true })).toHaveCount(cohorts.filter((c) => !c.in_progress).length);
    if (cohorts.length === 0) return;
    const newest = cohorts[cohorts.length - 1];
    const counted = [newest.arrived, ...STEPS.map((k) => newest[k])].map(fmtInt).join('');
    await expect(table.getByRole('row').nth(1)).toHaveText(`${newest.day}${counted}${newest.in_progress ? '进行中' : '已满 7 天'}`);
  }

  test('Debug mode shows the generator’s funnel, both paths, each group’s status and when recording started', async ({ page }) => {
    await openDashboard(page, '/dashboard/funnel?debug=1');
    await expect(banner(page)).toBeVisible();
    await expectFunnelNumbers(page, '7d');

    await page.goto('/dashboard/funnel?window=launch&debug=1');
    await expectFunnelNumbers(page, 'launch');
    await expect(page.getByText(`按到达日 · 上线以来（${shortDay(funnel.recording_start)} 开始记录）`)).toBeVisible();
  });

  test('without Debug mode the real reading path shows the same numbers, without the banner', async ({ page }) => {
    const problems = watchForErrors(page);
    for (const window of ['today', '7d', 'launch'] as const) {
      await openDashboard(page, `/dashboard/funnel?window=${window}`);
      await expect(banner(page)).toHaveCount(0);
      await expectFunnelNumbers(page, window);
    }
    await page.goto('/dashboard');
    const { arrived, signed_up: signedUp } = funnel.steps['7d'].all;
    const row = page.getByRole('main').getByRole('link', { name: /新访客在哪一步掉了/ });
    await expect(row).toContainText(`${fmtInt(arrived)}人到达首页（近 7 天）· 注册 ${fmtPct(arrived ? signedUp.people / arrived : null, 1)}`);
    expect(problems).toEqual([]);
  });

  for (const [state, reason, what] of [['missing', '迁移未应用', 'not applied yet'], ['error', '读取失败', 'failing']] as const) {
    test(`a function ${what} marks every step unreadable, never 0`, async ({ page }) => {
      await failingReadings(page.context(), { funnel: state });
      await openDashboard(page, '/dashboard/funnel');
      const steps = page.getByRole('region', { name: '六步，从到达首页到礼物送到' });
      await expect(steps.getByText('读不到', { exact: true })).toBeVisible();
      await expect(steps.getByText(reason === '迁移未应用' ? /迁移未应用/ : /出错了/)).toBeVisible();
      for (const anchor of ANCHORS) await expect(page.locator(`#${anchor} > span`).nth(3), anchor).toHaveText('—');
      await expect(page.getByRole('region', { name: '按到达日' })).toHaveCount(0);
      await page.goto('/dashboard');
      await expect(page.getByRole('main').getByRole('link', { name: /新访客在哪一步掉了/ })).toContainText(`读不到（${reason}）`);
    });
  }
});

test('on a phone the groups sit in a drawer', { tag: '@iphone' }, async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the drawer is the phone layout');
  await openDashboard(page, '/dashboard');
  const nav = page.getByRole('navigation', { name: '看板导航' });
  await expect(nav).toBeHidden();
  await page.getByRole('button', { name: '打开导航' }).click();
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: '等候名单', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/wishlist$/);
  await expect(page.getByRole('cell', { name: WISHLIST_NEWEST.email, exact: true }).first()).toBeVisible();
});

async function openDashboard(page: Page, path: string) {
  await signInAs(page.context(), owner);
  const res = await page.goto(path);
  expect(res?.status()).toBe(200);
}

/** Console errors and uncaught page errors, collected as they happen. */
function watchForErrors(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  return problems;
}
