'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { GROUPS, METRICS } from '../../dashboard/catalog';
import { isDebugParam } from '../../dashboard/route';
import { dashboardQuery, groupHref } from './href';

interface Item {
  id: string;
  title: string;
  hint: string;
  /** Lower-case text matched against the query. */
  haystack: string;
  slug: string;
  anchor?: string;
  focus: boolean;
}

const GROUP_BY_KEY = new Map(GROUPS.map((g) => [g.key, g]));

const ITEMS: readonly Item[] = [
  ...GROUPS.map((g) => ({
    id: `group-${g.key}`,
    title: g.label,
    hint: g.question,
    haystack: `${g.label} ${g.question}`.toLowerCase(),
    slug: g.slug,
    focus: false,
  })),
  ...METRICS.map((m) => {
    const group = GROUP_BY_KEY.get(m.group)!;
    return {
      id: `metric-${m.group}-${m.anchor}`,
      title: m.name,
      hint: group.label,
      haystack: `${m.name} ${group.label}`.toLowerCase(),
      slug: group.slug,
      anchor: m.anchor,
      focus: m.focus,
    };
  }),
];

/** The items whose name matches the text; all of them for none. */
function matching(text: string): readonly Item[] {
  const needle = text.trim().toLowerCase();
  return needle ? ITEMS.filter((item) => item.haystack.includes(needle)) : ITEMS;
}

/** ⌘K: jump to any group or metric by name. */
export default function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = dashboardQuery({ window: searchParams.get('window'), debug: isDebugParam(searchParams.get('debug')) });
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const deferred = useDeferredValue(text);
  const listId = 'dashboard-search-results';

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      input.current?.focus();
    }
    if (!open && el.open) el.close();
  }, [open]);

  // The list shown follows the text a little behind (useDeferredValue).
  const results = matching(deferred);
  const current = Math.min(active, Math.max(0, results.length - 1));

  const choose = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    router.push(groupHref(item.slug, query, item.anchor));
  };

  return (
    <dialog
      ref={dialog}
      aria-label="搜索指标"
      onClose={() => {
        setText('');
        setActive(0);
        onClose();
      }}
      onClick={(e) => {
        // A click on the backdrop (the dialog element itself) closes it.
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-0 mx-auto mt-[14vh] w-[calc(100%-32px)] max-w-[560px] overflow-hidden rounded-xl border border-db-line2 bg-db-card p-0 text-db-fg shadow-2xl"
    >
      <div className="flex items-center gap-2.5 border-b border-db-line px-3.5">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] flex-none text-db-mfg" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-label="指标名称"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={results[current] ? `${listId}-${results[current].id}` : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((current + 1) % Math.max(1, results.length));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((current - 1 + results.length) % Math.max(1, results.length));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              // Enter acts on what was typed: while the list shown still lags behind it,
              // the first match of the text (typing resets the highlight to the first).
              choose(deferred === text ? results[current] : matching(text)[0]);
            }
          }}
          placeholder="搜索指标或分组，例如 容量、空树、名单"
          autoComplete="off"
          className="h-[50px] min-w-0 flex-1 border-0 bg-transparent text-[14px] text-db-fg outline-none placeholder:text-db-mfg"
        />
        <kbd className="rounded border border-db-line2 bg-db-hover px-1.5 py-0.5 font-mono text-[10px] leading-none text-db-mfg">
          Esc
        </kbd>
      </div>
      <ul id={listId} role="listbox" aria-label="搜索结果" className="max-h-[min(380px,60vh)] overflow-auto p-1.5">
        {results.length === 0 ? (
          <li role="presentation" className="px-2.5 py-2.5 text-[12.5px] text-db-mfg">
            没有匹配的指标
          </li>
        ) : (
          results.map((item, i) => (
            <li
              key={item.id}
              id={`${listId}-${item.id}`}
              role="option"
              aria-selected={i === current}
              onClick={() => choose(item)}
              onMouseMove={() => setActive(i)}
              className={`flex cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-[13px] ${i === current ? 'bg-db-hover' : ''}`}
            >
              <span className="flex-1">
                {item.title}
                {item.focus ? (
                  <span className="ml-1.5 rounded bg-db-fg px-1 py-px text-[10px] font-semibold text-db-bg">重点</span>
                ) : null}
              </span>
              <span className="text-[11px] text-db-mfg">{item.hint}</span>
            </li>
          ))
        )}
      </ul>
    </dialog>
  );
}
