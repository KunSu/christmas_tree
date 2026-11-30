import { expect, test } from '@playwright/test';
import { composeBackText } from '../src/tree/backText';
import { inHangingOrder } from '../src/tree/order';
import { minnieTree } from './fixtures/minnie';

test('back text is the message, a newline, " -- " and the signature', () => {
  expect(composeBackText('圣诞快乐', 'Kun')).toBe('圣诞快乐\n -- Kun');
  expect(composeBackText('圣诞快乐', null)).toBe('圣诞快乐');
});

/**
 * Back text of the three shapes that exist: a plain message with a separate
 * signature (1), a signature written by hand on its own line inside the message
 * (8) and one written inline (10). Photos 8 and 10 have no separate signature.
 */
const expectedBackText: Record<number, string> = {
  1: 'Sample message 1.\n -- Alex',
  8: 'Sample message 8\nover three lines\nsigned by hand\n  -- Robin',
  10: 'Sample message 10, signed inline -- Casey',
};

test('fixture photos show the expected back text, character for character', () => {
  const byPosition = new Map(minnieTree.photos.map((p) => [p.position, p]));
  expect(byPosition.size).toBe(18);
  for (const [position, expected] of Object.entries(expectedBackText)) {
    const photo = byPosition.get(Number(position))!;
    expect(composeBackText(photo.message, photo.signature), `photo ${position}`).toBe(expected);
  }
});

test('photos hang in position order, 1 first (top of the tree)', () => {
  const ordered = inHangingOrder([{ position: 3 }, { position: 1 }, { position: 2 }]);
  expect(ordered.map((p) => p.position)).toEqual([1, 2, 3]);
});
