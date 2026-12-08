import { expect, test } from '@playwright/test';
import { dashboardOwnerIds, mayOpenDashboard } from '../src/dashboard/access';

/**
 * Who may open /dashboard: the allowlist from DASHBOARD_OWNER_IDS and the
 * decision on it. A missing or unreadable setting must lock everyone out.
 */

const KUN = '11111111-2222-4333-8444-555555555555';
const OTHER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

test.describe('the allowlist', () => {
  test('reads comma-separated ids, ignoring spaces around them', () => {
    expect(dashboardOwnerIds(` ${KUN} ,  ${OTHER}`)).toEqual([KUN, OTHER]);
  });

  test('lower-cases ids so a pasted upper-case id still matches', () => {
    expect(dashboardOwnerIds(KUN.toUpperCase())).toEqual([KUN]);
  });

  test('drops entries that are not user ids instead of matching them loosely', () => {
    expect(dashboardOwnerIds(`*, ${KUN}, admin, ${KUN}x, , 1111-2222, ${OTHER.slice(1)}`)).toEqual([KUN]);
  });

  test('is empty when the setting is unset, empty or all junk', () => {
    expect(dashboardOwnerIds(undefined)).toEqual([]);
    expect(dashboardOwnerIds('')).toEqual([]);
    expect(dashboardOwnerIds(' , ,')).toEqual([]);
    expect(dashboardOwnerIds('true')).toEqual([]);
  });
});

test.describe('the decision', () => {
  const ownerIds = [KUN];

  test('lets a listed user in on the main domain', () => {
    expect(mayOpenDashboard({ userId: KUN, ownerIds, onTreeHost: false })).toBe(true);
  });

  test('matches the user id whatever its case', () => {
    expect(mayOpenDashboard({ userId: KUN.toUpperCase(), ownerIds, onTreeHost: false })).toBe(true);
  });

  test('refuses a signed-in user who is not listed', () => {
    expect(mayOpenDashboard({ userId: OTHER, ownerIds, onTreeHost: false })).toBe(false);
  });

  test('refuses when nobody is signed in', () => {
    expect(mayOpenDashboard({ userId: null, ownerIds, onTreeHost: false })).toBe(false);
    expect(mayOpenDashboard({ userId: undefined, ownerIds, onTreeHost: false })).toBe(false);
    expect(mayOpenDashboard({ userId: '', ownerIds, onTreeHost: false })).toBe(false);
  });

  test('refuses everyone when the allowlist is empty', () => {
    expect(mayOpenDashboard({ userId: KUN, ownerIds: [], onTreeHost: false })).toBe(false);
  });

  test('refuses even a listed user on a dedicated domain', () => {
    expect(mayOpenDashboard({ userId: KUN, ownerIds, onTreeHost: true })).toBe(false);
  });
});
