'use client';

import React, { useState } from 'react';
import { createClient } from '../../lib/supabase/client';
import { createTreeErrorMessage, MAX_TREE_NAME, validateTreeName } from '../../owner/trees';
import { GLASS_PILL } from '../glass';
import GradientTitle from '../GradientTitle';

/** What create_tree returns (the new row). */
export interface CreatedTree {
  id: string;
  slug: string;
  name: string;
}

/**
 * "Who is it for?": the recipient's name, then create_tree(name). The only way
 * a tree is made; the database picks the slug and enforces the limit.
 */
export default function NameTreeForm({
  onCreated,
  onCancel,
}: {
  onCreated: (tree: CreatedTree) => void;
  /** Shown as a Cancel button when given. */
  onCancel?: () => void;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = validateTreeName(value);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!check.ok) return setError(check.message);
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await createClient()
      .schema('christmas_tree')
      .rpc('create_tree', { name: check.name });
    if (rpcError || !data) {
      setBusy(false);
      return setError(createTreeErrorMessage(rpcError ?? {}));
    }
    onCreated(data as CreatedTree);
  };

  return (
    <form onSubmit={submit} noValidate className="w-full">
      <GradientTitle as="h2" className="text-3xl sm:text-4xl">
        <label htmlFor="tree-name">Who is it for?</label>
      </GradientTitle>
      <p className="mt-2 text-sm font-light text-white/55">Only you see this name. It helps you tell your trees apart.</p>
      <div className="mt-5 flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-5 py-3 focus-within:border-[#FFD700]/60">
        <span aria-hidden className="font-light text-white/50">
          For
        </span>
        <input
          id="tree-name"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          maxLength={MAX_TREE_NAME + 10}
          autoComplete="off"
          autoFocus
          placeholder="Mom, Lily, the team"
          className="min-w-0 flex-1 bg-transparent text-base font-light text-white outline-none placeholder:text-white/30"
        />
      </div>
      <div className="mt-2 flex min-h-5 items-start justify-between gap-4 text-xs font-light">
        <p role="alert" className="text-[#ffb4a8]">
          {error}
        </p>
        <span className={`shrink-0 tabular-nums ${[...value.trim()].length > MAX_TREE_NAME ? 'text-[#ffb4a8]' : 'text-white/40'}`}>
          {[...value.trim()].length} / {MAX_TREE_NAME}
        </span>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-full px-4 py-2 text-sm font-light text-white/60 transition hover:text-white">
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={busy || value.trim().length === 0}
          className={`${GLASS_PILL} px-6 py-2 text-sm disabled:opacity-40 disabled:hover:bg-white/10`}
        >
          {busy ? 'Creating…' : 'Create tree'}
        </button>
      </div>
    </form>
  );
}
