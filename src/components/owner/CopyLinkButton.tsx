'use client';

import React, { useEffect, useState } from 'react';
import { recordEvent } from '../../events/client';
import { GLASS_PILL } from '../glass';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older Safari or no permission: the hidden-textarea fallback.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

export default function CopyLinkButton({
  url,
  treeId,
  label,
  text = 'Copy',
  className = '',
  onCopied,
}: {
  url: string;
  /** The tree's id: the copy_link Event carries it and nothing else about the tree. */
  treeId: string;
  /** Accessible name. */
  label: string;
  /** Visible word when idle. */
  text?: string;
  className?: string;
  /** After a copy that worked. */
  onCopied?: () => void;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), 1800);
    return () => clearTimeout(t);
  }, [state]);

  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        const ok = await copyText(url);
        setState(ok ? 'copied' : 'failed');
        if (!ok) return;
        recordEvent('copy_link', undefined, { treeId });
        onCopied?.();
      }}
      className={`${GLASS_PILL} inline-flex shrink-0 items-center justify-center gap-1.5 px-4 py-1.5 text-sm ${
        state === 'copied' ? '!border-emerald-300/50 !bg-emerald-400/20' : ''
      } ${className}`}
    >
      {state === 'copied' ? (
        <svg aria-hidden className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      ) : (
        <svg aria-hidden className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V6a2 2 0 0 1 2-2h9" />
        </svg>
      )}
      <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : text}</span>
    </button>
  );
}
