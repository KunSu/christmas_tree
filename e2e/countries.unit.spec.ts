import { expect, test } from '@playwright/test';
import { COUNTRIES, COUNTRY_CODE } from '../src/lib/countries';

test('the wish list offers every ISO 3166-1 country once, by its English name', () => {
  expect(COUNTRIES).toHaveLength(249);
  expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(249);
  for (const { code } of COUNTRIES) expect(code).toMatch(COUNTRY_CODE);
  const name = (code: string) => COUNTRIES.find((c) => c.code === code)?.name;
  expect(name('US')).toBe('United States');
  expect(name('FR')).toBe('France');
});
