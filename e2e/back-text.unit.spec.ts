import { expect, test } from '@playwright/test';
import { composeBackText } from '../src/tree/backText';
import { inHangingOrder } from '../src/tree/order';

test('back text is the message, a newline, " -- " and the signature', () => {
  expect(composeBackText('圣诞快乐', 'Kun')).toBe('圣诞快乐\n -- Kun');
  expect(composeBackText('圣诞快乐', null)).toBe('圣诞快乐');
});

test('photos hang in position order, 1 first (top of the tree)', () => {
  const ordered = inHangingOrder([{ position: 3 }, { position: 1 }, { position: 2 }]);
  expect(ordered.map((p) => p.position)).toEqual([1, 2, 3]);
});
