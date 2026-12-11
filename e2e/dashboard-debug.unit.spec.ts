import { expect, test } from '@playwright/test';
import { computeView } from '../src/dashboard/metrics';
import type { DashboardSnapshot } from '../src/dashboard/types';
import { debugSnapshotFor } from './support/dashboard';

/**
 * Debug mode's sample data, from the generator itself: the fixture build
 * answers it for any LA day through a test-only route (the generator is
 * server-only). The numbers on screen are checked in e2e/dashboard.spec.ts.
 */

/** Noon in Los Angeles on a winter day (PST, UTC−8). */
const noon = (day: string) => new Date(`${day}T20:00:00Z`);
const view = (snapshot: DashboardSnapshot, day: string) =>
  computeView(snapshot, '7d', noon(day), { internalIds: [], projectRef: null });

test('the same LA day gives the same data, another day other data', async () => {
  const [a, b, other] = await Promise.all([
    debugSnapshotFor('2026-12-10'),
    debugSnapshotFor('2026-12-10'),
    debugSnapshotFor('2026-12-11'),
  ]);
  expect(a).toEqual(b);
  expect(other).not.toEqual(a);
});

test('every person is obviously made up, on the reserved debug.example domain', async () => {
  const snapshot = await debugSnapshotFor('2026-12-10');
  expect(snapshot.wishlist.length).toBeGreaterThan(100);
  for (const row of snapshot.wishlist) {
    expect(row.email).toMatch(/^[a-z]+-\d{4}@debug\.example$/);
    expect(`${row.firstName} ${row.lastName}`).toMatch(/^(Sample|Fake|Mock|Pretend) Person \d{4}$/);
  }
  expect(snapshot.users.length).toBeGreaterThan(50);
  for (const user of snapshot.users) expect(user.email).toMatch(/@debug\.example$/);
});

test('nothing happens after the LA day it was made for', async () => {
  const snapshot = await debugSnapshotFor('2026-12-10');
  // 2026-12-11 00:00 in Los Angeles.
  const end = Date.parse('2026-12-11T08:00:00Z');
  const times = [
    ...snapshot.wishlist.map((r) => r.createdAt),
    ...snapshot.trees.flatMap((t) => [t.createdAt, t.deletedAt, t.purgeClaimedAt]),
  ].filter((t): t is string => t !== null);
  for (const t of times) expect(Date.parse(t)).toBeLessThan(end);
});

test('a year of Wish list joins peaks in December and has some empty days', async () => {
  for (const day of ['2026-12-10', '2027-02-14']) {
    const { daily } = view(await debugSnapshotFor(day), day).wishlist;
    expect(daily).toHaveLength(365);
    const busiest = daily.reduce((a, b) => (b.count > a.count ? b : a));
    expect(busiest.day.slice(5, 7), `${day}: busiest day ${busiest.day}`).toBe('12');
    const empty = daily.filter((d) => d.count === 0).length;
    expect(empty, `${day}: empty days`).toBeGreaterThanOrEqual(5);
    expect(empty, `${day}: empty days`).toBeLessThan(60);
  }
});

test('exactly one capacity item is over 80%, none at its limit', async () => {
  for (const day of ['2026-12-10', '2027-02-14']) {
    const { capacity } = view(await debugSnapshotFor(day), day).health;
    expect(capacity.filter((c) => c.status === 'warn').map((c) => c.key), day).toHaveLength(1);
    expect(capacity.filter((c) => c.status === 'alert'), day).toEqual([]);
  }
});

test('the screens that already have data have plenty to show', async () => {
  const day = '2026-12-10';
  const v = view(await debugSnapshotFor(day), day);
  expect(v.health.emptyTrees.eligible).toBeGreaterThan(20);
  expect(v.health.emptyTrees.empty).toBeGreaterThan(0);
  expect(v.health.ceilings.treesAtPhotoLimit).toBeGreaterThan(0);
  expect(v.health.ceilings.ownersAtTreeLimit).toBeGreaterThan(0);
  // Every Event name is arriving, some were turned away.
  expect(v.events.perName.every((e) => e.arriving)).toBe(true);
  expect(v.events.turnedAway.length).toBeGreaterThan(0);
  expect(v.events.eventsBytes).toBeGreaterThan(0);
});

