'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { createClient } from '../../lib/supabase/client';
import { DELETE_CHOICES, DELETED_TAKES_A_PLACE, MAX_TREES, restoreState, TREE_LIMIT_NOTE, treesFull, type OwnedTree } from '../../owner/trees';
import { deleteTree, deleteTreePermanently } from '../../tree/deletion';
import { GLASS_PILL } from '../glass';
import GradientTitle from '../GradientTitle';
import CopyLinkButton from './CopyLinkButton';
import NameTreeForm from './NameTreeForm';
import RestoreButton from './RestoreButton';

/**
 * "Your trees", one row per tree: who it is for, the link to send, and the
 * way in. New trees are named first; the list holds at most three, deleted
 * ones in their 30 days included.
 */
export default function TreeLedger({ trees, origin }: { trees: OwnedTree[]; origin: string }) {
  const router = useRouter();
  const [naming, setNaming] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<OwnedTree | null>(null);
  const [removing, setRemoving] = useState<OwnedTree | null>(null);
  const full = treesFull(trees);

  useEffect(() => {
    if (!naming) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNaming(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [naming]);

  const closeDelete = () => setDeleting(null);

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
          {full && <p className="text-xs font-light text-white/55">{TREE_LIMIT_NOTE}</p>}
        </div>
      </header>

      <ul className="mt-8 space-y-4">
        {trees.map((t) => (
          <TreeRow
            key={t.id}
            tree={t}
            url={`${origin}/t/${t.slug}`}
            flash={flash === t.slug}
            onDelete={() => setDeleting(t)}
            onDeleteNow={() => setRemoving(t)}
          />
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

      {deleting && (
        <DeleteConfirm
          tree={deleting}
          onCancel={closeDelete}
          onDone={() => {
            closeDelete();
            router.refresh();
          }}
        />
      )}

      {removing && (
        <DeleteNowConfirm
          tree={removing}
          onCancel={() => setRemoving(null)}
          onDone={() => {
            setRemoving(null);
            router.refresh();
          }}
        />
      )}
    </main>
  );
}

/** The modal both delete boxes share: a title, words, an error line and the buttons. */
function ConfirmDialog({
  label,
  title,
  busy,
  error,
  onCancel,
  children,
  actions,
}: {
  label: string;
  title: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center" onClick={() => !busy && onCancel()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="w-full max-w-md rounded-3xl border border-white/15 bg-[#001a13]/95 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <GradientTitle as="h2" className="text-3xl sm:text-4xl">
          {title}
        </GradientTitle>
        <p className="mt-3 font-light leading-relaxed text-white/70">{children}</p>
        <p role="alert" className="mt-3 min-h-5 text-xs font-light text-[#ffb4a8]">
          {error}
        </p>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className="rounded-full px-4 py-2 text-sm font-light text-white/60 transition hover:text-white">
            Cancel
          </button>
          {actions}
        </div>
      </div>
    </div>
  );
}

/**
 * "Delete this tree?": says what each button does before anything changes.
 * Delete keeps the tree 30 days (it still takes a place); Delete permanently
 * is the one confirmation for removing it at once, so it acts right away.
 */
function DeleteConfirm({ tree, onCancel, onDone }: { tree: OwnedTree; onCancel: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState<'delete' | 'permanent' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: 'delete' | 'permanent') => {
    setBusy(kind);
    setError(null);
    const result = kind === 'delete' ? await deleteTree(tree.id) : await deleteTreePermanently(tree.id);
    if (result.ok) return onDone();
    setError(result.message);
    setBusy(null);
  };

  return (
    <ConfirmDialog label={`Delete the tree for ${tree.name}`} title="Delete this tree?" busy={busy !== null} error={error} onCancel={onCancel}
      actions={
        <>
          <button type="button" onClick={() => run('permanent')} disabled={busy !== null} className="rounded-full border border-[#ff9b9b]/40 px-5 py-2 text-sm text-[#ffc9c9] transition hover:bg-[#ff6b6b]/15 disabled:opacity-40">
            {busy === 'permanent' ? 'Deleting…' : 'Delete permanently'}
          </button>
          <button type="button" onClick={() => run('delete')} disabled={busy !== null} className={`${GLASS_PILL} px-6 py-2 text-sm disabled:opacity-40`}>
            {busy === 'delete' ? 'Deleting…' : 'Delete'}
          </button>
        </>
      }
    >
      The link to the tree for {tree.name} stops opening right away. {DELETE_CHOICES} {DELETED_TAKES_A_PLACE}
    </ConfirmDialog>
  );
}

/** "Delete this tree for good?" from the list: one confirmation, then it goes. */
function DeleteNowConfirm({ tree, onCancel, onDone }: { tree: OwnedTree; onCancel: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const result = await deleteTreePermanently(tree.id);
    if (result.ok) return onDone();
    setError(result.message);
    setBusy(false);
  };

  return (
    <ConfirmDialog label={`Delete the tree for ${tree.name} permanently`} title="Delete this tree for good?" busy={busy} error={error} onCancel={onCancel}
      actions={
        <button type="button" onClick={confirm} disabled={busy} className="rounded-full border border-[#ff9b9b]/40 px-5 py-2 text-sm text-[#ffc9c9] transition hover:bg-[#ff6b6b]/15 disabled:opacity-40">
          {busy ? 'Deleting…' : 'Delete permanently'}
        </button>
      }
    >
      The tree for {tree.name}, its photos and its notes are deleted right now and can’t be restored. It stops taking one of your {MAX_TREES} places.
    </ConfirmDialog>
  );
}

function TreeRow({
  tree,
  url,
  flash,
  onDelete,
  onDeleteNow,
}: {
  tree: OwnedTree;
  url: string;
  flash: boolean;
  onDelete: () => void;
  onDeleteNow: () => void;
}) {
  // Drawn on the server and in the browser; the date is in UTC so both agree.
  const restore = tree.deletedAt ? restoreState(tree.deletedAt, new Date()) : null;
  const [copied, setCopied] = useState(false);
  return (
    <li
      aria-label={`For ${tree.name}`}
      className={`min-w-0 rounded-3xl border border-white/15 bg-white/5 p-4 backdrop-blur-md transition sm:p-5 ${
        flash ? 'ring-2 ring-[#FFD700]/70' : ''
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <div className="flex min-w-0 items-center gap-3 sm:w-56 sm:shrink-0">
          <h2 className={`min-w-0 break-words text-xl font-bold leading-tight ${restore ? 'text-white/55' : 'text-white'}`}>For {tree.name}</h2>
          {tree.hasPin && (
            <svg role="img" aria-label="Has a PIN" viewBox="0 0 24 24" className="h-4 w-4 flex-none text-[#FFD700]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <title>Has a PIN</title>
              <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
            </svg>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {restore ? (
            <div className="text-sm font-light text-white/60">
              <span className="inline-block whitespace-nowrap rounded-full border border-[#FFD700]/30 bg-[#FFD700]/10 px-3 py-0.5 text-xs text-[#FFD700]">
                {restore.restorable ? `Deleted · restorable until ${restore.until}` : 'Deleted for good soon'}
              </span>
              <p className="mt-1.5">The link won’t open. It still takes one of your {MAX_TREES} places until it’s gone for good.</p>
            </div>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-2 rounded-full border border-white/15 bg-black/25 py-1 pl-4 pr-1">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-white/65" title={url}>
                  {url.replace(/^https?:\/\//, '')}
                </span>
                <CopyLinkButton url={url} treeId={tree.id} label={`Copy the link for ${tree.name}`} onCopied={() => setCopied(true)} />
              </div>
              {copied && tree.hasPin && (
                <p aria-live="polite" className="mt-1.5 pl-4 text-xs font-light text-[#ffe9a3]">
                  Share the PIN separately
                </p>
              )}
            </>
          )}
        </div>
        {restore ? (
          <div className="flex items-start gap-2 self-start sm:self-auto">
            {restore.restorable && <RestoreButton treeId={tree.id} label={`Restore the tree for ${tree.name}`} className="sm:max-w-[12rem]" />}
            <button
              type="button"
              onClick={onDeleteNow}
              aria-label={`Delete the tree for ${tree.name} permanently`}
              className="rounded-full px-4 py-2 text-sm font-light text-white/55 transition hover:text-white sm:text-base"
            >
              Delete permanently
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Link href={`/t/${tree.slug}`} className={`${GLASS_PILL} px-6 py-2 text-center text-sm sm:text-base`}>
              Open tree
            </Link>
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Delete the tree for ${tree.name}`}
              className="rounded-full px-4 py-2 text-sm font-light text-white/55 transition hover:text-white"
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
