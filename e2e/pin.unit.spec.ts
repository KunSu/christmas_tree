import { expect, test } from '@playwright/test';
import { checkNewPin, setPinErrorMessage } from '../src/owner/treePin';
import { isPin, pinCookieName, pinNotice } from '../src/tree/pin';

test('a PIN is exactly 4 ASCII digits', () => {
  for (const ok of ['0000', '0420', '9999']) expect(isPin(ok), ok).toBe(true);
  for (const bad of ['', '123', '12345', '12a4', ' 1234', '١٢٣٤', '12.4']) expect(isPin(bad), bad).toBe(false);
});

test('the PIN cookie is named after the tree', () => {
  expect(pinCookieName('minnie')).toBe('tree_pin_minnie');
});

test('what the PIN page says', () => {
  const now = new Date('2026-12-24T18:00:00Z');
  expect(pinNotice({ wrong: false, lockedUntil: null }, now)).toBeNull();
  expect(pinNotice({ wrong: true, lockedUntil: null }, now)).toBe('Wrong PIN');
  // A lock wins over "wrong" (the 5th wrong try both counts and locks); minutes round up.
  expect(pinNotice({ wrong: true, lockedUntil: '2026-12-24T18:01:00Z' }, now)).toBe('Too many tries. Try again in 1 minute');
  expect(pinNotice({ wrong: false, lockedUntil: '2026-12-24T18:01:30Z' }, now)).toBe('Too many tries. Try again in 2 minutes');
  expect(pinNotice({ wrong: false, lockedUntil: '2026-12-24T18:00:05Z' }, now)).toBe('Too many tries. Try again in 1 minute');
  // A lock that has run out says nothing.
  expect(pinNotice({ wrong: false, lockedUntil: '2026-12-24T17:59:00Z' }, now)).toBeNull();
});

test('a new PIN must be 4 digits and typed the same twice', () => {
  expect(checkNewPin('0420', '0420')).toEqual({ ok: true, pin: '0420' });
  expect(checkNewPin('042', '042')).toEqual({ ok: false, message: 'A PIN is 4 digits.' });
  expect(checkNewPin('04a0', '04a0')).toEqual({ ok: false, message: 'A PIN is 4 digits.' });
  expect(checkNewPin('0420', '0421')).toEqual({ ok: false, message: 'The two PINs don’t match.' });
  expect(checkNewPin('0420', '')).toEqual({ ok: false, message: 'Type the PIN again to confirm it.' });
});

test('set_tree_pin failures in words', () => {
  expect(setPinErrorMessage({ code: 'P0001', message: 'invalid_pin' })).toBe('A PIN is 4 digits.');
  expect(setPinErrorMessage({ code: 'P0001', message: 'tree_not_found' })).toBe('Couldn’t save the PIN. Please try again.');
  expect(setPinErrorMessage({ message: 'fetch failed' })).toBe('Couldn’t save the PIN. Please try again.');
});