test('the landing sample reads like the database would answer it', async () => {
  const day = '2026-12-10';
  const { readings } = await debugSnapshotFor(day);
  if (readings.landing.state !== 'ok') throw new Error('no landing reading');
  const landing = readings.landing.result;
  // Recording started 300 days ago, inside the 365-day trend.
  expect(landing.recording_start).toBe('2026-02-13');
  expect(landing.visitors_daily).toHaveLength(365);
  expect(landing.visitors_daily[0].day).toBe('2025-12-11');
  expect(landing.visitors_daily.at(-1)?.day).toBe(day);
  const { today, '7d': week, launch } = landing.visitors;
  expect(today.signed_out).toBeLessThanOrEqual(week.signed_out);
  expect(week.signed_out).toBeLessThanOrEqual(launch.signed_out);
  expect(week.signed_out).toBeGreaterThan(50);
  for (const w of ['today', '7d', 'launch'] as const) {
    const rate = landing.sign_in_rate[w];
    expect(rate.visitors, w).toBe(landing.visitors[w].signed_out);
    expect(rate.clicked, w).toBeLessThanOrEqual(rate.visitors);
    const { hero, footer, all } = landing.sign_in_clicks[w];
    expect(all.clicks, w).toBe(hero.clicks + footer.clicks);
    expect(all.people, w).toBeLessThanOrEqual(hero.people + footer.people);
  }
  // A busy December, and a few days with no one at all.
  const busiest = landing.visitors_daily.reduce((a, b) => ((b.count ?? 0) > (a.count ?? 0) ? b : a));
  expect(busiest.day.slice(5, 7)).toBe('12');
  expect(landing.visitors_daily.filter((d) => d.count === 0).length).toBeGreaterThanOrEqual(3);
});

test('every Event trend draws the not-recorded gap: null before recording started, a count from it on', async () => {
  for (const [day, start] of [['2026-12-10', '2026-02-13'], ['2027-02-14', '2026-04-20']] as const) {
    const { readings } = await debugSnapshotFor(day);
    if (readings.landing.state !== 'ok' || readings.demo.state !== 'ok' || readings.health.state !== 'ok' || readings.delivered.state !== 'ok') {
      throw new Error('a reading is missing');
    }
    const trends = {
      landing: readings.landing.result.visitors_daily,
      demo: readings.demo.result.visitors_daily,
      'server errors': readings.health.result.server_errors_daily,
      delivered: readings.delivered.result.delivered_daily,
    };
    for (const [name, daily] of Object.entries(trends)) {
      expect(daily, `${day} ${name}`).toHaveLength(365);
      // 365 days ending today, recording from 300 days ago: the first 64 are not recorded.
      expect(daily.filter((d) => d.day < start).map((d) => d.count), `${day} ${name}`).toEqual(Array(64).fill(null));
      expect(daily.filter((d) => d.day >= start).every((d) => typeof d.count === 'number'), `${day} ${name}`).toBe(true);
    }
    // 上线以来 starts there on every Event screen.
    for (const reading of [readings.landing, readings.demo, readings.health, readings.growth_more, readings.delivered, readings.funnel]) {
      if (reading.state !== 'ok') throw new Error('a reading is missing');
      expect(reading.result.recording_start, day).toBe(start);
    }
  }
});

