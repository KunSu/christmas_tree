'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ACCEPT } from '../../owner/image';
import { MAX_PHOTOS, SITE_FULL } from '../../owner/photoRules';
import type { OwnerPhoto } from '../../owner/photos';
import { MAX_TREE_NAME } from '../../owner/trees';
import { usePresetStyle } from '../../tree/TreeContext';
import CopyLinkButton from './CopyLinkButton';
import PhotoEditor, { type Draft } from './PhotoEditor';
import { useDragReorder } from './useDragReorder';

/** A picked file on its way onto the tree. */
export interface Pending {
  key: string;
  name: string;
  step: 'waiting' | 'preparing' | 'uploading';
}

const PANEL = 'bg-[rgba(0,26,19,.86)] backdrop-blur-[18px] border-white/15 shadow-[0_20px_60px_rgba(0,0,0,.5)]';
const ICON_BTN =
  'grid h-10 w-10 flex-none place-items-center rounded-full text-[#cfe8dc] transition hover:bg-white/10 hover:text-white md:h-9 md:w-9';

const Icon = ({ d, className = 'h-[18px] w-[18px]' }: { d: string; className?: string }) => (
  <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const PENCIL = 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4';
const TRASH = 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v7M14 10v7';
const PLUS = 'M12 5v14M5 12h14';
const FOLD = 'M5 9l7 7 7-7M5 4h14';
const RESTORE = 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5';

function Grip() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor">
      {[6, 12, 18].map((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />))}
    </svg>
  );
}

export interface EditDrawerProps {
  treeName: string;
  photos: OwnerPhoto[];
  urlsOf: (p: OwnerPhoto) => { thumb: string; full: string };
  open: boolean;
  onToggle: () => void;
  collapsed: boolean;
  expandedId: string | null;
  onExpand: (id: string) => void;
  drafts: Record<string, Draft>;
  draftOf: (p: OwnerPhoto) => Draft;
  onDraft: (p: OwnerPhoto, d: Draft) => void;
  onDiscard: (p: OwnerPhoto) => void;
  savingId: string | null;
  onSave: (p: OwnerPhoto) => void;
  onDelete: (p: OwnerPhoto) => Promise<void>;
  onMove: (from: number, to: number) => void;
  onAddFiles: (files: File[]) => void;
  /** Resolves to a sentence when the name was not saved. */
  onRename: (name: string) => Promise<string | null>;
  onCollapse: () => Promise<void>;
  onRestore: () => Promise<void>;
  pending: Pending[];
  notices: string[];
  onDismissNotices: () => void;
  /** A deleted photo's files are still in Storage. */
  filesLeft: boolean;
  onRetryCleanup: () => Promise<void>;
  freshId: string | null;
  shareUrl: string;
}

/**
 * The owner's drawer, one place for adding and editing: right side on a
 * computer, a bottom sheet on a phone. The list is the tree's hanging order
 * (1 at the top) and reorders by dragging a row's grip.
 */
