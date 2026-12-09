'use client';

import { useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { recordEvent } from '../../events/client';
import { PrepareError, preparePhoto } from '../../owner/image';
import type { OwnedTreeForEdit } from '../../owner/loadOwnedTree';
import { MAX_PHOTOS, noteForDb, SITE_FULL, signatureForDb, TREE_FULL } from '../../owner/photoRules';
import {
  addPhoto,
  deletePhoto,
  listPhotos,
  removeFiles,
  renameTree,
  reorderPhotos,
  savePhotoText,
  sweepOrphans,
  type OwnerPhoto,
} from '../../owner/photos';
import { validateTreeName } from '../../owner/trees';
import { setTreePin } from '../../owner/treePin';
import { useStore } from '../../store/useStore';
import { deleteTree, deleteTreePermanently, restoreTree } from '../../tree/deletion';
import { PRESET_STYLES } from '../../tree/presets';
import { TreeProvider } from '../../tree/TreeContext';
import { storagePublicUrl } from '../../tree/lookup';
import type { Tree } from '../../tree/types';
import TreeView from '../TreeView';
import EditDrawer, { type Pending } from './EditDrawer';
import type { Draft } from './PhotoEditor';
import { moveItem } from './useDragReorder';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;

const prepareMessage = (file: File, e: unknown): string => {
  const reason = e instanceof PrepareError ? e.reason : 'unreadable';
  if (reason === 'too-large') return `“${file.name}” is over 10 MB. Pick a smaller photo.`;
  if (reason === 'unsupported') return `“${file.name}” isn’t a photo we can use. Pick a JPEG, PNG, WebP or HEIC.`;
  return `“${file.name}” couldn’t be opened. Try another photo.`;
};

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

const draftOf = (p: OwnerPhoto): Draft => ({ caption: p.caption ?? '', signature: p.signedBy ?? '' });
const sameDraft = (a: Draft, b: Draft) => a.caption === b.caption && a.signature === b.signature;

/**
 * The owner's own tree page: the real tree, plus the edit drawer where photos
 * are added, written on, reordered and deleted. Every change goes to the
 * database and straight into the tree on screen, with no page reload.
 */
export default function OwnerTreeView({ initial, shareUrl }: { initial: OwnedTreeForEdit; shareUrl: string }) {
  const router = useRouter();
  const treeId = initial.id;
  const [photos, setPhotos] = useState<OwnerPhoto[]>(initial.photos);
  // Always the list as it is now, even before React renders it: a queued
  // write reads it when it runs.
  const photosRef = useRef(photos);
  const updatePhotos = (change: (p: OwnerPhoto[]) => OwnerPhoto[]) => {
    photosRef.current = change(photosRef.current);
    setPhotos(photosRef.current);
  };
  const [name, setName] = useState(initial.name);
  const [deletedAt, setDeletedAt] = useState(initial.deletedAt);
  const [hasPin, setHasPin] = useState(initial.hasPin);
  const deleted = deletedAt !== null;
  // Closed until the owner asks for it: the tree first, the tools on Edit.
  const [open, setOpen] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [notices, setNotices] = useState<string[]>([]);
  // Files of deleted photos that Storage would not remove.
  const [leftover, setLeftover] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  // Files added in this visit are shown from memory, not downloaded again.
  const [localUrls, setLocalUrls] = useState<Record<string, { thumb: string; full: string }>>({});
  const createdUrls = useRef<string[]>([]);
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  // Bumped on every edit of a photo's draft; a save clears the draft only if none came in while it was on its way.
  const draftVersions = useRef<Record<string, number>>({});
  const saving = useRef(new Set<string>());
  const bumpDraft = (id: string) => (draftVersions.current[id] = (draftVersions.current[id] ?? 0) + 1);
  const sweeping = useRef(false);

  // Each time the drawer opens, quietly remove files no photo row points at
  // (see sweepOrphans). One sweep at a time; failures only reach the console.
  useEffect(() => {
    if (!open || sweeping.current) return;
    sweeping.current = true;
    sweepOrphans(treeId)
      .catch((e) => console.error('orphan sweep failed', e))
      .finally(() => (sweeping.current = false));
  }, [open, treeId]);

  // The highlight on a just-added or just-moved row lasts one pulse.
  useEffect(() => {
    if (!freshId) return;
    const t = setTimeout(() => setFreshId(null), 1300);
    return () => clearTimeout(t);
  }, [freshId]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const urls = createdUrls.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const urlsOf = useCallback(
    (p: OwnerPhoto) =>
      localUrls[p.id] ?? { thumb: storagePublicUrl(SUPABASE_URL, p.thumbPath), full: storagePublicUrl(SUPABASE_URL, p.fullPath) },
    [localUrls],
  );

  const tree: Tree = useMemo(
    () => ({
      slug: initial.slug,
      name,
      preset: initial.preset,
      photos: photos.map((p, i) => ({
        id: p.id,
        position: i + 1,
        thumbUrl: urlsOf(p).thumb,
        fullUrl: urlsOf(p).full,
        message: p.caption ?? '',
        signature: p.signedBy,
        date: null,
      })),
    }),
    [initial.slug, initial.preset, name, photos, urlsOf],
  );

  const notify = (message: string) => setNotices((n) => (n.includes(message) ? n : [...n, message]));
  /** Writes one after another, so a reorder never races a delete. */
  const queue = <T,>(job: () => Promise<T>): Promise<T> => {
    const run = writes.current.then(job, job);
    writes.current = run.catch(() => {});
    return run;
  };
  const closeOpenPhoto = () => useStore.getState().setSelectedPhotoIndex(null);

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setNotices([]);
    const room = MAX_PHOTOS - photosRef.current.length - pending.length;
    if (room <= 0) return notify(TREE_FULL);
    const take = files.slice(0, room);
    if (files.length > room) notify(`Only ${room} more ${room === 1 ? 'photo fits' : 'photos fit'}: a tree holds 20.`);
    const batch: Pending[] = take.map((file) => ({ key: crypto.randomUUID(), name: file.name, step: 'waiting' }));
    setPending((p) => [...p, ...batch]);
    const added: string[] = [];
    const setStep = (key: string, step: Pending['step']) => setPending((p) => p.map((x) => (x.key === key ? { ...x, step } : x)));
    const done = (key: string) => setPending((p) => p.filter((x) => x.key !== key));

    for (const [i, file] of take.entries()) {
      const { key } = batch[i];
      setStep(key, 'preparing');
      let prepared;
      try {
        prepared = await preparePhoto(file);
      } catch (e) {
        recordEvent('photo_upload', { result: 'failed', stage: 'prepare', ...(e instanceof PrepareError ? { error_code: e.reason } : {}) });
        notify(prepareMessage(file, e));
        done(key);
        continue;
      }
      setStep(key, 'uploading');
      const result = await queue(async () => {
        const r = await addPhoto(treeId, prepared);
        // In the list before the next queued write runs, so a reorder includes it.
        if (r.ok) {
          const urls = { thumb: URL.createObjectURL(prepared.thumb), full: URL.createObjectURL(prepared.full) };
          createdUrls.current.push(urls.thumb, urls.full);
          setLocalUrls((u) => ({ ...u, [r.value.id]: urls }));
          updatePhotos((p) => [...p, r.value]);
        }
        return r;
      });
      done(key);
      recordEvent(
        'photo_upload',
        result.ok ? { result: 'ok' } : { result: 'failed', stage: result.stage, ...(result.code ? { error_code: result.code } : {}) },
      );
      if (!result.ok) {
        notify(result.message);
        // A full tree or site stays full for the rest of the batch.
        if (result.message === TREE_FULL || result.message === SITE_FULL) {
          batch.slice(i + 1).forEach((b) => done(b.key));
          break;
        }
        continue;
      }
      added.push(result.value.id);
    }
    if (added.length) {
      setExpandedId(added[0]);
      setFreshId(added[0]);
      setToast(added.length > 1 ? `${added.length} photos added` : 'Photo added');
    }
  };

  /** Folds the photo's editor away, unless the owner has moved on to another photo. */
  const closeEditor = (photo: OwnerPhoto) => setExpandedId((cur) => (cur === photo.id ? null : cur));

  /** Save is the editor's way out: it writes the words if they changed, then closes. */
  const save = async (photo: OwnerPhoto) => {
    const draft = drafts[photo.id];
    if (!draft) {
      // Nothing to write: the photo went up with its words (or none), so it is already saved.
      closeEditor(photo);
      setToast('Saved');
      return;
    }
    const sent = draftVersions.current[photo.id] ?? 0;
    setSavingId(photo.id);
    saving.current.add(photo.id);
    const result = await queue(() => savePhotoText(photo.id, noteForDb(draft.caption), signatureForDb(draft.signature)));
    saving.current.delete(photo.id);
    setSavingId(null);
    if (!result.ok) return notify(result.message);
    updatePhotos((p) => p.map((x) => (x.id === photo.id ? result.value : x)));
    // Only what was sent is saved: any edit made while it was on its way, even
    // one back to the old words, stays a draft.
    if ((draftVersions.current[photo.id] ?? 0) === sent) {
      setDrafts((d) => without(d, photo.id));
      closeEditor(photo);
    }
    setToast('Saved');
  };

  const remove = async (photo: OwnerPhoto) => {
    const result = await queue(async () => {
      const r = await deletePhoto(photo);
      if (r.ok) {
        closeOpenPhoto();
        updatePhotos((p) => p.filter((x) => x.id !== photo.id));
      }
      return r;
    });
    if (!result.ok) return notify(result.message);
    setDrafts((d) => without(d, photo.id));
    if (expandedId === photo.id) setExpandedId(null);
    const left = result.value.leftover;
    if (left.length) setLeftover((l) => [...l, ...left]);
    else setToast('Photo deleted');
  };

  const retryCleanup = async () => {
    const tried = leftover;
    const left = await removeFiles(tried);
    setLeftover((l) => [...l.filter((x) => !tried.includes(x)), ...left]);
    if (!left.length) setToast('Files removed');
  };

  const move = async (from: number, to: number) => {
    const after = moveItem(photosRef.current, from, to);
    closeOpenPhoto();
    updatePhotos(() => after);
    setFreshId(after[to].id);
    // The order is read when the write runs, so photos that writes queued
    // ahead of it added or deleted are counted in.
    const result = await queue(async () => {
      const r = await reorderPhotos(treeId, photosRef.current.map((p) => p.id));
      if (r.ok) return r;
      // Show the order the database kept rather than guess at one.
      const fresh = await listPhotos(treeId);
      if (fresh.ok) {
        closeOpenPhoto();
        updatePhotos(() => fresh.value);
      }
      return r;
    });
    if (!result.ok) return notify('The new order wasn’t saved. Please try again.');
    setToast('Order saved');
  };

  const rename = async (input: string): Promise<string | null> => {
    const check = validateTreeName(input);
    if (!check.ok) return check.message;
    if (check.name === name) return null;
    const result = await renameTree(treeId, check.name);
    if (!result.ok) return result.message;
    setName(check.name);
    setToast('Saved');
    return null;
  };

  const setPin = async (pin: string | null): Promise<string | null> => {
    const result = await setTreePin(treeId, pin);
    if (!result.ok) return result.message;
    setHasPin(pin !== null);
    setToast(pin === null ? 'PIN removed' : 'PIN saved');
    return null;
  };

  const removeTree = async () => {
    const result = await deleteTree(treeId);
    if (!result.ok) return notify(result.message);
    closeOpenPhoto();
    setExpandedId(null);
    setRestoreError(null);
    setDeletedAt(result.value);
    setToast('Tree deleted');
  };

  const removeTreeNow = async () => {
    const result = await deleteTreePermanently(treeId);
    if (!result.ok) return notify(result.message);
    // The tree is gone: this page has nothing left to show.
    router.replace('/trees');
  };

  const restore = async () => {
    setRestoreError(null);
    const result = await restoreTree(treeId);
    if (!result.ok) return setRestoreError(result.message);
    setDeletedAt(null);
    setToast('Tree restored');
  };

  // The tree follows the drawer: the photo open in it is highlighted and turned to the camera,
  // and on a phone the camera comes closer while the drawer is open (see SceneRig).
  const highlightedId = open && !deleted && photos.some((p) => p.id === expandedId) ? expandedId : null;
  useEffect(() => {
    useStore.getState().setHighlightedPhotoId(highlightedId);
  }, [highlightedId]);
  useEffect(() => {
    useStore.getState().setCloseUp(open && !deleted);
  }, [open, deleted]);
  useEffect(
    () => () => {
      useStore.getState().setHighlightedPhotoId(null);
      useStore.getState().setCloseUp(false);
    },
    [],
  );

  const tall = open && expandedId !== null && !deleted;
  // The scene keeps clear of the drawer: to its left on a computer, above it on a phone.
  const sceneBox = open ? 'bottom-[var(--sheet)] md:bottom-0 md:right-[400px]' : 'bottom-16 md:bottom-0 md:right-0';

  return (
    <div className="fixed inset-0" style={{ ['--sheet' as string]: tall ? 'min(560px, 66dvh)' : 'min(440px, 52dvh)' }}>
      <div
        data-scene
        aria-hidden={deleted || undefined}
        className={`absolute left-0 right-0 top-0 transition-[right,bottom,opacity,filter] duration-300 ${sceneBox} ${
          deleted ? 'pointer-events-none opacity-20 grayscale' : ''
        }`}
        // A containing block for the scene's fixed overlays (loading screen, music button).
        style={{ transform: 'translateZ(0)' }}
      >
        <TreeView tree={tree} page="owner" fill />
      </div>

      <TreeProvider tree={tree}>
        <div style={{ fontFamily: PRESET_STYLES[initial.preset].pageFontFamily }}>
        <EditDrawer
          treeName={name}
          photos={photos}
          urlsOf={urlsOf}
          open={open}
          onToggle={() => setOpen((o) => !o)}
          deletedAt={deletedAt}
          expandedId={expandedId}
          onExpand={(id) => setExpandedId((cur) => (cur === id ? null : id))}
          drafts={drafts}
          onDraft={(photo, draft) => {
            bumpDraft(photo.id);
            // Back to the stored words is no draft, unless a save is on its way:
            // the stored words are about to change.
            const clean = sameDraft(draft, draftOf(photo)) && !saving.current.has(photo.id);
            setDrafts((d) => (clean ? without(d, photo.id) : { ...d, [photo.id]: draft }));
          }}
          onDiscard={(photo) => {
            // Back to the stored words, and the editor folds away. Always
            // allowed: with nothing changed it is simply the way out.
            bumpDraft(photo.id);
            setDrafts((d) => without(d, photo.id));
            closeEditor(photo);
          }}
          savingId={savingId}
          onSave={save}
          onDelete={remove}
          onMove={move}
          onAddFiles={addFiles}
          onRename={rename}
          onDeleteTree={removeTree}
          onDeleteTreeNow={removeTreeNow}
          onRestore={restore}
          restoreError={restoreError}
          pending={pending}
          notices={notices}
          onDismissNotices={() => setNotices([])}
          filesLeft={leftover.length > 0}
          onRetryCleanup={retryCleanup}
          freshId={freshId}
          treeId={treeId}
          shareUrl={shareUrl}
          hasPin={hasPin}
          onSetPin={setPin}
          draftOf={draftOf}
        />
        </div>
      </TreeProvider>

      {/* Over the scene, clear of the heading and the drawer. */}
      <div className={`pointer-events-none absolute left-0 right-0 top-0 z-[130] flex items-end justify-center pb-24 transition-[right,bottom] duration-300 ${sceneBox}`}>
        <div
          aria-live="polite"
          className={`rounded-full border border-white/25 bg-white/15 px-5 py-2 text-sm text-white backdrop-blur-md transition ${
            toast ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
          }`}
        >
          {toast}
        </div>
      </div>
    </div>
  );
}