test('the Demo tree sample reads like the database would answer it, on the landing sample’s visitors', async () => {
  const day = '2026-12-10';
  const { readings } = await debugSnapshotFor(day);
  if (readings.demo.state !== 'ok' || readings.landing.state !== 'ok') throw new Error('no Demo tree or landing reading');
  const demo = readings.demo.result;
  const landing = readings.landing.result;
  // Every screen agrees on when recording started.
  expect(demo.recording_start).toBe(landing.recording_start);
  expect(demo.visitors_daily).toHaveLength(365);
  expect(demo.visitors_daily[0].day).toBe('2025-12-11');
  expect(demo.visitors_daily.at(-1)?.day).toBe(day);
  expect(demo.visitors['7d'].all).toBeGreaterThan(20);
  for (const w of ['today', '7d', 'launch'] as const) {
    const { from_landing, other, all } = demo.visitors[w];
    expect(from_landing + other, w).toBe(all);
    const rate = demo.make_own_rate[w];
    expect(rate.visitors, w).toBe(all);
    expect(rate.clicked, w).toBeLessThanOrEqual(Math.min(rate.visitors, demo.make_own_clicks[w].demo.people));
    const { demo: onDemo } = demo.make_own_clicks[w];
    expect(onDemo.people, w).toBeLessThanOrEqual(onDemo.clicks);
    // The landing-to-Demo rate's whole is the landing screen's signed-out visitors.
    const toDemo = demo.landing_to_demo_rate[w];
    expect(toDemo.visitors, w).toBe(landing.visitors[w].signed_out);
    expect(toDemo.clicked, w).toBeLessThanOrEqual(toDemo.visitors);
  }
  const { demo: onDemo, not_found, deleted } = demo.make_own_clicks.launch;
  expect(not_found.clicks).toBeGreaterThan(0);
  expect(deleted.clicks).toBeGreaterThan(0);
  expect(not_found.people + deleted.people).toBeLessThan(onDemo.people);
  expect(demo.landing_to_demo_rate['7d'].clicked).toBeGreaterThan(0);
  expect(demo.visitors['7d'].from_landing).toBeGreaterThan(0);
  expect(demo.visitors['7d'].other).toBeGreaterThan(0);
  // A busy December, and a few days with no one at all.
  const busiest = demo.visitors_daily.reduce((a, b) => ((b.count ?? 0) > (a.count ?? 0) ? b : a));
  expect(busiest.day.slice(5, 7)).toBe('12');
  expect(demo.visitors_daily.filter((d) => d.count === 0).length).toBeGreaterThanOrEqual(3);
});

test('the health sample reads like the database would answer it, with the daily job yellow', async () => {
  const day = '2026-12-10';
  const { readings } = await debugSnapshotFor(day);
  if (readings.health.state !== 'ok') throw new Error('no health reading');
  const health = readings.health.result;
  expect(health.recording_start).toBe('2026-02-13');

  // The clean-up failed on the last run, the wake-up did not: yellow, not red.
  const job = health.daily_job;
  expect(job).toMatchObject({ awake_late: false, purge_failing: true });
  expect(job.last_purge_failed).toBeGreaterThan(0);
  expect(job.last_run_at).not.toBeNull();
  expect(job.last_awake_at).toBe(job.last_run_at);
  // Yesterday's run, before the sample's 01:00 today.
  expect(Date.parse(job.last_run_at!)).toBeLessThan(Date.parse('2026-12-10T09:00:00Z'));
  expect(Date.parse(job.last_run_at!)).toBeGreaterThan(Date.parse('2026-12-09T08:00:00Z'));

  for (const w of ['today', '7d', 'launch'] as const) {
    const s = health.sign_in[w];
    expect(s.succeeded + s.in_progress, w).toBeLessThanOrEqual(s.clicked);
    const u = health.photo_uploads[w];
    expect(u.failures.reduce((n, f) => n + f.count, 0), w).toBe(u.failed);
    expect(u.failed, w).toBeLessThanOrEqual(u.attempts);
    const e = health.server_errors[w];
    expect(e['/'] + e['/auth/callback'] + e['/start'] + e['/t/[slug]'] + e.other, w).toBe(e.all);
  }
  expect(health.sign_in['7d'].clicked).toBeGreaterThan(10);
  expect(health.sign_in.launch.clicked).toBeGreaterThan(health.sign_in['7d'].clicked);
  expect(health.wishlist.launch.busy).toBeGreaterThan(0);
  expect(health.photo_uploads.launch.failed).toBeGreaterThan(0);
  // Every kind of server error shows up somewhere in the year, the trend covers it.
  expect(health.server_errors.launch.other).toBeGreaterThan(0);
  expect(health.server_errors_daily).toHaveLength(365);
  expect(health.server_errors_daily.reduce((n, d) => n + (d.count ?? 0), 0)).toBe(health.server_errors.launch.all);
});

