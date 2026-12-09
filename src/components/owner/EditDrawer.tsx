'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ACCEPT } from '../../owner/image';
import { MAX_PHOTOS, SITE_FULL } from '../../owner/photoRules';
import type { OwnerPhoto } from '../../owner/photos';
import { DELETE_CHOICES, DELETED_TAKES_A_PLACE, KEEP_DELETED_DAYS, MAX_TREE_NAME, restoreState } from '../../owner/trees';
import { checkNewPin } from '../../owner/treePin';
import { PIN_LENGTH } from '../../tree/pin';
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
const RESTORE = 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5';
const LOCK = 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3';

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
  /** When the owner deleted the tree (ISO); null while it is up. */
  deletedAt: string | null;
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
  onDeleteTree: () => Promise<void>;
  /** Delete permanently: no way back, so the tree page is left behind. */
  onDeleteTreeNow: () => Promise<void>;
  onRestore: () => Promise<void>;
  /** Why the last restore was refused, in words. */
  restoreError: string | null;
  pending: Pending[];
  notices: string[];
  onDismissNotices: () => void;
  /** A deleted photo's files are still in Storage. */
  filesLeft: boolean;
  onRetryCleanup: () => Promise<void>;
  freshId: string | null;
  /** The tree's id, for the copy_link Event. */
  treeId: string;
  shareUrl: string;
  /** Visitors need a PIN to open the tree. */
  hasPin: boolean;
  /** Sets, changes or (null) removes the PIN; resolves to a sentence when it was not saved. */
  onSetPin: (pin: string | null) => Promise<string | null>;
}

/**
 * The owner's drawer, one place for adding and editing: right side on a
 * computer, a bottom sheet on a phone. The list is the tree's hanging order
 * (1 at the top) and reorders by dragging a row's grip.
 */
