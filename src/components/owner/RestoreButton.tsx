'use client';

import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { restoreTree } from '../../tree/collapse';
import { GLASS_PILL } from '../glass';

/**
 * Brings a collapsed tree back, then reloads the page so it shows the tree
 * (or the list) as visitors now see it. A failure stays on screen as a sentence.
 */
export default function RestoreButton({ treeId, label = 'Restore', className = '' }: { treeId: string; label?: string; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      await restoreTree(treeId);
      router.refresh();
    } catch {
      setError('Couldn’t restore the tree. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className={`flex flex-col items-start gap-1 ${className}`}>
      <button type="button" onClick={restore} disabled={busy} aria-label={label} className={`${GLASS_PILL} px-6 py-2 text-sm disabled:opacity-40 sm:text-base`}>
        {busy ? 'Restoring…' : 'Restore'}
      </button>
      {error && (
        <p role="alert" className="text-xs font-light text-[#ffb4a8]">
          {error}
        </p>
      )}
    </div>
  );
}
