import { expect, test } from '@playwright/test';
import { fmtCapacityPct } from '../src/components/dashboard/format';
import type { CapacityItem } from '../src/dashboard/types';

/**
 * A capacity percentage on screen rounds down, like the status beside it: a
 * reading shown as 80% is always yellow, and 100% only once the limit is hit.
 */

const photos = (used: number | null): CapacityItem => ({
  key: 'sitePhotos',
  label: '照片（全站）',
  used,
  limit: 1500,
  unit: 'count',
  ratio: used === null ? null : used / 1500,
  status: 'none',
});

test('a capacity percentage rounds down, never up', () => {
  // 1195 / 1500 = 79.67%, below the warn line: shown as 79%, not 80%.
  expect(fmtCapacityPct(photos(1195))).toBe('79%');
  expect(fmtCapacityPct(photos(1200))).toBe('80%');
  // 1494 / 1500 = 99.6%, under the limit: 99%, not 100%.
  expect(fmtCapacityPct(photos(1494))).toBe('99%');
  expect(fmtCapacityPct(photos(1500))).toBe('100%');
  // 435 / 1500 = 29% exactly, where a float ratio times 100 falls just short.
  expect(fmtCapacityPct(photos(435))).toBe('29%');
});

test('an unreadable capacity has no percentage', () => {
  expect(fmtCapacityPct(photos(null))).toBe('—');
});