test('the rest of the growth sample reads like the database would answer it', async () => {
  const day = '2026-12-10';
  const { readings } = await debugSnapshotFor(day);
  if (readings.growth_more.state !== 'ok' || readings.landing.state !== 'ok') throw new Error('no growth reading');
  const growth = readings.growth_more.result;
  // One recording start across the screens.
  expect(growth.recording_start).toBe(readings.landing.result.recording_start);
  for (const w of ['today', '7d', 'launch'] as const) {
    const { all, by_page } = growth.scene[w];
    const rows = Object.values(by_page).flatMap((devices) => Object.values(devices));
    expect(rows.reduce((n, r) => n + r.starts, 0), w).toBe(all.starts);
    expect(all.unsupported + all.not_ready + all.no_result, w).toBeLessThanOrEqual(all.starts);
    if (all.p50_ms !== null) expect(all.p50_ms, w).toBeLessThanOrEqual(all.p90_ms ?? 0);
    expect(growth.pin[w].ok + growth.pin[w].locked, w).toBeLessThanOrEqual(growth.pin[w].shown);
    expect(growth.returning_owners[w].returned, w).toBeLessThanOrEqual(growth.returning_owners[w].eligible);
  }
  // Plenty to look at over the last week: every page started, some failed, Owners came back.
  const week = growth.scene['7d'];
  for (const page of ['landing', 'demo', 'tree', 'owner'] as const) {
    expect(week.by_page[page].mobile.starts + week.by_page[page].desktop.starts, page).toBeGreaterThan(0);
  }
  expect(week.all.unsupported + week.all.not_ready).toBeGreaterThan(0);
  expect(growth.pin['7d'].shown).toBeGreaterThan(0);
  expect(growth.pin_locked_now).toBeGreaterThan(0);
  expect(growth.returning_owners.launch.returned).toBeGreaterThan(0);
  const deletions = growth.deletions.launch;
  expect(Math.min(deletions.soft, deletions.permanent, deletions.purge, deletions.restored)).toBeGreaterThan(0);
});

test('the Delivered trees sample reads like the database would answer it', async () => {
  const day = '2026-12-10';
  const { readings } = await debugSnapshotFor(day);
  if (readings.delivered.state !== 'ok' || readings.landing.state !== 'ok') throw new Error('no Delivered trees reading');
  const delivered = readings.delivered.result;
  // One recording start across the screens.
  expect(delivered.recording_start).toBe(readings.landing.result.recording_start);
  expect(delivered.delivered_daily).toHaveLength(365);
  expect(delivered.delivered_daily.at(-1)?.day).toBe(day);

  // Each Tree once, on its first delivery day: the windows add up from the series.
  const sum = (from: string) => delivered.delivered_daily.filter((d) => d.day >= from).reduce((n, d) => n + (d.count ?? 0), 0);
  expect(delivered.delivered.today).toBe(delivered.delivered_daily.at(-1)?.count);
  expect(delivered.delivered['7d']).toBe(sum('2026-12-04'));
  expect(delivered.delivered.launch).toBe(sum(delivered.recording_start));
  expect(delivered.delivered['7d']).toBeGreaterThan(5);

  // Made today is never 72 hours old; the numerator is a subset of its denominator.
  expect(delivered.within_72h.today).toEqual({ trees: 0, delivered: 0 });
  for (const w of ['today', '7d', 'launch'] as const) {
    expect(delivered.within_72h[w].delivered, w).toBeLessThanOrEqual(delivered.within_72h[w].trees);
    expect(delivered.visitors_per_tree[w].trees, w).toBe(delivered.delivered[w]);
  }
  expect(delivered.within_72h.launch.delivered).toBeGreaterThan(0);
  expect(delivered.within_72h.launch.delivered).toBeLessThan(delivered.within_72h.launch.trees);
  expect(delivered.visitors_per_tree.launch.median).toBeGreaterThanOrEqual(1);

  // Some links went out and nobody has opened them yet.
  const { copied, unseen } = delivered.unseen_after_copy;
  expect(unseen).toBeGreaterThan(0);
  expect(unseen).toBeLessThan(copied);

  // A busy December, once recording has covered one (on 12-10 it started in February).
  const later = await debugSnapshotFor('2027-02-14');
  if (later.readings.delivered.state !== 'ok') throw new Error('no Delivered trees reading');
  const busiest = later.readings.delivered.result.delivered_daily.reduce((a, b) => ((b.count ?? 0) > (a.count ?? 0) ? b : a));
  expect(busiest.day.slice(5, 7)).toBe('12');
});

