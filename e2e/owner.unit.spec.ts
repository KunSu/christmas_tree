import { expect, test } from '@playwright/test';
import {
  createTreeErrorMessage,
  destinationAfterSignIn,
  restoreErrorMessage,
  restoreState,
  treesFull,
  validateTreeName,
} from '../src/owner/trees';

const DELETED = '2026-12-06T21:30:00.000Z';
const tree = (slug: string, deleted = false) => ({ slug, deletedAt: deleted ? DELETED : null });

test.describe('where a signed-in owner lands', () => {
  test('no trees: ask who the first tree is for', () => {
    expect(destinationAfterSignIn([])).toEqual({ kind: 'name-first-tree' });
  });

  test('one tree: straight into it', () => {
    expect(destinationAfterSignIn([tree('k3vq9zpx2m')])).toEqual({ kind: 'redirect', path: '/t/k3vq9zpx2m' });
  });

  test('one deleted tree: the list, where it can be restored', () => {
    expect(destinationAfterSignIn([tree('k3vq9zpx2m', true)])).toEqual({ kind: 'redirect', path: '/trees' });
  });

  test('two or more trees: the list', () => {
    expect(destinationAfterSignIn([tree('aaaaaaaaaa'), tree('bbbbbbbbbb')])).toEqual({ kind: 'redirect', path: '/trees' });
    expect(destinationAfterSignIn([tree('a'), tree('b'), tree('c')])).toEqual({ kind: 'redirect', path: '/trees' });
  });
});

test.describe('naming a tree', () => {
  test('a name is trimmed and kept', () => {
    expect(validateTreeName('  Mom ')).toEqual({ ok: true, name: 'Mom' });
  });

  test('empty, too long or control characters are refused with a reason', () => {
    expect(validateTreeName('   ')).toEqual({ ok: false, message: 'Write who the tree is for.' });
    expect(validateTreeName('n'.repeat(31))).toEqual({ ok: false, message: 'Keep the name to 30 characters or fewer.' });
    expect(validateTreeName('Mo\tm')).toEqual({ ok: false, message: 'The name has a character we can’t use.' });
  });

  test('30 characters, counting emoji as one, is fine', () => {
    expect(validateTreeName('n'.repeat(30)).ok).toBe(true);
    // Postgres char_length counts code points: 29 letters + one emoji = 30.
    expect(validateTreeName(`${'n'.repeat(29)}🎄`).ok).toBe(true);
  });
});

test.describe('create_tree errors in plain words', () => {
  test('the 3-tree limit', () => {
    expect(createTreeErrorMessage({ code: 'P0001', message: 'tree_limit' })).toBe(
      'You can have up to 3 trees, and a deleted tree still takes a place for 30 days.',
    );
  });

  test('a name the database refuses', () => {
    expect(createTreeErrorMessage({ code: '23514', message: 'new row violates check constraint "trees_name_check"' })).toBe(
      'Keep the name to 30 characters or fewer.',
    );
  });

  test('anything else never shows the raw error', () => {
    const message = createTreeErrorMessage({ code: '08006', message: 'connection failure' });
    expect(message).toBe('Something went wrong. Please try again.');
  });
});

test.describe('a deleted tree', () => {
  test('can be restored for 30 days, shown as a day in words', () => {
    expect(restoreState(DELETED, new Date('2026-12-07T00:00:00Z'))).toEqual({ restorable: true, until: '5 January 2027' });
  });

  test('the day is the same wherever the page is drawn (UTC)', () => {
    // 30 days after 23:30 UTC on 31 December is 30 January, not the 31st anywhere east.
    expect(restoreState('2026-12-31T23:30:00Z', new Date('2027-01-01T00:00:00Z')).until).toBe('30 January 2027');
  });

  test('past the 30 days it can no longer come back', () => {
    expect(restoreState(DELETED, new Date('2027-01-05T21:30:00.001Z'))).toEqual({ restorable: false, until: '5 January 2027' });
    expect(restoreState(DELETED, new Date('2027-01-05T21:29:59Z')).restorable).toBe(true);
  });

  test('keeps its place for the 30 days: three trees with one deleted is full', () => {
    expect(treesFull([tree('a'), tree('b')])).toBe(false);
    expect(treesFull([tree('a'), tree('b'), tree('c', true)], new Date('2026-12-07T00:00:00Z'))).toBe(true);
    expect(treesFull([tree('a'), tree('b'), tree('c')])).toBe(true);
  });

  test('a tree past its 30 days is waiting for removal and takes no place', () => {
    // DELETED is 2026-12-06T21:30:00Z; 30 days on is 2027-01-05T21:30:00Z, the same edge as restoreState.
    expect(treesFull([tree('a'), tree('b'), tree('c', true)], new Date('2027-01-05T21:30:00Z'))).toBe(true);
    expect(treesFull([tree('a'), tree('b'), tree('c', true)], new Date('2027-01-05T21:30:00.001Z'))).toBe(false);
  });
});

test.describe('restore errors in plain words', () => {
  test('deleted more than 30 days ago', () => {
    expect(restoreErrorMessage({ code: 'P0001', message: 'tree_expired' })).toBe(
      'This tree was deleted more than 30 days ago, so it can’t be restored.',
    );
  });

  test('already being removed for good (daily removal, or Delete permanently)', () => {
    expect(restoreErrorMessage({ code: 'P0001', message: 'tree_purging' })).toBe(
      'This tree is being deleted for good, so it can’t be restored.',
    );
  });

  test('anything else never shows the raw error', () => {
    expect(restoreErrorMessage({ message: 'connection failure' })).toBe('Couldn’t restore the tree. Please try again.');
  });
});
