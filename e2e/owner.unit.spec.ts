import { expect, test } from '@playwright/test';
import { createTreeErrorMessage, destinationAfterSignIn, validateTreeName } from '../src/owner/trees';

const tree = (slug: string, collapsed = false) => ({ slug, collapsed });

test.describe('where a signed-in owner lands', () => {
  test('no trees: ask who the first tree is for', () => {
    expect(destinationAfterSignIn([])).toEqual({ kind: 'name-first-tree' });
  });

  test('one tree: straight into it', () => {
    expect(destinationAfterSignIn([tree('k3vq9zpx2m')])).toEqual({ kind: 'redirect', path: '/t/k3vq9zpx2m' });
  });

  test('one collapsed tree: the list, where it shows as collapsed', () => {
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
      'You already have 3 trees, and that’s the limit.',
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