test('the funnel sample follows the landing sample\'s visitors, the way the database would count them', async () => {
  const day = '2026-12-10';
  const { readings } = await debugSnapshotFor(day);
  if (readings.funnel.state !== 'ok' || readings.landing.state !== 'ok') throw new Error('no funnel or landing reading');
  const funnel = readings.funnel.result;
  const landing = readings.landing.result;
  expect(funnel.recording_start).toBe(landing.recording_start);

  const STEPS = ['clicked_sign_in', 'signed_up', 'first_tree', 'first_photo', 'delivered'] as const;
  for (const w of ['today', '7d', 'launch'] as const) {
    const { all, straight, via_demo } = funnel.steps[w];
    // The same people as the landing screen's signed-out visitors.
    expect(all.arrived, w).toBe(landing.visitors[w].signed_out);
    expect(straight.arrived + via_demo.arrived, w).toBe(all.arrived);
    let before = all.arrived;
    for (const step of STEPS) {
      expect(straight[step].people + via_demo[step].people, `${w} ${step}`).toBe(all[step].people);
      expect(all[step].people, `${w} ${step}`).toBeLessThanOrEqual(before);
      before = all[step].people;
      if (all[step].people === 0) expect(all[step].median_seconds, `${w} ${step}`).toBeNull();
      else expect(all[step].median_seconds, `${w} ${step}`).toBeGreaterThanOrEqual(0);
    }
    // The groups add up to the steps.
    const cohorts = funnel.cohorts[w];
    expect(cohorts.reduce((n, c) => n + c.arrived, 0), w).toBe(all.arrived);
    for (const step of STEPS) expect(cohorts.reduce((n, c) => n + c[step], 0), `${w} ${step}`).toBe(all[step].people);
    expect(cohorts.map((c) => c.day), w).toEqual([...cohorts.map((c) => c.day)].sort());
    expect(funnel.copied_link[w].first_trees, w).toBe(all.first_tree.people);
    expect(funnel.copied_link[w].copied, w).toBeLessThanOrEqual(funnel.copied_link[w].first_trees);
  }

  // Since recording started: someone at every step, on both paths, and some links copied.
  const launch = funnel.steps.launch;
  for (const step of STEPS) {
    expect(launch.straight[step].people, step).toBeGreaterThan(0);
    expect(launch.via_demo[step].people, step).toBeGreaterThan(0);
  }
  // Last touch: some arrive from the Demo tree and never click sign in; most still go straight.
  expect(launch.via_demo.arrived).toBeGreaterThan(launch.via_demo.clicked_sign_in.people);
  expect(launch.straight.arrived).toBeGreaterThan(5 * launch.via_demo.arrived);
  expect(funnel.copied_link.launch.copied).toBeGreaterThan(0);
  // The last 7 days' groups are in progress, older ones final; one in progress has signed up.
  const groups = funnel.cohorts.launch;
  expect(groups.filter((c) => c.in_progress).map((c) => c.day)).toEqual(groups.filter((c) => c.day >= '2026-12-03').map((c) => c.day));
  expect(groups.some((c) => c.in_progress && c.signed_up > 0)).toBe(true);
  expect(groups.some((c) => !c.in_progress)).toBe(true);
});
