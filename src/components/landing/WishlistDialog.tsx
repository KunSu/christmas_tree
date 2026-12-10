'use client';

import React, { useEffect, useRef, useState } from 'react';
import { recordEvent } from '../../events/client';
import { GLASS_PILL } from '../glass';
import WishlistForm from './WishlistForm';
import { WISHLIST_COPY } from './wishlistCopy';

/**
 * The landing page's wish list: one sentence and a button that opens the form
 * in a modal. It is a native <dialog> opened with showModal(), which makes the
 * page behind inert, closes on Esc and keeps Tab inside. Added here: a click on
 * the backdrop closes it, the page behind does not scroll, the first field gets
 * the focus and the button gets it back, and on a phone the box is as tall as
 * what is left above the keyboard, so it scrolls and the field being typed in
 * stays in view.
 */
export default function WishlistDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // A press that starts inside the box and ends on the backdrop (dragging a selection) is not a click on the backdrop.
  const pressedBackdrop = useRef(false);
  const [done, setDone] = useState(false);

  const open = () => {
    const el = dialog.current;
    if (!el || el.open) return;
    recordEvent('wishlist_open');
    document.body.style.overflow = 'hidden';
    el.showModal();
    el.querySelector<HTMLElement>('input[name="first_name"]')?.focus();
  };
  const close = () => dialog.current?.close();

  // Runs for every way of closing: the close button, Esc and the backdrop.
  const closed = () => {
    document.body.style.overflow = '';
    opener.current?.focus();
  };

  // Follow the visible height: a phone's keyboard shrinks the visual viewport, not the layout one.
  useEffect(() => {
    const el = dialog.current;
    const viewport = window.visualViewport;
    if (!el || !viewport) return;
    const fit = () => el.style.setProperty('--visible-height', `${viewport.height}px`);
    fit();
    viewport.addEventListener('resize', fit);
    return () => viewport.removeEventListener('resize', fit);
  }, []);

  // Leaving the page with the dialog open must not leave the page locked.
  useEffect(() => () => void (document.body.style.overflow = ''), []);

  return (
    <>
      <p className="mb-5 text-balance text-base font-light leading-relaxed text-white/75">{WISHLIST_COPY.notice}</p>
      <button ref={opener} type="button" onClick={open} className={`${GLASS_PILL} h-11 px-7 text-base`}>
        {WISHLIST_COPY.open}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="wishlist-title"
        onClose={closed}
        onPointerDown={(e) => (pressedBackdrop.current = e.target === e.currentTarget)}
        onClick={(e) => {
          if (e.target === e.currentTarget && pressedBackdrop.current) close();
        }}
        className="m-auto max-h-[min(var(--visible-height,100dvh),100dvh)] w-[calc(100%-2rem)] max-w-[460px] overflow-y-auto overscroll-contain rounded-3xl border border-white/20 bg-[#06251c]/70 p-0 text-left text-white shadow-2xl backdrop-blur-xl backdrop:bg-black/60 backdrop:backdrop-blur-sm">
        <div className="relative px-6 pb-7 pt-6 sm:px-8">
          <h2 id="wishlist-title" className="pr-10 text-xl font-light text-white/95">
            {WISHLIST_COPY.open}
          </h2>
          {!done && (
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-white/10 text-white/80 transition hover:bg-white/20">
              <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          )}
          <div className="mt-5">
            <WishlistForm onDone={() => setDone(true)} onClose={close} />
          </div>
        </div>
      </dialog>
    </>
  );
}
