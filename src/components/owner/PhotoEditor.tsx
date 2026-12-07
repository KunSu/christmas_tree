'use client';

import React, { useId, useState } from 'react';
import { currentTheme } from '../../config/theme';
import { checkCaption, checkSignature, MAX_NOTE, MAX_SIGNATURE } from '../../owner/photoRules';
import { composeBackText } from '../../tree/backText';
import { usePresetStyle } from '../../tree/TreeContext';

export interface Draft {
  caption: string;
  signature: string;
}

/**
 * The note and signature of one photo, beside the photo card itself. The card
 * is the tree's polaroid (frame colour from the preset, back colour and text
 * from the theme) and flips on a tap to show the back exactly as visitors
 * will read it: the note, then "\n -- " and the signature.
 */
export default function PhotoEditor({
  imageUrl,
  draft,
  dirty,
  saving,
  onChange,
  onSave,
  onDiscard,
}: {
  imageUrl: string;
  draft: Draft;
  dirty: boolean;
  saving: boolean;
  onChange: (draft: Draft) => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const preset = usePresetStyle();
  const [flipped, setFlipped] = useState(false);
  const id = useId();
  const note = checkCaption(draft.caption);
  const sig = checkSignature(draft.signature);
  const back = composeBackText(draft.caption, draft.signature.trim() || null);

  return (
    <div className="grid grid-cols-[104px_1fr] items-start gap-3 md:grid-cols-[120px_1fr] md:gap-3.5">
      <div className="[perspective:800px]">
        <button
          type="button"
          aria-label={flipped ? 'Show the photo' : 'Show the back of the card'}
          aria-pressed={flipped}
          onClick={() => setFlipped((f) => !f)}
          className="relative block aspect-[1.3/2.25] w-full transition-transform duration-500 [-webkit-transform-style:preserve-3d] [transform-style:preserve-3d]"
          style={{ transform: flipped ? 'rotateY(180deg)' : undefined }}
        >
          <span
            className="absolute inset-0 rounded-[3px] p-[3.8%] pb-[8%] shadow-[0_6px_18px_rgba(0,0,0,.45)] [-webkit-backface-visibility:hidden] [backface-visibility:hidden]"
            style={{ background: preset.frameColor }}
          >
            <span
              data-card-front
              className="block h-full w-full bg-contain bg-center bg-no-repeat"
              style={{ backgroundImage: `url("${imageUrl}")` }}
            />
          </span>
          {/* The text is sized by the card (cqw), as on the 3D photo. Containment
              sits on this face, not on the rotating card: WebKit flattens 3D under it. */}
          <span
            className="absolute inset-0 grid place-items-center rounded-[3px] px-[19%] shadow-[0_6px_18px_rgba(0,0,0,.45)] [-webkit-backface-visibility:hidden] [backface-visibility:hidden] [transform:rotateY(180deg)]"
            style={{ background: currentTheme.photo.back, containerType: 'inline-size' }}
          >
            <span
              data-card-back
              className="block whitespace-pre-wrap break-words text-center leading-[1.25]"
              style={{ color: currentTheme.photo.text, fontSize: '10cqw', fontFamily: preset.pageFontFamily }}
            >
              {back}
            </span>
          </span>
        </button>
        <p className="mt-1.5 text-center text-xs font-light text-white/45">Tap to flip</p>
      </div>

      <div className="min-w-0">
        <div className="mb-1 flex items-baseline justify-between">
          <label htmlFor={`${id}-note`} className="text-[13px] text-white/75">
            Note <span className="font-light opacity-60">(optional)</span>
          </label>
          <span className={`text-xs tabular-nums ${note.length > MAX_NOTE ? 'font-bold text-[#ff8e8e]' : 'text-white/50'}`}>
            {note.length} / {MAX_NOTE}
          </span>
        </div>
        <textarea
          id={`${id}-note`}
          value={draft.caption}
          onChange={(e) => onChange({ ...draft, caption: e.target.value })}
          rows={4}
          spellCheck={false}
          placeholder="Write something for them."
          aria-invalid={!note.ok}
          aria-describedby={`${id}-note-msg`}
          className={`block w-full resize-none rounded-2xl border bg-black/30 px-3 py-2 text-base leading-normal text-white outline-none placeholder:font-light placeholder:text-white/35 focus:border-[#FFD700] focus:shadow-[0_0_0_3px_rgba(255,215,0,.15)] md:text-[15px] ${
            note.ok ? 'border-white/20' : '!border-[#ff6b6b] shadow-[0_0_0_3px_rgba(255,107,107,.18)]'
          }`}
        />
        <p id={`${id}-note-msg`} aria-live="polite" className="mt-1 text-[13px] text-[#ff9b9b] empty:hidden">
          {note.problems.join(' ')}
        </p>

        <div className="mb-1 mt-2.5 flex items-baseline justify-between">
          <label htmlFor={`${id}-sig`} className="text-[13px] text-white/75">
            Signature <span className="font-light opacity-60">(optional)</span>
          </label>
          <span className={`text-xs tabular-nums ${sig.length > MAX_SIGNATURE ? 'font-bold text-[#ff8e8e]' : 'text-white/50'}`}>
            {sig.length} / {MAX_SIGNATURE}
          </span>
        </div>
        <input
          id={`${id}-sig`}
          value={draft.signature}
          onChange={(e) => onChange({ ...draft, signature: e.target.value })}
          spellCheck={false}
          autoComplete="off"
          placeholder="Your name or a nickname"
          aria-invalid={!sig.ok}
          aria-describedby={`${id}-sig-msg`}
          className={`block w-full rounded-2xl border bg-black/30 px-3 py-2 text-base text-white outline-none placeholder:font-light placeholder:text-white/35 focus:border-[#FFD700] focus:shadow-[0_0_0_3px_rgba(255,215,0,.15)] md:text-[15px] ${
            sig.ok ? 'border-white/20' : '!border-[#ff6b6b] shadow-[0_0_0_3px_rgba(255,107,107,.18)]'
          }`}
        />
        <p id={`${id}-sig-msg`} aria-live="polite" className="mt-1 text-[13px] text-[#ff9b9b] empty:hidden">
          {sig.problems.join(' ')}
        </p>

        <div className="mt-3 flex items-center justify-end gap-2">
          {dirty && <span className="mr-auto text-[13px] text-[#ffd166]">Unsaved</span>}
          <button
            type="button"
            onClick={onDiscard}
            // Nothing to throw away while the words are on their way: the save decides what stays.
            disabled={saving}
            className="h-[34px] rounded-full px-3.5 text-sm text-white/80 transition hover:bg-white/10 disabled:opacity-40"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={onSave}
            // A photo with no note can be saved as it is; only words the database would refuse hold Save back.
            disabled={!note.ok || !sig.ok || saving}
            className="h-[34px] rounded-full bg-gradient-to-br from-[#FFD700] to-[#FFA500] px-4 text-sm font-bold text-[#3a2300] transition hover:brightness-110 disabled:opacity-35 disabled:hover:brightness-100"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
