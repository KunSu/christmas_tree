/** A tree holds at most this many photos (the insert trigger's tree_photo_limit). */
export const MAX_PHOTOS = 20;
export const MAX_NOTE = 80;
export const MAX_NOTE_LINES = 8;
export const MAX_SIGNATURE = 20;

/**
 * One allowed character of photos_caption_check (supabase/README.md): printable
 * ASCII, newline, CJK unified ideographs, CJK and full-width punctuation, and
 * – — ― ‘ ’ “ ” … ·. Emoji, kana and hangul are not in it.
 */
const ALLOWED =
  /[\x20-\x7e\n\u3400-\u4dbf\u4e00-\u9fff\u3000-\u3003\u3008-\u3011\u3014-\u301f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff5e\u2013-\u2015\u2018\u2019\u201c\u201d\u2026\u00b7]/u;

export interface TextCheck {
  /** Characters as the database counts them (code points). */
  length: number;
  ok: boolean;
  /** Sentences to show under the field; empty when ok. */
  problems: string[];
}

const tooMany = (n: number) => `${n} character${n === 1 ? '' : 's'} too many.`;

function unusable(text: string): string[] {
  const seen = new Set<string>();
  for (const ch of text) {
    if (!ALLOWED.test(ch)) seen.add(ch === '\t' ? 'tab' : ch);
  }
  return [...seen];
}

function describeUnusable(chars: string[]): string {
  const visible = chars.filter((c) => !/^\p{Cc}$/u.test(c));
  const shown = visible.length ? visible.slice(0, 6).join(' ') : 'some invisible characters';
  return `Can’t use ${shown}. Emoji, kana and hangul aren’t supported.`;
}

/** The note on the back of a photo. Empty is fine (saved as null). */
export function checkCaption(text: string): TextCheck {
  const length = [...text].length;
  const lines = text.split('\n').length;
  const problems: string[] = [];
  if (length > MAX_NOTE) problems.push(tooMany(length - MAX_NOTE));
  if (lines > MAX_NOTE_LINES) problems.push(`Up to ${MAX_NOTE_LINES} lines (this has ${lines}).`);
  const bad = unusable(text);
  if (bad.length) problems.push(describeUnusable(bad));
  return { length, ok: problems.length === 0, problems };
}

/**
 * The optional signature after the note. The database only asks for 1-20
 * characters without control characters; the page also keeps to the note's
 * characters, which the back of the photo can draw.
 */
export function checkSignature(text: string): TextCheck {
  const length = [...text].length;
  const problems: string[] = [];
  if (length > MAX_SIGNATURE) problems.push(tooMany(length - MAX_SIGNATURE));
  const bad = unusable(text.replace(/\n/g, ' '));
  if (bad.length) problems.push(describeUnusable(bad));
  return { length, ok: problems.length === 0, problems };
}

/** Empty or blank input is stored as null, never ''. */
export function noteForDb(text: string): string | null {
  return text.trim() === '' ? null : text;
}

export const signatureForDb = (text: string): string | null => (text.trim() === '' ? null : text.trim());

export const TREE_FULL = 'This tree is full: it holds 20 photos. Delete one to add another.';
export const SITE_FULL = 'This year’s trees are full';

/** What an Event may carry as an error code (the database keeps nothing else): a short token, never free text. */
const ERROR_CODE = /^[A-Za-z0-9_.:-]{1,40}$/;
/** The tokens the database's photo rules raise as their message (supabase/README.md). */
const RULE_CODES = new Set(['tree_photo_limit', 'site_photo_limit', 'tree_collapsed', 'photo_files_missing']);

/**
 * The raw code of a failed photo write, for the photo_upload Event, taken
 * before photoErrorMessage turns it into words: the photo rule it broke,
 * else the database's own code, else the HTTP status. None when there was no
 * answer or nothing in it is a short token.
 */
export function photoErrorCode(error: { code?: string; message?: string }, status?: number): string | undefined {
  if (error.message && RULE_CODES.has(error.message)) return error.message;
  if (error.code && ERROR_CODE.test(error.code)) return error.code;
  return status ? String(status) : undefined;
}

/** Rule errors from photo writes (supabase/README.md), as one sentence an owner can act on. */
export function photoErrorMessage(error: { code?: string; message?: string }): string {
  const m = error.message ?? '';
  if (m === 'tree_photo_limit') return TREE_FULL;
  if (m === 'site_photo_limit') return SITE_FULL;
  if (m === 'tree_collapsed') return 'This tree is deleted. Restore it to add photos.';
  // The files were swept as orphans before the row got in (supabase/README.md).
  if (m === 'photo_files_missing') return 'The upload was interrupted. Please add this photo again.';
  if (error.code === '23514' && m.includes('photos_caption_check')) return 'The note has something we can’t save. Check it and try again.';
  if (error.code === '23514' && m.includes('photos_signed_by_check')) return 'The signature has something we can’t save. Check it and try again.';
  return 'Something went wrong. Check your connection and try again.';
}
