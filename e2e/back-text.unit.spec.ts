import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { composeBackText } from '../src/tree/backText';
import { inHangingOrder } from '../src/tree/order';
import { minnieTree } from './fixtures/minnie';

/** What master shows on the back of each family photo. */
const oldPhotos: { id: string; description: string }[] = JSON.parse(
  readFileSync(join(__dirname, '../public/assets/photos/photos.json'), 'utf8'),
);

test('back text is the message, a newline, " -- " and the signature', () => {
  expect(composeBackText('圣诞快乐', 'Kun')).toBe('圣诞快乐\n -- Kun');
  expect(composeBackText('圣诞快乐', null)).toBe('圣诞快乐');
});

test('every family photo shows the same back text as master, character for character', () => {
  const byPosition = new Map(minnieTree.photos.map((p) => [p.position, p]));
  expect(byPosition.size).toBe(oldPhotos.length);
  for (const old of oldPhotos) {
    const photo = byPosition.get(Number(old.id))!;
    expect(composeBackText(photo.message, photo.signature), `photo ${old.id}`).toBe(old.description);
  }
});

test('photos hang in position order, 1 first (top of the tree)', () => {
  const ordered = inHangingOrder([{ position: 3 }, { position: 1 }, { position: 2 }]);
  expect(ordered.map((p) => p.position)).toEqual([1, 2, 3]);
});
