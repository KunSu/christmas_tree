'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

/**
 * A metric's name that shows its one-line definition on hover, focus, click
 * or tap, with a link to the full definition on the 指标定义 screen.
 */
export default function MetricHelp({
  name,
  definition,
  href,
  id,
  className = '',
}: {
  /** Unique on the page: names the card for aria-controls. */
  id: string;
  name: string;
  definition: string;
  href: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cardId = `${id}-definition`;

  const show = () => {
    clearTimeout(hideTimer.current);
    setOpen(true);
  };
  const hideSoon = () => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setOpen(false), 150);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => () => clearTimeout(hideTimer.current), []);

  return (
    <span
      ref={wrapper}
      className={`relative inline-flex min-w-0 ${className}`}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') show();
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') hideSoon();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={cardId}
        // A click only opens: hover and focus have already opened it by the
        // time the click lands, so toggling would close it on the first one.
        // Escape, a press elsewhere or leaving the name closes it.
        onClick={show}
        onFocus={show}
        className="inline-flex min-w-0 cursor-help items-center gap-1.5 rounded text-left decoration-db-line2 decoration-dotted underline-offset-4 hover:underline"
      >
        <span className="min-w-0">{name}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-3.5 flex-none text-db-mfg2" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      </button>
      <span
        id={cardId}
        hidden={!open}
        className="absolute top-full left-0 z-50 mt-2 w-[min(300px,calc(100vw-48px))] rounded-[10px] border border-db-line2 bg-db-pop px-3.5 py-3 text-[12.5px] leading-relaxed font-normal text-db-fg2 shadow-xl"
      >
        <span className="mb-1 block font-semibold text-db-fg">{name}</span>
        <span className="mb-2.5 block">{definition}</span>
        <Link href={href} className="text-[12px] text-db-accent hover:underline">
          完整定义 →
        </Link>
      </span>
    </span>
  );
}
