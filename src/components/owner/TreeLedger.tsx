'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { createClient } from '../../lib/supabase/client';
import { MAX_TREES, type OwnedTree } from '../../owner/trees';
import { GLASS_PILL } from '../glass';
import GradientTitle from '../GradientTitle';
import CopyLinkButton from './CopyLinkButton';
import NameTreeForm from './NameTreeForm';

/**
 * "Your trees", one row per tree: who it is for, the link to send, and the
 * way in. New trees are named first; the list holds at most three.
 */
export default function TreeLedger({ trees, origin }: { trees: OwnedTree[]; origin: string }) {
  const router = useRouter();
  const [naming, setNaming] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const full = trees.length >= MAX_TREES;

  useEffect(() => {
    if (!naming) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNaming(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [naming]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1500);
    return () => clearTimeout(t);
  }, [flash]);

  const signOut = async () => {
    await createClient().auth.signOut();
    router.replace('/');
    router.refresh();
  };

  return (
    <main className="mx-auto max-w-4xl px-5 pb-10 pt-8 sm:px-8 sm:pt-12">
      <div className="flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 text-sm font-light text-white/70 hover:text-white">
          <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="#FFFACD">
            <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
          </svg>
          Christmas Tree
        </Link>
        <button type="button" onClick={signOut} className={`${GLASS_PILL} px-4 py-1 text-xs`}>
          Sign out
        </button>
      </div>

      <header className="mt-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <GradientTitle className="text-4xl sm:text-5xl md:text-6xl">Your trees</GradientTitle>
          <p className="mt-3 font-light text-white/60">A tree for each person you care about.</p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <button
            type="button"
            onClick={() => setNaming(true)}
            disabled={full}
            className={`${GLASS_PILL} inline-flex items-center gap-2 px-6 py-2 text-sm sm:text-base disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white/10 disabled:active:scale-100`}
          >
            <svg aria-hidden className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            New tree
          </button>
          {full && <p className="text-xs font-light text-white/55">You can have up to 3 trees.</p>}
        </div>
      </header>

      <ul className="mt-8 space-y-4">
        {trees.map((t) => (
          <TreeRow key={t.id} tree={t} url={`${origin}/t/${t.slug}`} flash={flash === t.slug} />
        ))}
      </ul>

      <footer className="mt-16 text-center text-xs font-light text-white/40">A MinionAI project</footer>

      {naming && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center"
          onClick={() => setNaming(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="New tree"
            className="w-full max-w-md rounded-3xl border border-white/15 bg-[#001a13]/95 p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <NameTreeForm
              onCancel={() => setNaming(false)}
              onCreated={(tree) => {
                setNaming(false);
                setFlash(tree.slug);
                router.refresh();
              }}
            />
          </div>
        </div>
      )}
    </main>
  );
}

function TreeRow({ tree, url, flash }: { tree: OwnedTree; url: string; flash: boolean }) {
  return (
    <li
      aria-label={`For ${tree.name}`}
      className={`min-w-0 rounded-3xl border border-white/15 bg-white/5 p-4 backdrop-blur-md transition sm:p-5 ${
        flash ? 'ring-2 ring-[#FFD700]/70' : ''
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <div className="flex min-w-0 items-center gap-3 sm:w-56 sm:shrink-0">
          <h2 className="min-w-0 break-words text-xl font-bold leading-tight text-white">For {tree.name}</h2>
          {tree.collapsed && (
            <span className="shrink-0 rounded-full border border-[#FFD700]/30 bg-[#FFD700]/10 px-3 py-0.5 text-xs text-[#FFD700]">
              Collapsed
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {tree.collapsed ? (
            <p className="text-sm font-light text-white/50">The link won’t open while the tree is collapsed.</p>
          ) : (
            <div className="flex min-w-0 items-center gap-2 rounded-full border border-white/15 bg-black/25 py-1 pl-4 pr-1">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-white/65" title={url}>
                {url.replace(/^https?:\/\//, '')}
              </span>
              <CopyLinkButton url={url} label={`Copy the link for ${tree.name}`} />
            </div>
          )}
        </div>
        {!tree.collapsed && (
          <Link href={`/t/${tree.slug}`} className={`${GLASS_PILL} self-start px-6 py-2 text-center text-sm sm:self-auto sm:text-base`}>
            Open tree
          </Link>
        )}
      </div>
    </li>
  );
}