export default function EditDrawer(props: EditDrawerProps) {
  const { photos, open, collapsed, pending, notices } = props;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmCollapse, setConfirmCollapse] = useState(false);
  const [busy, setBusy] = useState(false);
  const full = photos.length + pending.length >= MAX_PHOTOS;
  const drag = useDragReorder({ count: photos.length, onMove: props.onMove, scrollerRef, listRef });
  const focusAfterMove = useRef<string | null>(null);

  useEffect(() => {
    const id = focusAfterMove.current;
    if (!id) return;
    focusAfterMove.current = null;
    listRef.current?.querySelector<HTMLElement>(`[data-grip="${id}"]`)?.focus();
  }, [photos]);

  useEffect(() => {
    if (!props.freshId) return;
    const el = listRef.current?.querySelector(`[data-row="${props.freshId}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [props.freshId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setDeletingId(null);
      setConfirmCollapse(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      aria-label="Edit this tree"
      className={`fixed inset-x-0 bottom-0 z-[120] flex h-[var(--sheet)] flex-col rounded-t-3xl border-t transition-[transform,height] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] md:inset-x-auto md:inset-y-0 md:right-0 md:h-auto md:w-[400px] md:rounded-none md:border-l md:border-t-0 ${PANEL} ${
        open ? 'translate-y-0 md:translate-x-0' : 'translate-y-[calc(100%-4rem)] md:translate-x-full md:translate-y-0'
      }`}
    >
      {/* Computer: the tab that brings the drawer back. */}
      <button
        type="button"
        onClick={props.onToggle}
        aria-label="Show the edit panel"
        tabIndex={open ? -1 : 0}
        className={`absolute -left-[46px] top-1/2 hidden w-[46px] -translate-y-1/2 items-center justify-center gap-2 rounded-l-[18px] border border-r-0 border-white/20 bg-[rgba(0,26,19,.86)] py-[18px] text-sm text-white backdrop-blur-md [writing-mode:vertical-rl] md:flex ${
          open ? 'pointer-events-none opacity-0' : 'opacity-100'
        }`}
      >
        Edit
      </button>
      <div aria-hidden className="absolute left-1/2 top-[7px] h-1 w-[38px] -translate-x-1/2 rounded bg-white/30 md:hidden" />

      <Header {...props} />
      <style jsx global>{`
        @keyframes photo-fresh {
          from {
            box-shadow: 0 0 0 0 rgba(255, 215, 0, 0.8);
          }
          to {
            box-shadow: 0 0 0 14px rgba(255, 215, 0, 0);
          }
        }
      `}</style>

      {collapsed ? (
        <div className="flex-1 overflow-auto px-3 pb-3">
          <div className="mx-1 my-5 rounded-[20px] border border-white/15 bg-white/[.06] p-6 text-center">
            <p className="text-xl font-bold text-[#ffe9a3]">Your tree is collapsed</p>
            <p className="mb-5 mt-1.5 font-light text-white/70">Only you can see it now. People with the link see that it’s been put away.</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(props.onRestore)}
              className="inline-flex h-[38px] items-center gap-1.5 rounded-full bg-gradient-to-br from-[#FFD700] to-[#FFA500] px-5 text-sm font-bold text-[#3a2300] disabled:opacity-50"
            >
              <Icon d={RESTORE} /> Restore
            </button>
          </div>
        </div>
      ) : (
        <>
          <div ref={scrollerRef} className="min-h-0 flex-1 overflow-auto px-3 pb-2 [overscroll-behavior:contain]">
            {notices.length > 0 && (
              <div role="alert" className="mt-1.5 flex items-start gap-2 rounded-2xl border border-[#ff9b9b]/40 bg-[#ff6b6b]/10 px-3 py-2 text-[13px] text-[#ffc9c9]">
                <div className="flex-1 space-y-1">
                  {notices.map((n) => (
                    <p key={n} className={n === SITE_FULL ? 'text-base font-bold text-[#ffe9a3]' : ''}>
                      {n}
                    </p>
                  ))}
                </div>
                <button type="button" onClick={props.onDismissNotices} aria-label="Dismiss" className="-m-1 rounded-full p-1 text-white/60 hover:text-white">
                  <Icon d="M6 6l12 12M18 6L6 18" className="h-4 w-4" />
                </button>
              </div>
            )}

            {props.filesLeft && (
              <div role="alert" className="mt-1.5 rounded-2xl border border-[#ff9b9b]/40 bg-[#ff6b6b]/10 px-3 py-2 text-[13px] text-[#ffc9c9]">
                <p>The photo is off your tree, but its files weren’t removed from storage.</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(props.onRetryCleanup)}
                  aria-label="Try removing the files again"
                  className="mt-1.5 h-[30px] rounded-full border border-white/25 px-3 text-[13px] text-white hover:bg-white/10 disabled:opacity-50"
                >
                  Try again
                </button>
              </div>
            )}

            {photos.length === 0 && pending.length === 0 ? (
              <p className="px-2 py-5 text-center text-sm text-white/60">Add your first photo. It hangs at the top of the tree.</p>
            ) : (
              <ol ref={listRef} aria-label="Photos in hanging order" className="relative flex flex-col gap-1.5 pt-1.5">
                {photos.map((p, i) => (
                  <PhotoRow
                    key={p.id}
                    index={i}
                    photo={p}
                    props={props}
                    deleting={deletingId === p.id}
                    onAskDelete={() => setDeletingId(deletingId === p.id ? null : p.id)}
                    onCancelDelete={() => setDeletingId(null)}
                    onConfirmDelete={() => run(() => props.onDelete(p)).then(() => setDeletingId(null))}
                    busy={busy}
                    offset={drag.offsetOf(i)}
                    dragging={drag.dragging === i}
                    sorting={drag.dragging !== null}
                    onGripDown={(e) => drag.start(i, e)}
                    onGripKey={(e) => {
                      focusAfterMove.current = p.id;
                      drag.onKeyDown(i, e);
                    }}
                  />
                ))}
                {pending.map((p) => (
                  <li key={p.key} className="flex items-center gap-3 rounded-[14px] border border-dashed border-white/20 bg-white/[.04] px-3 py-2.5 text-sm text-white/70">
                    <span aria-hidden className="h-4 w-4 flex-none animate-spin rounded-full border-2 border-white/25 border-t-[#FFD700]" />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="flex-none text-xs font-light text-white/50">
                      {p.step === 'waiting' ? 'Waiting' : p.step === 'preparing' ? 'Shrinking…' : 'Hanging it…'}
                    </span>
                  </li>
                ))}
              </ol>
            )}

            <div className="flex justify-center pb-1.5 pt-3">
              {confirmCollapse ? (
                <div className="w-full px-1 py-2.5 text-sm">
                  <p className="font-bold text-[#ffd0c6]">Collapse this tree?</p>
                  <p className="mt-1 font-light text-white/70">People with the link will see it’s been put away. You can restore it any time.</p>
                  <div className="mt-3 flex justify-end gap-2">
                    <button type="button" onClick={() => setConfirmCollapse(false)} className="h-[34px] rounded-full px-3.5 text-sm hover:bg-white/10">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(props.onCollapse).then(() => setConfirmCollapse(false))}
                      className="h-[34px] rounded-full bg-[#d9423f] px-4 text-sm text-white hover:bg-[#e5524f] disabled:opacity-50"
                    >
                      Collapse
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmCollapse(true)}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] font-light text-white/55 transition hover:bg-[#ff6347]/10 hover:text-[#ffb4a5]"
                >
                  <Icon d={FOLD} /> Collapse this tree
                </button>
              )}
            </div>
          </div>

          <div className="flex-none border-t border-white/10 px-3 pb-[max(14px,env(safe-area-inset-bottom))] pt-2.5">
            {full && (
              <p className="mb-2 text-center text-[13px] font-light text-[#ffd9a8]">
                This tree holds {MAX_PHOTOS} photos. Delete one to add another.
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={full}
                onClick={() => pickerRef.current?.click()}
                className="inline-flex h-[38px] flex-1 items-center justify-center gap-1.5 rounded-full border border-white/20 bg-white/10 text-sm text-white transition hover:bg-white/20 disabled:opacity-45 disabled:hover:bg-white/10"
              >
                <Icon d={PLUS} /> {full ? 'Tree is full' : 'Add photos'}
              </button>
              <CopyLinkButton
                url={props.shareUrl}
                label="Copy the link to this tree"
                text="Copy link"
                className="!h-[38px] flex-1 !border-transparent !bg-gradient-to-br from-[#FFD700] to-[#FFA500] !font-bold !text-[#3a2300]"
              />
            </div>
            <input
              ref={pickerRef}
              type="file"
              accept={ACCEPT}
              multiple
              hidden
              aria-label="Choose photos"
              data-testid="photo-picker"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                props.onAddFiles(files);
              }}
            />
          </div>
        </>
      )}
    </aside>
  );
}

function Header({ treeName, photos, open, onToggle, onRename, pending }: EditDrawerProps) {
  const [value, setValue] = useState(treeName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const count = photos.length;

  const commit = async () => {
    if (value.trim() === '') {
      setValue(treeName);
      setError(null);
      return;
    }
    setSaving(true);
    const problem = await onRename(value);
    setSaving(false);
    setError(problem);
    if (!problem) setValue(value.trim());
  };

  return (
    <div className="flex-none px-3 pl-4 pt-3.5 md:pt-2">
      <div
        className="flex min-h-11 items-center gap-1.5 md:min-h-[52px]"
        onClick={(e) => {
          // Phone: the closed sheet's header opens it.
          if (!open && !(e.target as HTMLElement).closest('input,button')) onToggle();
        }}
      >
        <label className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="text-xl font-bold text-[#ffe9a3]/70">For</span>
          <input
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') {
                setValue(treeName);
                setError(null);
              }
            }}
            disabled={saving}
            maxLength={MAX_TREE_NAME + 10}
            spellCheck={false}
            autoComplete="off"
            aria-label="Who the tree is for"
            aria-invalid={!!error}
            className={`min-w-0 flex-1 rounded-none border-0 border-b border-dashed bg-transparent py-0.5 text-xl font-bold leading-snug text-[#ffe9a3] outline-none hover:border-white/60 focus:border-solid focus:border-[#FFD700] ${
              error ? 'border-[#ff6b6b] text-[#ffb4b4]' : 'border-white/30'
            }`}
          />
        </label>
        <span aria-label={`${count} of ${MAX_PHOTOS} photos`} className={`flex-none whitespace-nowrap text-sm tabular-nums ${count >= MAX_PHOTOS ? 'text-[#ffd9a8]' : 'text-white/65'}`}>
          <b className="text-xl font-bold text-[#FFD700]">{count}</b> / {MAX_PHOTOS}
          {pending.length > 0 && <span className="sr-only">, {pending.length} on the way</span>}
        </span>
        <button type="button" onClick={onToggle} aria-label={open ? 'Hide the edit panel' : 'Show the edit panel'} aria-expanded={open} className={ICON_BTN}>
          {/* Down / right to hide, up / left to show. */}
          <Icon d={open ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'} className="h-[18px] w-[18px] md:hidden" />
          <Icon d={open ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} className="hidden h-[18px] w-[18px] md:block" />
        </button>
      </div>
      {error && (
        <p role="alert" className="pb-1.5 text-[13px] text-[#ff9b9b]">
          {error}
        </p>
      )}
    </div>
  );
}

function PhotoRow({
  index,
  photo,
  props,
  deleting,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
  busy,
  offset,
  dragging,
  sorting,
  onGripDown,
  onGripKey,
}: {
  index: number;
  photo: OwnerPhoto;
  props: EditDrawerProps;
  deleting: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  busy: boolean;
  offset: number;
  dragging: boolean;
  sorting: boolean;
  onGripDown: (e: React.PointerEvent) => void;
  onGripKey: (e: React.KeyboardEvent) => void;
}) {
  const preset = usePresetStyle();
  const n = index + 1;
  const open = props.expandedId === photo.id;
  const draft = props.drafts[photo.id] ?? props.draftOf(photo);
  const dirty = photo.id in props.drafts;
  const note = (photo.caption ?? '').replace(/\n/g, ' ');
  const urls = props.urlsOf(photo);

  return (
    <li
      data-row={photo.id}
      aria-label={`Photo ${n}`}
      className={`relative rounded-[14px] border ${
        deleting ? 'border-[#ff6347]/65 bg-[#e5484d]/10' : open ? 'border-[#FFD700]/45 bg-[#FFD700]/[.07]' : 'border-white/10 bg-white/[.06]'
      } ${dragging ? 'z-50 !bg-[#073a2c] shadow-[0_16px_38px_rgba(0,0,0,.6)]' : ''} ${props.freshId === photo.id && !sorting ? 'animate-[photo-fresh_1.2s_ease-out]' : ''}`}
      style={{
        transform: offset ? `translateY(${offset}px)${dragging ? ' scale(1.02)' : ''}` : undefined,
        transition: dragging ? 'none' : sorting ? 'transform .18s ease' : undefined,
      }}
    >
      <div className="flex items-center gap-2 py-1.5 pl-0.5 pr-1.5">
        <button
          type="button"
          data-grip={photo.id}
          aria-label={`Move photo ${n}. Drag, or use the up and down arrow keys.`}
          onPointerDown={onGripDown}
          onKeyDown={onGripKey}
          onContextMenu={(e) => e.preventDefault()}
          className={`grid h-[46px] w-[30px] flex-none touch-none select-none place-items-center rounded-lg text-white/50 hover:bg-white/10 hover:text-white [-webkit-touch-callout:none] ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <Grip />
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local or Storage thumbnail */}
        <img
          src={urls.thumb}
          alt=""
          draggable={false}
          className="h-[50px] w-10 flex-none rounded border-2 border-b-[5px] object-cover"
          style={{ borderColor: preset.frameColor, background: preset.frameColor }}
        />
        <button type="button" onClick={() => props.onExpand(photo.id)} aria-expanded={open} className="min-w-0 flex-1 text-left">
          <span className={`block truncate text-[14.5px] leading-snug ${note ? '' : 'font-light text-white/40'}`}>{note || 'No note'}</span>
          <span className="mt-0.5 block truncate text-xs font-light text-white/50">
            <b className="font-normal text-[#FFD700]">{n}</b>
            {photo.signedBy ? ` · ${photo.signedBy}` : ''}
            {dirty && <em className="not-italic text-[#ffd166]"> · not saved</em>}
          </span>
        </button>
        <button type="button" onClick={() => props.onExpand(photo.id)} aria-label={`Edit photo ${n}`} aria-expanded={open} className={ICON_BTN}>
          <Icon d={PENCIL} />
        </button>
        <button type="button" onClick={onAskDelete} aria-label={`Delete photo ${n}`} className={`${ICON_BTN} hover:!bg-[#e5484d]/30 hover:!text-[#ffb4a5]`}>
          <Icon d={TRASH} />
        </button>
      </div>

      {open && (
        <div className="px-3 pb-3 pt-1">
          <PhotoEditor
            imageUrl={urls.thumb}
            draft={draft}
            dirty={dirty}
            saving={props.savingId === photo.id}
            onChange={(d) => props.onDraft(photo, d)}
            onSave={() => props.onSave(photo)}
            onDiscard={() => props.onDiscard(photo)}
          />
        </div>
      )}

      {deleting && (
        <div className="px-3 pb-3 pt-1 text-sm">
          <p className="font-bold text-[#ffd0c6]">Delete this photo?</p>
          <p className="mt-1 font-light text-white/70">It comes off the tree for good.</p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={onCancelDelete} className="h-[34px] rounded-full px-3.5 text-sm hover:bg-white/10">
              Keep
            </button>
            <button type="button" disabled={busy} onClick={onConfirmDelete} className="h-[34px] rounded-full bg-[#d9423f] px-4 text-sm text-white hover:bg-[#e5524f] disabled:opacity-50">
              Delete
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
