import { expect, test } from '@playwright/test';
import { dashboardQuery, debugToggleHref, groupHref, windowHref } from '../src/components/dashboard/href';

test.describe('the Dashboard address parameters', () => {
  test('carry the window and Debug mode together, window first', () => {
    expect(dashboardQuery({ window: '7d', debug: true })).toBe('?window=7d&debug=1');
    expect(dashboardQuery({ window: 'launch', debug: false })).toBe('?window=launch');
    expect(dashboardQuery({ window: null, debug: true })).toBe('?debug=1');
    expect(dashboardQuery({ window: null, debug: false })).toBe('');
  });

  test('drop an unknown window, as the server does', () => {
    expect(dashboardQuery({ window: 'year', debug: false })).toBe('');
    expect(dashboardQuery({ window: 'year', debug: true })).toBe('?debug=1');
  });

  test('every link built from them keeps both', () => {
    const query = dashboardQuery({ window: 'today', debug: true });
    expect(groupHref('health', query, 'capacity')).toBe('/dashboard/health?window=today&debug=1#capacity');
    expect(windowHref('/dashboard/funnel', 'launch', true)).toBe('/dashboard/funnel?window=launch&debug=1');
    expect(windowHref('/dashboard/funnel', 'launch', false)).toBe('/dashboard/funnel?window=launch');
  });

  test('the Debug mode switch flips Debug mode on the same screen and window', () => {
    expect(debugToggleHref('/dashboard/wishlist', 'today', false)).toBe('/dashboard/wishlist?window=today&debug=1');
    expect(debugToggleHref('/dashboard/wishlist', 'today', true)).toBe('/dashboard/wishlist?window=today');
    expect(debugToggleHref('/dashboard', '7d', true)).toBe('/dashboard?window=7d');
  });
});
