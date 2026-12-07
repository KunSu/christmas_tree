import { expect, test } from '@playwright/test';
import { lookupFromGetTree, storagePublicUrl } from '../src/tree/lookup';

const SUPABASE_URL = 'https://example.supabase.co';
const bucketUrl = (path: string) => `${SUPABASE_URL}/storage/v1/object/public/christmas-tree/${path}`;

test('a missing slug is not found', () => {
  expect(lookupFromGetTree('nope', null, SUPABASE_URL)).toEqual({ status: 'not-found' });
});

test('a deleted tree is deleted and carries no photos', () => {
  expect(lookupFromGetTree('minnie', { collapsed: true }, SUPABASE_URL)).toEqual({ status: 'deleted' });
});

test('a visible tree maps to the Tree the scene renders', () => {
  const lookup = lookupFromGetTree(
    'rose',
    {
      style: 'rose',
      photos: [
        { thumb_path: 't1/a-thumb.webp', full_path: 't1/a-full.webp', caption: '第一张', signed_by: 'Kun', position: 1 },
        { thumb_path: 't1/b-thumb.webp', full_path: 't1/b-full.webp', caption: null, signed_by: null, position: 2 },
      ],
    },
    SUPABASE_URL,
  );
  expect(lookup).toEqual({
    status: 'found',
    tree: {
      slug: 'rose',
      name: null,
      preset: 'rose',
      photos: [
        {
          id: 'rose-1',
          position: 1,
          thumbUrl: bucketUrl('t1/a-thumb.webp'),
          fullUrl: bucketUrl('t1/a-full.webp'),
          message: '第一张',
          signature: 'Kun',
          date: null,
        },
        {
          id: 'rose-2',
          position: 2,
          thumbUrl: bucketUrl('t1/b-thumb.webp'),
          fullUrl: bucketUrl('t1/b-full.webp'),
          message: '',
          signature: null,
          date: null,
        },
      ],
    },
  });
});

test('a tree with no photos is still found', () => {
  expect(lookupFromGetTree('empty', { style: 'classic', photos: [] }, SUPABASE_URL)).toEqual({
    status: 'found',
    tree: { slug: 'empty', name: null, preset: 'classic', photos: [] },
  });
});

test('storage public URLs ignore a trailing slash on the project URL', () => {
  expect(storagePublicUrl(`${SUPABASE_URL}/`, 'x/y.webp')).toBe(bucketUrl('x/y.webp'));
});

test('a tree behind a PIN carries no photos, and says whether the PIN was wrong or the tree is locked', () => {
  expect(lookupFromGetTree('p', { pin_required: true }, SUPABASE_URL)).toEqual({ status: 'pin-required', wrong: false, lockedUntil: null });
  expect(lookupFromGetTree('p', { pin_required: true, wrong: true }, SUPABASE_URL)).toEqual({ status: 'pin-required', wrong: true, lockedUntil: null });
  expect(lookupFromGetTree('p', { pin_required: true, locked_until: '2026-12-24T18:00:00+00:00' }, SUPABASE_URL)).toEqual({
    status: 'pin-required',
    wrong: false,
    lockedUntil: '2026-12-24T18:00:00+00:00',
  });
});
