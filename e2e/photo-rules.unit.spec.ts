import { expect, test } from '@playwright/test';
import { checkCaption, checkSignature, noteForDb, photoErrorMessage } from '../src/owner/photoRules';

/** Expected values come from the caption rule in supabase/README.md (photos_caption_check). */

test.describe('a note', () => {
  test('may be empty, and then goes to the database as null', () => {
    expect(checkCaption('')).toMatchObject({ length: 0, ok: true, problems: [] });
    expect(noteForDb('')).toBeNull();
    expect(noteForDb('  \n ')).toBeNull();
    expect(noteForDb('圣诞快乐')).toBe('圣诞快乐');
  });

  test('counts a Chinese character as one, up to 80', () => {
    expect(checkCaption('圣'.repeat(80))).toMatchObject({ length: 80, ok: true });
    const over = checkCaption('圣'.repeat(81));
    expect(over).toMatchObject({ length: 81, ok: false });
    expect(over.problems).toEqual(['1 character too many.']);
  });

  test('has at most 8 lines', () => {
    expect(checkCaption(Array(8).fill('a').join('\n')).ok).toBe(true);
    expect(checkCaption(Array(9).fill('a').join('\n')).problems).toEqual(['Up to 8 lines (this has 9).']);
  });

  test('accepts English, digits, Chinese and the common punctuation', () => {
    for (const ok of ['Merry Christmas, Mom! (2026) #1 ~ok', '爷爷奶奶：圣诞快乐！', '“好”…—·、。《》【】「」', '㐀 extension A']) {
      expect(checkCaption(ok), ok).toMatchObject({ ok: true, problems: [] });
    }
  });

  test('names the emoji, kana and hangul it cannot use, once each', () => {
    const { ok, problems } = checkCaption('Hi 😀😀 あア 한');
    expect(ok).toBe(false);
    expect(problems).toEqual(['Can’t use 😀 あ ア 한. Emoji, kana and hangul aren’t supported.']);
  });

  test('rejects tabs and other control characters', () => {
    expect(checkCaption('a\tb').ok).toBe(false);
  });
});

test.describe('a signature', () => {
  test('is optional, up to 20 characters, same characters as a note', () => {
    expect(checkSignature('')).toMatchObject({ ok: true, length: 0 });
    expect(checkSignature('外婆').ok).toBe(true);
    expect(checkSignature('a'.repeat(21)).problems).toEqual(['1 character too many.']);
    expect(checkSignature('Kun 🎄').ok).toBe(false);
  });
});

test.describe('database errors in words', () => {
  test('a full tree and a full site get a sentence, never the code', () => {
    expect(photoErrorMessage({ code: 'P0001', message: 'tree_photo_limit' })).toBe(
      'This tree is full: it holds 20 photos. Delete one to add another.',
    );
    expect(photoErrorMessage({ code: 'P0001', message: 'site_photo_limit' })).toBe('This year’s trees are full');
    expect(photoErrorMessage({ code: 'P0001', message: 'tree_collapsed' })).toBe('This tree is collapsed. Restore it to add photos.');
    expect(photoErrorMessage({ code: 'P0001', message: 'photo_files_missing' })).toBe(
      'The upload was interrupted. Please add this photo again.',
    );
    expect(photoErrorMessage({ code: '23514', message: 'new row violates check constraint "photos_caption_check"' })).toBe(
      'The note has something we can’t save. Check it and try again.',
    );
    expect(photoErrorMessage({ message: 'Failed to fetch' })).toBe('Something went wrong. Check your connection and try again.');
  });
});
