'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PhotoCredit } from '../tree/demoCredits';

/**
 * A small "Photo credits" text button that opens the list of authors and
 * licences. Quiet on purpose: it must not compete with the tree.
 */
export default function PhotoCredits({ credits, className = '' }: { credits: PhotoCredit[]; className?: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          // Keep the click from also closing an open photo on the tree.
          e.stopPropagation();
          setOpen(true);
        }}
        className={`text-[11px] font-light text-white/40 underline decoration-white/20 underline-offset-4 hover:text-white/70 ${className}`}
      >
        Photo credits
      </button>
      {open &&
        // On <body>: a transformed ancestor would otherwise trap `fixed`.
        createPortal(
          <div
            className="fixed inset-0 z-[300] flex items-end justify-center bg-black/60 p-4 sm:items-center"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="photo-credits-title"
              className="max-h-[80svh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/15 bg-[#001a13]/95 p-6 text-left font-sans text-white/80"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 id="photo-credits-title" className="text-lg text-white">
                Photo credits
              </h2>
              <p className="mt-1 text-xs font-light text-white/50">From Wikimedia Commons, resized for this tree.</p>
              <ol className="mt-4 space-y-3 text-sm font-light">
                {credits.map((c) => (
                  <li key={c.position}>
                    <a href={c.page} target="_blank" rel="noreferrer" className="text-white/90 underline decoration-white/25 underline-offset-4 hover:text-white">
                      {c.title}
                    </a>
                    <span className="block text-xs text-white/55">
                      {c.artist},{' '}
                      <a href={c.licenseUrl} target="_blank" rel="noreferrer" className="underline decoration-white/25 underline-offset-2 hover:text-white">
                        {c.license}
                      </a>
                    </span>
                  </li>
                ))}
              </ol>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="mt-5 rounded-full border border-white/20 bg-white/10 px-5 py-1.5 text-sm font-light text-white hover:bg-white/20"
              >
                Close
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