export default function EditDrawer(props: EditDrawerProps) {
  const { photos, open, deletedAt, pending, notices } = props;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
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
      setConfirmDelete(false);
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
      {/* Computer: the tab on the screen's right edge that opens the drawer
          (1px further out for the drawer's left border).
          Only the label is set vertically: under writing-mode, Tailwind's
          logical padding (py = padding-block) would turn sideways and squash
          the tab to the height of the word. */}
      <button
        type="button"
        onClick={props.onToggle}
        aria-expanded={false}
        className={`absolute -left-[calc(3rem+1px)] top-1/2 hidden w-12 -translate-y-1/2 flex-col items-center gap-2 rounded-l-[18px] border border-r-0 border-white/20 bg-[rgba(0,26,19,.86)] pb-4 pt-3.5 text-sm text-white shadow-[0_10px_30px_rgba(0,0,0,.4)] backdrop-blur-md transition-[opacity,visibility,background-color] hover:bg-[rgba(7,58,44,.95)] md:flex ${
          open ? 'invisible opacity-0' : 'visible opacity-100'
        }`}
      >
        <Icon d={PENCIL} className="h-4 w-4 text-[#FFD700]" />
        <span className="[writing-mode:vertical-rl]">Edit</span>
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

      {deletedAt ? (
        <DeletedPanel deletedAt={deletedAt} busy={busy} onRestore={() => run(props.onRestore)} error={props.restoreError} />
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

            <PinSection hasPin={props.hasPin} onSetPin={props.onSetPin} />

            <div className="flex justify-center pb-1.5 pt-3">
              {confirmDelete ? (
                <div className="w-full px-1 py-2.5 text-sm">
                  <p className="font-bold text-[#ffd0c6]">Delete this tree?</p>
                  <p className="mt-1 font-light text-white/70">
                    Its link stops opening right away. {DELETE_CHOICES} {DELETED_TAKES_A_PLACE}
                  </p>
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => setConfirmDelete(false)} className="h-[34px] rounded-full px-3.5 text-sm hover:bg-white/10">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(props.onDeleteTreeNow).then(() => setConfirmDelete(false))}
                      className="h-[34px] rounded-full border border-[#ff9b9b]/50 px-4 text-sm text-[#ffc9c9] hover:bg-[#ff6b6b]/15 disabled:opacity-50"
                    >
                      Delete permanently
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(props.onDeleteTree).then(() => setConfirmDelete(false))}
                      className="h-[34px] rounded-full bg-[#d9423f] px-4 text-sm text-white hover:bg-[#e5524f] disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] font-light text-white/55 transition hover:bg-[#ff6347]/10 hover:text-[#ffb4a5]"
                >
                  <Icon d={TRASH} /> Delete this tree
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
                treeId={props.treeId}
                label="Copy the link to this tree"
                text="Copy link"
                className="!h-[38px] flex-1 !border-transparent !bg-gradient-to-br from-[#FFD700] to-[#FFA500] !font-bold !text-[#3a2300]"
                onCopied={() => setCopied(true)}
              />
            </div>
            {copied && props.hasPin && (
              <p aria-live="polite" className="mt-2 text-center text-[13px] font-light text-[#ffe9a3]">
                Share the PIN separately
              </p>
            )}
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
        {open ? (
          <button type="button" onClick={onToggle} aria-label="Hide the edit panel" aria-expanded className={ICON_BTN}>
            {/* Down on a phone, right on a computer. */}
            <Icon d="M6 9l6 6 6-6" className="h-[18px] w-[18px] md:hidden" />
            <Icon d="M9 6l6 6-6 6" className="hidden h-[18px] w-[18px] md:block" />
          </button>
        ) : (
          // Phone: the closed sheet's way in. A computer has the tab instead.
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={false}
            className="inline-flex h-10 flex-none items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 text-sm text-white transition hover:bg-white/20 active:scale-95 md:hidden"
          >
            <Icon d={PENCIL} className="h-4 w-4 text-[#FFD700]" /> Edit
          </button>
        )}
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

/** Only digits, at most 4: what a PIN box keeps of what was typed or pasted (no maxLength: it would cut a pasted "PIN: 2412" short before the digits). */
const pinDigits = (value: string) => value.replace(/[^0-9]/g, '').slice(0, PIN_LENGTH);

/**
 * The tree's PIN: off, or on with Change and Remove. A new PIN is typed twice
 * before it is saved; visitors then need it to open the tree.
 */
function PinSection({ hasPin, onSetPin }: { hasPin: boolean; onSetPin: (pin: string | null) => Promise<string | null> }) {
  const [editing, setEditing] = useState(false);
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const close = () => {
    setEditing(false);
    setPin('');
    setAgain('');
    setError(null);
  };

  const save = async (value: string | null) => {
    setSaving(true);
    const problem = await onSetPin(value);
    setSaving(false);
    if (problem) return setError(problem);
    close();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = checkNewPin(pin, again);
    if (!check.ok) return setError(check.message);
    void save(check.pin);
  };

  const box =
    'h-[38px] w-full rounded-xl border border-white/20 bg-black/25 px-3 text-center font-mono text-lg tracking-[.5em] text-white outline-none focus:border-[#FFD700]';

  return (
    <section aria-label="PIN" className="mt-3 rounded-[14px] border border-white/10 bg-white/[.06] px-3 py-2.5 text-sm">
      <div className="flex items-center gap-2">
        <Icon d={LOCK} className={`h-4 w-4 flex-none ${hasPin ? 'text-[#FFD700]' : 'text-white/45'}`} />
        <p className="min-w-0 flex-1">
          <span className="font-bold text-white">PIN</span>{' '}
          <span className="font-light text-white/60">{hasPin ? 'On: visitors type it to open the tree.' : 'Off: anyone with the link can open the tree.'}</span>
        </p>
      </div>
      {editing ? (
        <form onSubmit={submit} className="mt-2.5 space-y-2" aria-label={hasPin ? 'Change the PIN' : 'Set a PIN'}>
          <div className="flex gap-2">
            <label className="flex-1">
              <span className="mb-1 block text-xs font-light text-white/60">New 4-digit PIN</span>
              <input
                value={pin}
                onChange={(e) => {
                  setPin(pinDigits(e.target.value));
                  setError(null);
                }}
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                autoFocus
                aria-label="New 4-digit PIN"
                className={box}
              />
            </label>
            <label className="flex-1">
              <span className="mb-1 block text-xs font-light text-white/60">Type it again</span>
              <input
                value={again}
                onChange={(e) => {
                  setAgain(pinDigits(e.target.value));
                  setError(null);
                }}
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                aria-label="Type the PIN again"
                className={box}
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="text-[13px] text-[#ff9b9b]">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="h-[34px] rounded-full px-3.5 text-sm hover:bg-white/10">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-[34px] rounded-full bg-gradient-to-br from-[#FFD700] to-[#FFA500] px-4 text-sm font-bold text-[#3a2300] disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save PIN'}
            </button>
          </div>
        </form>
      ) : (
        <>
          {error && (
            <p role="alert" className="mt-2 text-[13px] text-[#ff9b9b]">
              {error}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-2">
            {hasPin && (
              <button
                type="button"
                disabled={saving}
                onClick={() => save(null)}
                className="h-[34px] rounded-full px-3.5 text-sm font-light text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-50"
              >
                Remove PIN
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setError(null);
                setEditing(true);
              }}
              className="h-[34px] rounded-full border border-white/20 bg-white/10 px-4 text-sm text-white hover:bg-white/20"
            >
              {hasPin ? 'Change PIN' : 'Set a PIN'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** The drawer of a deleted tree: when it goes for good, and the way back. */
function DeletedPanel({ deletedAt, busy, onRestore, error }: { deletedAt: string; busy: boolean; onRestore: () => void; error: string | null }) {
  const { restorable, until } = restoreState(deletedAt, new Date());
  return (
    <div className="flex-1 overflow-auto px-3 pb-3">
      <div className="mx-1 my-5 rounded-[20px] border border-white/15 bg-white/[.06] p-6 text-center">
        <p className="text-xl font-bold text-[#ffe9a3]">You deleted this tree</p>
        <p className="mb-5 mt-1.5 font-light text-white/70">
          {restorable
            ? `Its link no longer opens. You can restore it until ${until}; after that it’s deleted for good.`
            : `It was deleted more than ${KEEP_DELETED_DAYS} days ago and is being removed for good.`}
        </p>
        {restorable && (
          <button
            type="button"
            disabled={busy}
            onClick={onRestore}
            className="inline-flex h-[38px] items-center gap-1.5 rounded-full bg-gradient-to-br from-[#FFD700] to-[#FFA500] px-5 text-sm font-bold text-[#3a2300] disabled:opacity-50"
          >
            <Icon d={RESTORE} /> Restore
          </button>
        )}
        {error && (
          <p role="alert" className="mt-3 text-[13px] text-[#ffc9c9]">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
